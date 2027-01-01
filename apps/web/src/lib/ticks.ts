/**
 * The price everywhere on these pages. Once trading is online it is the newest tick: the middle of what our reporters
 * signed, every ten seconds, the same reports an order fills at. Until then it is Gate's own middle of bid and ask.
 */
import { useSyncExternalStore } from "react";
import { priceIn, Ticks, type Tick, type TickHistory, type TickPrice } from "@mochlos/sdk";
import { NET } from "./chain";
import { gateUrl } from "./sources";
import { useLive } from "./store";
import type { Market } from "./trade";

const d = NET.d as Record<string, string | undefined>;
/**
 * VITE_TRADE, when the page is built: "pools" is the contract in which each market has a pool of its own, and a contract's
 * address is a copy of it. Without it this is the page of the contract with one pool for all.
 */
const asked = import.meta.env.VITE_TRADE as string | undefined;
export const POOLS = !!asked;
/** The contract, once it is in the deployment file. */
export const TRADE_ID = !asked ? d.trade : asked === "pools" ? d.trade_pools : asked;
const SERVER = "https://mochlos-api.201-18-198-162.sslip.io/api/ticks";
export const TICKS = new Ticks(import.meta.env.VITE_TICKS ?? (POOLS ? d.ticks_pools : d.ticks) ?? SERVER);
/** Older than this, a tick opens nothing. */
export const FRESH = 30;

// ---------------------------------------------------------------- one stream for the whole page

/** How far this computer's clock is behind the reporters'. Only a clock that is clearly wrong is corrected. */
let skew = 0;
/** Unix seconds, as the reporters count them. */
export const now = () => Date.now() / 1000 + skew;
export function currentTick(t: Tick | undefined, time: number, since: number) {
  // null means the wait is over. A disconnected stream need not emit another event.
  if (t) return time - t.at < FRESH ? t : null;
  return since && time - since >= 5 ? null : undefined;
}

/** The ticks that are signed for one contract. */
export interface TickLine {
  listen: (f: () => void) => () => void;
  snapshot: () => Tick | null | undefined;
  /** The last ones, for whoever has to bring a price to the contract. */
  recent: () => Tick[];
  /** One that went by before this page was open. */
  fetchTick: (at: number) => Promise<void>;
}
function tickLine(from: Ticks, on: boolean): TickLine {
  let newest: Tick | undefined;
  let started = 0;
  let kept: Tick[] = [];
  const snapshot = () => currentTick(newest, now(), started);
  const heard = new Set<() => void>();
  let end: (() => void) | undefined;
  let previous: ReturnType<typeof snapshot>;
  const check = () => {
    const value = snapshot();
    if (previous === value) return;
    previous = value;
    heard.forEach((f) => f());
  };
  const take = (t?: Tick) => {
    if (!t) return;
    if (!kept.some((k) => k.at === t.at)) kept = [...kept, t].filter((k) => k.at > t.at - 90);
    if (newest && t.at <= newest.at) return;
    newest = t;
    const off = t.at - Date.now() / 1000;
    // A replayed or delayed tick is never evidence that this clock is fast.
    skew = off > 2 ? off : 0;
    check();
  };
  const listen = (f: () => void) => {
    heard.add(f);
    if (on && !end) {
      started = now();
      previous = snapshot();
      const expiry = window.setInterval(check, 500);
      document.addEventListener("visibilitychange", check);
      const ask = () => void from.latest().then(take, () => undefined);
      ask();
      // the stream comes back by itself; meanwhile the newest one is asked for
      const stop = from.stream(take, ask);
      const slow = window.setInterval(() => (!newest || now() - newest.at > 15) && ask(), 5_000);
      end = () => {
        stop();
        window.clearInterval(slow);
        window.clearInterval(expiry);
        document.removeEventListener("visibilitychange", check);
      };
    }
    return () => {
      heard.delete(f);
      if (heard.size) return;
      end?.();
      end = undefined;
    };
  };
  const fetchTick = (at: number) => (kept.some((k) => k.at === at) ? Promise.resolve() : from.at(at).then(take, () => undefined));
  return { listen, snapshot, recent: () => kept, fetchTick };
}
export const LINE = tickLine(TICKS, !!TRADE_ID);
/** The contract that had one pool for all markets. Its ticks are signed for it alone. */
export const ONE_LINE = POOLS ? tickLine(new Ticks(d.ticks ?? SERVER), !!d.trade) : LINE;
export const { recent, fetchTick } = LINE;
export const useTick = (line = LINE) => useSyncExternalStore(line.listen, line.snapshot) ?? undefined;

/** Chart data is optional on older servers. It is never accepted as a live quote. */
export async function readHistory(id?: string): Promise<TickHistory | undefined> {
  try {
    const url = `${TICKS.url}/history${id ? `?market=${encodeURIComponent(id)}` : ""}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return;
    const h: TickHistory = await r.json();
    if (!h?.prices || !Number.isInteger(h.tolerance)) return;
    for (const points of Object.values(h.prices)) {
      if (!Array.isArray(points) || !points.every(p => Array.isArray(p) && Number.isSafeInteger(p[0]) && Number.isFinite(p[1]) && p[1] > 0)) return;
    }
    return h;
  } catch {
    // Live ticks still build candles from the moment the page opened.
  }
}

// ---------------------------------------------------------------- the price of one market

interface GateNow {
  mid: number;
  change: number;
  last: number;
}
async function gate(id: string): Promise<GateNow> {
  const r = await fetch(gateUrl(id, "tickers"));
  if (!r.ok) throw new Error(`Gate answered ${r.status}`);
  const [x] = (await r.json()) as { last: string; highest_bid: string; lowest_ask: string; change_percentage: string }[];
  const [bid, ask, last] = [Number(x.highest_bid), Number(x.lowest_ask), Number(x.last)];
  return { last, mid: bid > 0 && ask > 0 ? (bid + ask) / 2 : last, change: Number(x.change_percentage) / 100 };
}

/** Gate reports a rolling change in the last trade, not the midpoint of the current book. */
export function dayBase(g: GateNow) {
  const before = g.last / (1 + g.change);
  return before > 0 && Number.isFinite(before) ? before : undefined;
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
  const g = useLive(`gate-now:${m.id}`, () => gate(m.id), TRADE_ID ? 60_000 : 4_000);
  const tick = useSyncExternalStore(LINE.listen, LINE.snapshot);
  const before = g.data && dayBase(g.data);
  if (!TRADE_ID) return { price: g.data?.mid, day: g.data?.change, error: g.error?.message };
  const scale = tick?.shares?.[m.id];
  const changes = scale?.changes;
  if (scale?.pausedSince !== undefined) return { pausedSince: scale.pausedSince, changes };
  const said = tick ? priceIn(tick, m.id, m.toleranceBps) : undefined;
  if (!said) return { changes, error: tick === undefined ? undefined : "No price now" };
  const price = Number(said.price) / 1e14;
  const sharePrice = scale && scale.factor > 0 && scale.factor !== 1 ? price / scale.factor : undefined;
  const yesterday = changes?.findLast(([at]) => at <= tick!.at - 86400)?.[1] ?? 1;
  return { price, said, sharePrice, changes, at: tick!.at, day: before && price / (before * yesterday) - 1 };
}
