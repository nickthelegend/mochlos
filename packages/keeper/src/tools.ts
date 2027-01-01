import type Anthropic from "@anthropic-ai/sdk";
import {
  assetInfo,
  ASSETS,
  bandState,
  type BandState,
  Fund,
  funds,
  fromUnits,
  Notes,
  notesContractOf,
  notesContracts,
  price,
  priced,
  PriceFeed,
  priceSource,
  mostNow,
  priceIn,
  quoteTrade,
  realisedVol,
  StressLens,
  TESTNET,
  Ticks, ticksOf, TradePools,
  connectTrade,
  TradeState,
  TradeWhy,
  worthAt,
  toUnits,
} from "@mochlos/sdk";
import { inspect, runOnce } from "./keeper.js";
import { keeperKey, setting } from "./env.js";

const n = (v: bigint | number | string) => fromUnits(BigInt(v));
const fundKeys = funds(TESTNET).map((f) => f.key);
const assetIds = ASSETS.map((a) => a.id);

export const KEEPER_WRITES = setting("MOCHLOS_AGENT_KEEPER") === "1";

export const tools: Anthropic.Tool[] = [
  {
    name: "trade_markets",
    description: "Trade, the main product: every ETF and stock that can be traded long or short, its live price, its most leverage, how much is held long and short, and the pool behind it. Also says whether new positions are taken.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "quote_trade",
    description: "What a leveraged position would come to at the price of now: size, liquidation price and distance, fees, most it can win and lose, and the largest stake the pool takes right now. It opens nothing.",
    input_schema: {
      type: "object",
      properties: {
        ticker: { type: "string", enum: ["SPY", "QQQ", "GLD", "NVDA", "AAPL", "TSLA"] },
        long: { type: "boolean" },
        stake_usdc: { type: "number", description: "1 or more" },
        leverage: { type: "number", description: "2 up to the market's most" },
      },
      required: ["ticker", "long", "stake_usdc", "leverage"],
    },
  },
  {
    name: "positions",
    description: "A Stellar address's open trades and orders with their result at the price of now, and its last ended ones.",
    input_schema: { type: "object", properties: { address: { type: "string" } }, required: ["address"] },
  },
  { name: "list_funds", description: "All Mochlos leverage funds, stocks and ETFs first, with live NAV, leverage, band, price and its time.", input_schema: { type: "object", properties: {} } },
  {
    name: "get_fund",
    description: "One fund in detail: Blend position (collateral, debt), prices, NAV per share, leverage, band, emergency line, wind-down.",
    input_schema: { type: "object", properties: { fund: { type: "string", enum: fundKeys } }, required: ["fund"] },
  },
  {
    name: "stress_fund",
    description:
      "Replays the last hours of recorded prices (up to 22) through the fund's own levelling math on chain, next to an untouched loan at the same leverage. multiplier 1 is the real tape; higher multiplies every 15-minute return.",
    input_schema: {
      type: "object",
      properties: { fund: { type: "string", enum: fundKeys }, multiplier: { type: "number", description: "1 to 20" } },
      required: ["fund", "multiplier"],
    },
  },
  {
    name: "holdings",
    description: "A Stellar address's fund shares (with USD value at NAV) and capped notes.",
    input_schema: { type: "object", properties: { address: { type: "string" } }, required: ["address"] },
  },
  {
    name: "get_price",
    description: "The latest price of a market, where it comes from, and realised volatility from its last 20 records (5-minute slots). Stocks and ETFs: our stock feed. The rest: Reflector.",
    input_schema: { type: "object", properties: { asset: { type: "string", enum: assetIds } }, required: ["asset"] },
  },
  {
    name: "quote_note",
    description: "Contract-written premium for a capped note, on stocks, ETFs, crypto, currencies or gold.",
    input_schema: {
      type: "object",
      properties: {
        market: { type: "string", enum: assetIds },
        up: { type: "boolean" },
        leverage: { type: "number", description: "1 to 5" },
        cap_pct: { type: "number", description: "max move paid, percent" },
        notional_usdc: { type: "number" },
        tenor_hours: { type: "number" },
      },
      required: ["market", "up", "leverage", "cap_pct", "notional_usdc", "tenor_hours"],
    },
  },
  { name: "get_vault", description: "Writer vault: USDC held, locked behind open notes, free, share price, premiums (taken, and the part not earned yet) and payouts.", input_schema: { type: "object", properties: {} } },
  {
    name: "get_note",
    description: "A capped note by id: terms, strike, expiry, and settlement if settled. `refunded`: no price came for 7 days after its end, and the premium went back.",
    input_schema: { type: "object", properties: { id: { type: "number" } }, required: ["id"] },
  },
  { name: "keeper_check", description: "What a keeper would do right now for every fund and open note (read only).", input_schema: { type: "object", properties: {} } },
  {
    name: "run_keeper",
    description: "Runs one keeper pass on testnet (levels funds, unwinds, settles notes, as needed) and returns the transactions. Only available when the operator enabled it.",
    input_schema: { type: "object", properties: {} },
  },
];

