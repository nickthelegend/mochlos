import type Anthropic from "@anthropic-ai/sdk";
import {
  BLOCKED_REASON,
  bandState,
  Fund,
  funds,
  fromUnits,
  NOTE_MARKETS,
  Notes,
  price,
  realisedVol,
  Reflector,
  TESTNET,
  toUnits,
} from "@mochlos/sdk";
import { inspect, runOnce } from "./keeper.js";
import { keeperKey } from "./env.js";

const n = (v: bigint | number | string) => fromUnits(BigInt(v));
const fundKeys = ["XLM3L", "XLM2S", "GOLD2L"];

export const KEEPER_WRITES = process.env.MOCHLOS_AGENT_KEEPER === "1";

export const tools: Anthropic.Tool[] = [
  { name: "list_funds", description: "All Mochlos leverage funds with live NAV, leverage, band and Reflector price time.", input_schema: { type: "object", properties: {} } },
  {
    name: "get_fund",
    description: "One fund in detail: Blend position (collateral, debt), prices, NAV per share, leverage, band, ripcord, wind-down.",
    input_schema: { type: "object", properties: { fund: { type: "string", enum: fundKeys } }, required: ["fund"] },
  },
  {
    name: "holdings",
    description: "A Stellar address's fund shares (with USD value at NAV) and capped notes.",
    input_schema: { type: "object", properties: { address: { type: "string" } }, required: ["address"] },
  },
  {
    name: "get_price",
    description: "Reflector's latest price and realised volatility from its last 20 records (5-minute slots).",
    input_schema: { type: "object", properties: { asset: { type: "string", enum: ["XLM", "GOLD"] } }, required: ["asset"] },
  },
  {
    name: "quote_note",
    description: "Contract-written premium for a capped note. Markets: XLM, GOLD (stocks need a Pyth Pro key and are not available).",
    input_schema: {
      type: "object",
      properties: {
        market: { type: "string", enum: ["XLM", "GOLD", "NDX", "AAPL", "NVDA"] },
        up: { type: "boolean" },
        leverage: { type: "number", description: "1 to 5" },
        cap_pct: { type: "number", description: "max move paid, percent" },
        notional_usdc: { type: "number" },
        tenor_hours: { type: "number" },
      },
      required: ["market", "up", "leverage", "cap_pct", "notional_usdc", "tenor_hours"],
    },
  },
  { name: "get_vault", description: "Writer vault: USDC held, locked behind open notes, free, share price, premiums and payouts.", input_schema: { type: "object", properties: {} } },
  {
    name: "get_note",
    description: "A capped note by id: terms, strike, expiry, and settlement if settled.",
    input_schema: { type: "object", properties: { id: { type: "number" } }, required: ["id"] },
  },
  { name: "keeper_check", description: "What a keeper would do right now for every fund and open note (read only).", input_schema: { type: "object", properties: {} } },
  {
    name: "run_keeper",
    description: "Runs one keeper pass on testnet (rebalance/ripcord/unwind/settle as needed) and returns the transactions. Only available when the operator enabled it.",
    input_schema: { type: "object", properties: {} },
  },
];

async function fundView(key: string) {
  const info = funds(TESTNET).find((f) => f.key === key);
  if (!info) throw new Error(`unknown fund ${key}`);
  const f = await Fund.connect(TESTNET, info);
  const [s, c] = await Promise.all([f.snapshot(), f.config()]);
  return {
    fund: info.key,
    name: info.name,
    contract: info.id,
    exposure: info.asset,
    collateral_token_is_stand_in: info.standIn,
    nav_usd: n(s.nav),
    nav_per_share_usd: n(s.nav_per_share),
    shares: n(s.supply),
    leverage: n(s.leverage),
    target: info.target,
    band: info.band,
    ripcord: info.ripcord,
    state: s.wind_down ? "wind-down" : bandState(s, c),
    collateral: { asset: info.long ? (info.asset === "Gold" ? "GOLD (stand-in)" : "XLM") : "USDC", amount: n(s.collateral), usd: n(s.collateral_value), price: price(s.collateral_price) },
    debt: { asset: info.long ? "USDC" : info.asset, amount: n(s.debt), usd: n(s.debt_value), price: price(s.debt_price) },
    price_time: new Date(Number(s.price_time) * 1000).toISOString(),
    price_fresh: s.fresh,
  };
}

