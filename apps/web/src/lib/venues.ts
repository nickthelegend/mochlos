/**
 * The exchanges where the tokens behind our prices really trade: Kraken over its public stream, Gate over its public API,
 * both read by the visitor's own browser. Nothing here is ours, and every place that shows it names the exchange.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { listing } from "./listing";
import { useLive } from "./store";

// ---------------------------------------------------------------- one Kraken stream for the whole page

interface KTicker {
  symbol: string;
  last: number;
  high: number;
  low: number;
  volume: number;
  vwap: number;
  change: number;
}
type Level = { price: number; qty: number };
interface KMessage {
  channel?: string;
  type?: string;
  method?: string;
  success?: boolean;
  symbol?: string;
  error?: string;
  data?: (KTicker & { bids?: Level[]; asks?: Level[] })[];
}
const DEPTH = 25;

let ws: WebSocket | undefined;
let tries = 0;
const wantTickers = new Map<string, number>();
const wantBooks = new Map<string, number>();
const tickers = new Map<string, KTicker>();
let tickersNow: ReadonlyMap<string, KTicker> = new Map();
const refused = new Set<string>();
interface Ladder {
  bids: Map<number, number>;
  asks: Map<number, number>;
  at: number;
}
const ladders = new Map<string, Ladder>();
const heardT = new Set<() => void>();
const heardB = new Set<() => void>();
let soon = 0;
/** Many messages a second, four pictures a second. */
function tell() {
  soon ||= window.setTimeout(() => {
    soon = 0;
    tickersNow = new Map(tickers);
    version++;
    heardT.forEach((f) => f());
    heardB.forEach((f) => f());
  }, 250);
}
let version = 0;

const say = (method: "subscribe" | "unsubscribe", channel: "ticker" | "book", symbol: string[]) => {
  if (ws?.readyState !== WebSocket.OPEN || !symbol.length) return;
  ws.send(JSON.stringify({ method, params: channel === "book" ? { channel, symbol, depth: DEPTH } : { channel, symbol, event_trigger: "trades" } }));
};
function open() {
  if (ws || (!wantTickers.size && !wantBooks.size)) return;
  const s = new WebSocket("wss://ws.kraken.com/v2");
  ws = s;
  s.onopen = () => {
    tries = 0;
    say("subscribe", "ticker", [...wantTickers.keys()]);
    say("subscribe", "book", [...wantBooks.keys()]);
  };
  s.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as KMessage;
    if (m.method === "subscribe" && m.success === false && m.symbol) {
      refused.add(m.symbol);
      return tell();
    }
    if (m.channel === "ticker") for (const t of m.data ?? []) tickers.set(t.symbol, t);
    else if (m.channel === "book") {
      for (const b of m.data ?? []) {
        let l = ladders.get(b.symbol);
        if (!l || m.type === "snapshot") ladders.set(b.symbol, (l = { bids: new Map(), asks: new Map(), at: 0 }));
        for (const side of ["bids", "asks"] as const) {
          for (const { price, qty } of b[side] ?? []) qty ? l[side].set(price, qty) : l[side].delete(price);
          // what fell out of the depth we asked for gets no more updates
          const kept = [...l[side].keys()].sort((x, y) => (side === "bids" ? y - x : x - y));
          for (const p of kept.slice(DEPTH)) l[side].delete(p);
        }
        l.at = Date.now();
      }
    } else return;
    tell();
  };
  s.onclose = () => {
    if (ws === s) ws = undefined;
    ladders.clear();
    window.setTimeout(open, Math.min(30_000, 1_000 * 2 ** tries++));
  };
  s.onerror = () => s.close();
}
function want(map: Map<string, number>, channel: "ticker" | "book", symbols: string[]) {
  const fresh = symbols.filter((x) => !map.has(x));
  for (const x of symbols) map.set(x, (map.get(x) ?? 0) + 1);
  if (ws) say("subscribe", channel, fresh);
  else open();
  return () => {
    const done = symbols.filter((x) => {
      const n = map.get(x)! - 1;
      if (n) map.set(x, n);
      else map.delete(x);
      return !n;
    });
    say("unsubscribe", channel, done);
    if (channel === "book") for (const x of done) ladders.delete(x);
    if (!wantTickers.size && !wantBooks.size && ws) {
      const s = ws;
      ws = undefined;
      s.onclose = null;
      s.close();
    }
  };
}

// ---------------------------------------------------------------- the last 24 hours