/** The states in the app's words, because the chat repeats what it reads. */
const STATE: Record<BandState, string> = { "in-band": "inside its band", relever: "below its band", delever: "above its band", ripcord: "past its emergency line", empty: "empty", stale: "price too old" };

async function fundView(key: string) {
  const info = funds(TESTNET).find((f) => f.key === key);
  if (!info) throw new Error(`unknown fund ${key}`);
  const f = await Fund.connect(TESTNET, info);
  const [s, c] = await Promise.all([f.snapshot(), f.config()]);
  if (!priced(s))
    return {
      fund: info.key,
      name: info.name,
      contract: info.id,
      target: info.target,
      shares: n(s.supply),
      state: `The feed has no price for ${info.asset} right now. The fund takes no buy and no redeem and levels nothing until it has one, so its value can't be told.`,
      price_fresh: false,
    };
  return {
    fund: info.key,
    name: info.name,
    contract: info.id,
    exposure: info.asset,
    collateral_is_a_test_token_of_ours: info.standIn,
    nav_usd: n(s.nav),
    nav_per_share_usd: n(s.nav_per_share),
    shares: n(s.supply),
    leverage: n(s.leverage),
    target: info.target,
    band: info.band,
    emergency_line: info.ripcord,
    state: s.wind_down ? "winding down" : STATE[bandState(s, c)],
    collateral: { asset: info.long ? (info.standIn ? `${info.assetId} (test token)` : info.assetId) : "USDC", amount: n(s.collateral), usd: n(s.collateral_value), price: price(s.collateral_price) },
    debt: { asset: info.long ? "USDC" : info.asset, amount: n(s.debt), usd: n(s.debt_value), price: price(s.debt_price) },
    price_time: new Date(Number(s.price_time) * 1000).toISOString(),
    price_fresh: s.fresh,
  };
}

/** Trade and the newest tick. Without a contract or a price it says so, and never answers with an older one. */
async function trading() {
  if (!CONTRACT) throw new Error("Trading isn't open yet.");
  const t = await connectTrade(TESTNET, undefined, CONTRACT);
  const [markets, stopped, tick] = await Promise.all([t.desk(), t.stopped(), new Ticks(TICKS_URL).latest().catch(() => undefined)]);
  return { t, markets, stopped, tick };
}
/** The contract the page trades in: MOCHLOS_TRADE=trade_pools with a page that was built with VITE_TRADE=pools. */
const CONTRACT = (TESTNET.d as Record<string, string | undefined>)[setting("MOCHLOS_TRADE") || "trade"];
const TICKS_URL = setting("MOCHLOS_TICKS") ?? ticksOf(TESTNET, CONTRACT) ?? "https://mochlos-api.201-18-198-162.sslip.io/api/ticks";
const NO_PRICE = "no price right now: nothing opens and nothing is liquidated";
const usd14 = (v: bigint) => Number(v) / 1e14;
const cents = (v: number) => Math.round(v * 100) / 100;