export async function runTool(name: string, input: unknown): Promise<unknown> {
  const a = (input ?? {}) as Record<string, unknown>;
  switch (name) {
    case "list_funds":
      return Promise.all(fundKeys.map(fundView));
    case "get_fund":
      return fundView(String(a.fund));
    case "holdings": {
      const address = String(a.address);
      const out: Record<string, unknown> = {};
      for (const info of funds(TESTNET)) {
        const f = await Fund.connect(TESTNET, info);
        const [b, s] = await Promise.all([f.balance(address), f.snapshot()]);
        out[info.key] = { shares: n(b), usd: n(b) * n(s.nav_per_share) };
      }
      const notes = await Notes.connect(TESTNET);
      out.notes = await Promise.all((await notes.notesOf(address)).map(async (id) => notes.note(BigInt(id))));
      return JSON.parse(JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
    }
    case "get_price": {
      const r = a.asset === "GOLD" ? await Reflector.gold(TESTNET) : await Reflector.xlm(TESTNET);
      const [last, hist] = await Promise.all([r.last(), r.history(20)]);
      return {
        asset: a.asset,
        feed: r.h.contractId,
        price_usd: last ? price(last.price) : null,
        time: last ? new Date(Number(last.timestamp) * 1000).toISOString() : null,
        records: hist.length,
        realised_vol_annual: realisedVol(hist),
      };
    }
    case "quote_note": {
      const m = NOTE_MARKETS.find((x) => x.id === a.market);
      if (!m || !m.live) return { market: a.market, available: false, reason: BLOCKED_REASON };
      const notes = await Notes.connect(TESTNET);
      const q = await notes.quote({
        market: a.market as "XLM" | "GOLD",
        up: Boolean(a.up),
        leverage: toUnits(Number(a.leverage)),
        capBps: Math.round(Number(a.cap_pct) * 100),
        notional: toUnits(Number(a.notional_usdc)),
        tenorSeconds: Math.round(Number(a.tenor_hours) * 3600),
      });
      return {
        market: q.market,
        direction: q.up ? "up" : "down",
        leverage: n(q.leverage),
        cap_pct: q.cap_bps / 100,
        notional_usdc: n(q.notional),
        spot: price(q.spot),
        realised_vol_pct: q.realised_vol_bps / 100,
        priced_vol_pct: q.vol_bps / 100,
        fair_usdc: n(q.fair),
        premium_usdc: n(q.premium),
        max_payout_usdc: n(q.max_payout),
        expiry: new Date(Number(q.expiry) * 1000).toISOString(),
        payout_rule: `pays notional x leverage x the ${q.up ? "rise" : "fall"} of ${q.market} at expiry, with the move counted only up to ${q.cap_bps / 100}%; the max payout is reached at a ${q.cap_bps / 100}% move; below 0% it pays nothing and the buyer loses only the premium`,
      };
    }
    case "get_vault": {
      const v = await (await Notes.connect(TESTNET)).vault();
      return {
        usdc_held: n(v.assets),
        locked: n(v.locked),
        free: n(v.free),
        share_price: n(v.share_price),
        open_notes: v.open_notes,
        premiums_earned: n(v.premiums),
        payouts: n(v.payouts),
        note: "On testnet the writer LPs are the Mochlos team plus anyone who deposits.",
      };
    }
    case "get_note": {
      const x = await (await Notes.connect(TESTNET)).note(BigInt(Number(a.id)));
      return JSON.parse(JSON.stringify(x, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
    }
    case "keeper_check":
      return inspect();
    case "run_keeper": {
      if (!KEEPER_WRITES) return { enabled: false, reason: "Keeper writes are off for this agent (set MOCHLOS_AGENT_KEEPER=1 to allow)." };
      const k = await keeperKey();
      return runOnce(k.signer);
    }
    default:
      throw new Error(`unknown tool ${name}`);
  }
}