export interface Day {
  /** Last trade, and the one 24 hours before it, in dollars. */
  last: number;
  before: number;
  high: number;
  low: number;
  /** Dollars traded in the token on both exchanges together. */
  volume: number;
}
type GateRow = { currency_pair: string; last: string; change_percentage: string; high_24h: string; low_24h: string; quote_volume: string };
async function gateDays(ids: string[]): Promise<Record<string, Omit<Day, "before"> & { before: number }>> {
  const all = await Promise.all(
    ids.map(async (id) => {
      const r = await fetch(`https://api.gateio.ws/api/v4/spot/tickers?currency_pair=${listing(id).gate}`).catch(() => undefined);
      if (!r?.ok) return undefined;
      const [x] = (await r.json()) as GateRow[];
      const last = Number(x?.last);
      return last > 0 ? ([id, { last, before: last / (1 + Number(x.change_percentage) / 100), high: Number(x.high_24h), low: Number(x.low_24h), volume: Number(x.quote_volume) }] as const) : undefined;
    }),
  );
  const got = all.filter((x) => x !== undefined);
  if (!got.length) throw new Error("Gate is not answering");
  return Object.fromEntries(got);
}
const listenT = (f: () => void) => {
  heardT.add(f);
  return () => void heardT.delete(f);
};
/** What the tokens did in 24 hours. Change, high and low are from the exchange where more was traded, the volume is both. */
export function useDays(ids: string[]): Record<string, Day> {
  const key = ids.join();
  useEffect(() => (key ? want(wantTickers, "ticker", key.split(",").map((id) => listing(id).kraken)) : undefined), [key]);
  const k = useSyncExternalStore(listenT, () => tickersNow);
  const g = useLive(key ? `gate-days:${key}` : null, () => gateDays(ids), 60_000).data;
  return useMemo(() => {
    const out: Record<string, Day> = {};
    for (const id of key.split(",")) {
      const t = k.get(listing(id).kraken), gate = g?.[id];
      const own = t && t.last > 0 ? { last: t.last, before: t.last - t.change, high: t.high, low: t.low, volume: t.volume * t.vwap } : undefined;
      const main = own && (!gate || own.volume >= gate.volume) ? own : gate;
      if (main) out[id] = { ...main, volume: (own?.volume ?? 0) + (gate?.volume ?? 0) };
    }
    return out;
  }, [key, k, g]);
}

// ---------------------------------------------------------------- the order book

export interface Book {
  venue: "Kraken" | "Gate";
  /** Price and dollars, best first. */
  asks: [number, number][];
  bids: [number, number][];
  error?: string;
}
const listenB = (f: () => void) => {
  heardB.add(f);
  return () => void heardB.delete(f);
};
const side = (m: Map<number, number>, down: boolean): [number, number][] => [...m].sort(([a], [b]) => (down ? b - a : a - b)).map(([p, q]) => [p, p * q]);
/** Worth showing: a few prices on both sides that are not far apart. */
const good = (b?: Book) => !!b && b.asks.length >= 5 && b.bids.length >= 5 && b.asks[0][0] / b.bids[0][0] < 1.01;

/** Kraken's public order book of the token behind the price, or Gate's where Kraken has none worth showing. */
export function useBook(id: string): Book | undefined {
  const symbol = listing(id).kraken;
  useEffect(() => want(wantBooks, "book", [symbol]), [symbol]);
  const v = useSyncExternalStore(listenB, () => version);
  const kraken = useMemo<Book | undefined>(() => {
    const l = ladders.get(symbol);
    return l && { venue: "Kraken", asks: side(l.asks, false), bids: side(l.bids, true) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, v]);
  // a moment for Kraken to answer before anybody else is asked
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    const t = window.setTimeout(() => setLate(true), 2_500);
    return () => window.clearTimeout(t);
  }, [symbol]);
  const ask = !good(kraken) && (late || refused.has(symbol) || !!kraken);
  const gate = useLive(
    ask ? `gate-book:${id}` : null,
    async (): Promise<Book> => {
      const r = await fetch(`https://api.gateio.ws/api/v4/spot/order_book?currency_pair=${listing(id).gate}&limit=${DEPTH}`);
      if (!r.ok) throw new Error(r.status === 400 ? "No public order book" : `Gate answered ${r.status}`);
      const j = (await r.json()) as { asks: [string, string][]; bids: [string, string][] };
      const rows = (x: [string, string][]) => x.map(([p, q]): [number, number] => [Number(p), Number(p) * Number(q)]);
      return { venue: "Gate", asks: rows(j.asks), bids: rows(j.bids) };
    },
    3_000,
  );
  if (good(kraken)) return kraken;
  if (gate.data && (good(gate.data) || !kraken)) return gate.data;
  if (kraken?.asks.length && kraken.bids.length) return kraken;
  return gate.error ? { venue: "Kraken", asks: [], bids: [], error: gate.error.message } : undefined;
}
