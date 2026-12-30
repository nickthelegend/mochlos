/**
 * The price everywhere on these pages. Once trading is online it is the newest tick: the middle of what our reporters
 * signed, every ten seconds, the same reports an order fills at. Until then it is Gate's own middle of bid and ask.
 */
import { useSyncExternalStore } from "react";
import { assetInfo, priceIn, Ticks, type Tick, type TickPrice } from "@mochlos/sdk";
import { NET } from "./chain";
import { gatePair } from "./history";
import { useLive } from "./store";
import type { Market } from "./trade";

const d = NET.d as Record<string, string | undefined>;
/** The contract, once it is in the deployment file. */
export const TRADE_ID = d.trade;
export const TICKS = new Ticks(import.meta.env.VITE_TICKS ?? d.ticks ?? "https://mochlos-api.201-18-198-162.sslip.io/api/ticks");
/** Older than this, a tick opens nothing. */
export const FRESH = 30;

// ---------------------------------------------------------------- one stream for the whole page

let newest: Tick | undefined;
/** The last ones, for whoever has to bring a price to the contract. */
let kept: Tick[] = [];
/** How far this computer's clock is behind the reporters'. Only a clock that is clearly wrong is corrected. */
let skew = 0;
const heard = new Set<() => void>();
let end: (() => void) | undefined;

function take(t?: Tick) {
  if (!t) return;
  if (!kept.some((k) => k.at === t.at)) kept = [...kept, t].filter((k) => k.at > t.at - 90);
  if (newest && t.at <= newest.at) return;
  newest = t;
  const off = t.at - Date.now() / 1000;
  skew = off > 2 || off < -45 ? off : 0;
  heard.forEach((f) => f());
}
function listen(f: () => void) {
  heard.add(f);
  if (TRADE_ID && !end) {
    const ask = () => void TICKS.latest().then(take, () => undefined);
    ask();
    // the stream comes back by itself; meanwhile the newest one is asked for
    const stop = TICKS.stream(take, ask);
    const slow = window.setInterval(() => (!newest || now() - newest.at > 15) && ask(), 5_000);
    end = () => {
      stop();
      window.clearInterval(slow);
    };
  }
  return () => {
    heard.delete(f);
    if (heard.size) return;
    end?.();
    end = undefined;
  };
}
/** Unix seconds, as the reporters count them. */
export const now = () => Date.now() / 1000 + skew;
export const recent = () => kept;
/** One that went by before this page was open. */
export const fetchTick = (at: number) => (kept.some((k) => k.at === at) ? Promise.resolve() : TICKS.at(at).then(take, () => undefined));
export const useTick = () => useSyncExternalStore(listen, () => newest);

// ---------------------------------------------------------------- the price of one market

interface GateNow {
  mid: number;
  change: number;
}
async function gate(pair: string): Promise<GateNow> {
  const r = await fetch(`https://api.gateio.ws/api/v4/spot/tickers?currency_pair=${pair}`);
  if (!r.ok) throw new Error(`Gate answered ${r.status}`);
  const [x] = (await r.json()) as { last: string; highest_bid: string; lowest_ask: string; change_percentage: string }[];
  const [bid, ask, last] = [Number(x.highest_bid), Number(x.lowest_ask), Number(x.last)];
  return { mid: bid > 0 && ask > 0 ? (bid + ask) / 2 : last, change: Number(x.change_percentage) / 100 };
}

export interface Quote {
  sharePrice?: number;
  pausedSince?: number;
  changes?: [number, number][];
  /** USD. Undefined: no good price now. */
  price?: number;
  /** As the contract gets it: with only two exchanges, one price to open at and another to close at. */
  said?: TickPrice;
  /** Unix seconds of the tick. */
  at?: number;
  /** Change over 24 hours, by Gate's price a day ago. */
  day?: number;
  error?: string;
}
/** What an order would get now: with only two exchanges, the one of them that is worse for it. */
export const openAt = (q: Quote, long: boolean) => (q.said ? Number(q.said.toOpen(long)) / 1e14 : q.price);

export function usePrice(m: Pick<Market, "id" | "toleranceBps">): Quote {
  const pair = gatePair(assetInfo(m.id))!;
  const g = useLive(`gate-now:${pair}`, () => gate(pair), TRADE_ID ? 60_000 : 4_000);
  const tick = useTick();
  const before = g.data ? g.data.mid / (1 + g.data.change) : undefined;
  if (!TRADE_ID) return { price: g.data?.mid, day: g.data?.change, error: g.error?.message };
  const scale = tick?.shares?.[m.id];
  const changes = scale?.changes;
  if (scale?.pausedSince !== undefined) return { pausedSince: scale.pausedSince, changes };
  const said = tick && now() - tick.at <= FRESH ? priceIn(tick, m.id, m.toleranceBps) : undefined;
  if (!said) return { changes };
  const price = Number(said.price) / 1e14;
  const sharePrice = scale && scale.factor > 0 && scale.factor !== 1 ? price / scale.factor : undefined;
  const yesterday = changes?.findLast(([at]) => at <= tick!.at - 86400)?.[1] ?? 1;
  return { price, said, sharePrice, changes, at: tick!.at, day: before && price / (before * yesterday) - 1 };
}