export async function runTool(name: string, input: unknown): Promise<unknown> {
  const a = (input ?? {}) as Record<string, unknown>;
  switch (name) {
    case "trade_markets": {
      const { t, markets, stopped, tick } = await trading(), many = t instanceof TradePools, one = markets[0]?.pool;
      return {
        price_time: tick ? new Date(tick.at * 1000).toISOString() : null,
        new_positions: stopped ? "stopped for now; closing always works" : tick ? "open" : NO_PRICE,
        markets: markets.map(({ market: m, book: b, pool: p }) => {
          const now = tick && priceIn(tick, m.ticker, m.tolerance_bps);
          return { ticker: m.ticker, name: assetInfo(m.ticker).name, price_usd: now ? cents(usd14(now.price)) : null, most_leverage: m.max_leverage / 100, prices_agree_within_pct: m.tolerance_bps / 100, held_long_usd: n(b.long.size), held_short_usd: n(b.short.size), ...(many && { pool_usdc: n(p.usdc), pool_free_usdc: n(p.usdc - p.locked) }) };
        }),
        price_source: priceSource(assetInfo("SPY")),
        ...(many
          ? { pools: "Every market has a pool of its own, the other side of that market's trades and of no others. On testnet their money is the Mochlos team's plus anyone's who joins." }
          : one && { pool: { usdc: n(one.usdc), locked_for_winners: n(one.locked), free: n(one.usdc - one.locked), note: "The other side of every trade. On testnet its money is the Mochlos team's plus anyone's who joins." } }),
      };
    }
    case "quote_trade": {
      const { markets, stopped, tick } = await trading();
      const found = markets.find((x) => x.market.ticker === a.ticker);
      if (!found) throw new Error(`${String(a.ticker)} can't be traded here`);
      const m = found.market, long = Boolean(a.long), stake = Number(a.stake_usdc), leverage = Math.round(Number(a.leverage) * 100);
      if (!(stake >= 1)) throw new Error("The smallest stake is 1 USDC.");
      if (leverage < 200 || leverage > m.max_leverage) throw new Error(`${m.ticker} takes 2x to ${m.max_leverage / 100}x.`);
      const now = tick && priceIn(tick, m.ticker, m.tolerance_bps);
      if (!now) return { quote: null, reason: NO_PRICE };
      const room = (side: boolean) => Math.floor(n(mostNow(found.pool, m, found.book, side, leverage).stake));
      const q = quoteTrade({ stake: toUnits(stake), leverage, long, price: now.toOpen(long), spreadBps: m.spread_bps });
      return {
        ticker: m.ticker,
        side: long ? "long" : "short",
        stake_usdc: stake,
        leverage: leverage / 100,
        size_usd: n(q.size),
        price_now: cents(usd14(now.price)),
        price_time: new Date(tick.at * 1000).toISOString(),
        liquidated_at: cents(usd14(q.line)),
        liquidated_after_a_move_of_pct: Math.floor(Math.abs(usd14(q.line) / usd14(now.toOpen(long)) - 1) * 1000 + 0.02) / 10,
        fee_to_open_usdc: n(q.fee),
        fee_to_close_usdc: n(q.fee),
        fee_per_hour_usdc: n(q.perHour),
        largest_stake_now_usdc: { long: room(true), short: room(false) },
        most_to_lose_usdc: stake,
        most_to_win_usdc: n(q.maxWin),
        new_positions: stopped ? "stopped for now" : "open",
        opens_at: "the first price after the order, not this one",
      };
    }
    case "positions": {
      const { t, markets, tick } = await trading();
      const address = String(a.address);
      const [open, past] = await Promise.all([t.positionsOf(address), t.pastOf(address)]);
      const view = (p: (typeof open)[number]) => ({ ticker: p.ticker, side: p.long ? "long" : "short", leverage: p.leverage / 100, stake_usdc: n(p.put), state: TradeState[p.state] });
      return {
        open: open.map((p) => {
          const now = p.state === TradeState.Open && tick && priceIn(tick, p.ticker, markets.find((x) => x.market.ticker === p.ticker)?.market.tolerance_bps ?? p.tolerance_bps);
          return { ...view(p), opened_at_price: p.entry ? cents(usd14(p.entry)) : null, result_now_usdc: now ? cents(n(worthAt(p, now.toClose(p.long), Math.floor(Date.now() / 1000)).left + p.paid - p.put)) : null };
        }),
        ended: past.map((p) => ({ ...view(p), why: TradeWhy[p.why], paid_back_usdc: n(p.paid), result_usdc: cents(n(p.paid - p.put)) })),
      };
    }
    case "list_funds":
      return Promise.all(fundKeys.map(fundView));
    case "get_fund":
      return fundView(String(a.fund));
    case "stress_fund": {
      const info = funds(TESTNET).find((f) => f.key === a.fund);
      if (!info) throw new Error(`unknown fund ${String(a.fund)}`);
      const r = await (await StressLens.connect(TESTNET)).replay(info.id, Math.round(Number(a.multiplier) * 100));
      const at = (i?: number) => (i === undefined ? null : new Date(Number(r.times[i]) * 1000).toISOString());
      return {
        fund: info.key,
        multiplier: Number(a.multiplier),
        real_tape: Number(a.multiplier) === 1,
        from: at(0),
        to: at(r.times.length - 1),
        price_change_pct: (n(r.path.at(-1)!) - 1) * 100,
        start_usd: 1000,
        fund_end_usd: n(r.fund.at(-1)!),
        fund_levelled_times: r.cranks.length,
        fund_liquidated_at: at(r.fund_liquidated),
        plain_loan_end_usd: n(r.loan.at(-1)!),
        plain_loan_liquidated_at: at(r.loan_liquidated),
        assumes: "somebody levels it at every price point; no interest; the liquidated loan pays no auction penalty",
      };
    }
    case "holdings": {
      const address = String(a.address);
      const out: Record<string, unknown> = {};
      for (const info of funds(TESTNET)) {
        const f = await Fund.connect(TESTNET, info);
        const [b, s] = await Promise.all([f.balance(address), f.snapshot()]);
        out[info.key] = { shares: n(b), usd: b === 0n ? 0 : priced(s) ? n(b) * n(s.nav_per_share) : "no price right now" };
      }
      out.notes = (
        await Promise.all(
          notesContracts(TESTNET).map(async (c) => {
            const notes = await Notes.connect(TESTNET, undefined, c);
            return Promise.all((await notes.notesOf(address)).map((id) => notes.note(BigInt(id))));
          }),
        )
      ).flat();
      out.owed_usdc = n(await (await Notes.connect(TESTNET)).owed(address));
      return JSON.parse(JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
    }
    case "get_price": {
      const r = await PriceFeed.of(TESTNET, String(a.asset));
      const [last, hist] = await Promise.all([r.last(), r.history(20)]);
      return {
        asset: a.asset,
        name: assetInfo(String(a.asset)).name,
        source: priceSource(assetInfo(String(a.asset))),
        feed: r.h.contractId,
        price_usd: last ? price(last.price) : null,
        time: last ? new Date(Number(last.timestamp) * 1000).toISOString() : null,
        records: hist.length,
        realised_vol_annual: realisedVol(hist),
      };
    }
    case "quote_note": {
      const m = assetInfo(String(a.market));
      const notes = await Notes.connect(TESTNET);
      const q = await notes.quote({
        market: m.id,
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
        premiums_taken: n(v.premiums),
        // earned evenly until each note's end; share_price leaves this part out
        premiums_not_earned_yet: n(v.unearned ?? 0n),
        payouts: n(v.payouts),
        note: "On testnet the writer LPs are the Mochlos team plus anyone who deposits.",
      };
    }
    case "get_note": {
      const id = BigInt(Number(a.id));
      const x = await (await Notes.connect(TESTNET, undefined, notesContractOf(TESTNET, id))).note(id);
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
