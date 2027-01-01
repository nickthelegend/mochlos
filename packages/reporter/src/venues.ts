/**
 * What the exchanges show for the 40 markets of Trade's second version (packages/sdk/src/markets.ts), as dollars.
 *
 * Kraken, Gate, Hyperliquid (trade.xyz's markets) and Aster answer everybody without a key. One tick asks Kraken, Hyperliquid
 * and Aster once each, Gate once per market and Coinbase once. GLD also has Raydium's pool on Solana, as in the first version.
 *
 * - A price is the middle of the best bid and the best ask. Hyperliquid's are the prices at which 6,000 USD could be sold and
 *   bought at once, so a small offer doesn't move them.
 * - Gate and Aster quote USDT. That is turned into dollars with Coinbase's book (Kraken's while Coinbase doesn't answer).
 * - A book wider than 1% has no price, and neither has one whose clock is more than a minute off.
 */
import { PERP_MARKETS, type PerpExchange } from "@mochlos/sdk";
import { dollars, middle, raydium, times, type Ask, type Ticker } from "./sources.js";
import { WIDEST } from "./ticks.js";

export const VENUES = ["KRAKEN", "GATE", "HYPERLIQUID", "ASTER", "RAYDIUM"] as const satisfies readonly PerpExchange[];
export const PERPS = PERP_MARKETS.map((m) => m.id);

/** One exchange's answer: prices with 14 decimals, and why a market has none. */
export interface Seen {
  at: number;
  prices: Record<string, bigint>;
  left: Record<string, string>;
}

const said = (e: unknown) => (e as Error)?.message ?? String(e);
/** The markets that are read at this exchange, and their names there. */
const at = (e: PerpExchange) => PERP_MARKETS.flatMap((m) => m.sources.filter((s) => s.exchange === e).map((s) => ({ id: m.id, symbol: s.symbol, spot: s.spot })));
type Here = ReturnType<typeof at>[number];

async function each(e: PerpExchange, time: number, price: (m: Here) => Promise<bigint> | bigint): Promise<Seen> {
  const out: Seen = { at: time, prices: {}, left: {} };
  await Promise.all(at(e).map(async (m) => {
    try {
      out.prices[m.id] = await price(m);
    } catch (err) {
      out.left[m.id] = said(err);
    }
  }));
  return out;
}

async function kraken(ask: Ask): Promise<Seen> {
  const { data, date } = await ask<{ error: string[]; result?: Record<string, { a: string[]; b: string[] }> }>(`https://api.kraken.com/0/public/Ticker?asset_class=tokenized_asset&pair=${at("KRAKEN").map((m) => m.symbol.replace("/", "")).join(",")}`);
  if (data.error.length) throw new Error(`Kraken: ${data.error.join(", ")}`);
  return each("KRAKEN", date, ({ symbol }) => {
    const t = data.result?.[symbol.replace("/", "")];
    return middle(t?.b[0], t?.a[0], WIDEST);
  });
}

interface GateBook { current: number; bids: ({ p: string } | string[])[]; asks: ({ p: string } | string[])[] }
async function gate(ask: Ask): Promise<Seen> {
  const usdt = await dollars("USDT", ask), times_: number[] = [];
  const first = (x: GateBook["bids"][number] | undefined) => (Array.isArray(x) ? x[0] : x?.p);
  const seen = await each("GATE", 0, async ({ symbol, spot }) => {
    const { data } = await ask<GateBook>(`https://api.gateio.ws/api/v4/${spot ? "spot/order_book?currency_pair" : "futures/usdt/order_book?contract"}=${symbol}&limit=1`);
    const price = times(middle(first(data.bids[0]), first(data.asks[0]), WIDEST), usdt);
    // seconds on the futures market, milliseconds on the spot market
    times_.push(Math.floor(spot ? data.current / 1000 : data.current));
    return price;
  });
  if (!times_.length) throw new Error(Object.values(seen.left)[0]);
  return { ...seen, at: Math.min(...times_) };
}

type Meta = [{ universe: { name: string }[] }, { impactPxs: [string, string] | null }[]];
async function hyperliquid(ask: Ask): Promise<Seen> {
  const { data, date } = await ask<Meta>("https://api.hyperliquid.xyz/info", { type: "metaAndAssetCtxs", dex: "xyz" });
  const by = new Map(data[0].universe.map((a, i) => [a.name, data[1][i]]));
  return each("HYPERLIQUID", date, ({ symbol }) => {
    const [bid, ask] = by.get(symbol)?.impactPxs ?? [];
    return middle(bid, ask, WIDEST);
  });
}

async function aster(ask: Ask, now: number): Promise<Seen> {
  const [usdt, { data, date }] = await Promise.all([dollars("USDT", ask), ask<{ symbol: string; bidPrice: string; askPrice: string; time: number }[]>("https://fapi.asterdex.com/fapi/v1/ticker/bookTicker")]);
  const by = new Map(data.map((x) => [x.symbol, x]));
  return each("ASTER", date, ({ symbol }) => {
    const t = by.get(symbol);
    if (t && !(Math.abs(now - t.time / 1000) < 60)) throw new Error(`its book is from ${Math.round(now - t.time / 1000)} s ago`);
    return times(middle(t?.bidPrice, t?.askPrice, WIDEST), usdt);
  });
}

const ON_RAYDIUM = at("RAYDIUM").map((m) => m.id as Ticker);
const LOOK: Record<PerpExchange, (ask: Ask, now: number) => Promise<Seen>> = {
  KRAKEN: kraken,
  GATE: gate,
  HYPERLIQUID: hyperliquid,
  ASTER: aster,
  RAYDIUM: async (ask) => {
    const { at, prices, left } = await raydium(ask, undefined, ON_RAYDIUM);
    return { at, prices: prices as Record<string, bigint>, left: left as Record<string, string> };
  },
};

/** Asks one exchange. Throws when it has nothing at all, or when its clock is more than a minute off ours. */
export async function see(e: PerpExchange, via: Ask, now: number): Promise<Seen> {
  const seen = await LOOK[e](via, now);
  if (!(Math.abs(now - seen.at) < 60)) throw new Error(`${e}'s time is ${seen.at}, ours ${Math.floor(now)}`);
  return seen;
}
