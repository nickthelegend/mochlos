/**
 * The exchanges behind our prices: Kraken and Hyperliquid over their public streams, Gate over its public API, all read by
 * the visitor's own browser. Nothing here is ours, and every place that shows it names the exchange.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { gateUrl, sourcesOf, type Venue } from "./sources";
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

// ---------------------------------------------------------------- Hyperliquid's book, one at a time

type HLevel = { px: string; sz: string };
/** Each message is the whole book, best prices first. The stream comes back by itself. */
function hyperBook(coin: string, got: (b: Book) => void) {
  let s: WebSocket | undefined, gone = false, again = 0, beat = 0, n = 0;
  const go = () => {
    s = new WebSocket("wss://api.hyperliquid.xyz/ws");
    s.onopen = () => {
      n = 0;
      s?.send(JSON.stringify({ method: "subscribe", subscription: { type: "l2Book", coin } }));
      beat = window.setInterval(() => s?.readyState === WebSocket.OPEN && s.send('{"method":"ping"}'), 30_000);
    };
    s.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { channel?: string; data?: { coin: string; levels: [HLevel[], HLevel[]] } };
      if (m.channel !== "l2Book" || m.data?.coin !== coin) return;
      const rows = (x: HLevel[]) => x.map(({ px, sz }): [number, number] => [Number(px), Number(px) * Number(sz)]);
      got({ venue: "Hyperliquid", bids: rows(m.data.levels[0]), asks: rows(m.data.levels[1]) });
    };
    s.onclose = () => {
      window.clearInterval(beat);
      if (!gone) again = window.setTimeout(go, Math.min(30_000, 1_000 * 2 ** n++));
    };
    s.onerror = () => s?.close();
  };
  go();
  return () => {
    gone = true;
    window.clearTimeout(again);
    window.clearInterval(beat);
    s?.close();
  };
}

// ---------------------------------------------------------------- the last 24 hours

export interface Day {
  /** Last trade, and the one 24 hours before it, in dollars. */
  last: number;
  before: number;
  high?: number;
  low?: number;
  /** Dollars traded on the exchanges we read, together. */
  volume: number;
}
type GateRow = { last: string; change_percentage: string; high_24h: string; low_24h: string; quote_volume?: string; volume_24h_quote?: string };
async function gateDay(id: string): Promise<Day | undefined> {
  const r = await fetch(gateUrl(id, "tickers")).catch(() => undefined);
  if (!r?.ok) return undefined;
  const [x] = (await r.json()) as GateRow[];
  const last = Number(x?.last);
  return last > 0 ? { last, before: last / (1 + Number(x.change_percentage) / 100), high: Number(x.high_24h), low: Number(x.low_24h), volume: Number(x.quote_volume ?? x.volume_24h_quote) } : undefined;
}
async function gateDays(ids: string[]): Promise<Record<string, Day>> {
  const all = await Promise.all(ids.map(async (id) => [id, await gateDay(id)] as const));
  const got = all.flatMap(([id, d]) => (d ? [[id, d] as const] : []));
  if (!got.length) throw new Error("Gate is not answering");
  return Object.fromEntries(got);
}
type Ctx = { prevDayPx: string; dayNtlVlm: string; midPx: string | null; markPx: string };
/** All of trade.xyz's perpetuals in one answer. It has no high and low. */
async function hyperDays(): Promise<Record<string, Day>> {
  const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: '{"type":"metaAndAssetCtxs","dex":"xyz"}' });
  if (!r.ok) throw new Error(`Hyperliquid answered ${r.status}`);
  const [meta, ctx] = (await r.json()) as [{ universe: { name: string }[] }, Ctx[]];
  return Object.fromEntries(meta.universe.map((u, i) => [u.name, { last: Number(ctx[i].midPx ?? ctx[i].markPx), before: Number(ctx[i].prevDayPx), volume: Number(ctx[i].dayNtlVlm) }]));
}
const listenT = (f: () => void) => {
  heardT.add(f);
  return () => void heardT.delete(f);
};
/** What the exchanges behind a price did in 24 hours. The change is from the one where most was traded, the volume is of all. */
export function useDays(ids: string[]): Record<string, Day> {
  const key = ids.join();
  const list = useMemo(() => (key ? key.split(",") : []), [key]);
  useEffect(() => want(wantTickers, "ticker", list.flatMap((id) => sourcesOf(id).kraken ?? [])), [list]);
  const k = useSyncExternalStore(listenT, () => tickersNow);
  const g = useLive(key ? `gate-days:${key}` : null, () => gateDays(list), 120_000).data;
  const h = useLive(list.some((id) => sourcesOf(id).hyper) ? "hyper-days" : null, hyperDays, 60_000).data;
  return useMemo(() => {
    const out: Record<string, Day> = {};
    for (const id of list) {
      const { kraken, hyper } = sourcesOf(id), t = kraken ? k.get(kraken) : undefined;
      const own: Day | undefined = t && t.last > 0 ? { last: t.last, before: t.last - t.change, high: t.high, low: t.low, volume: t.volume * t.vwap } : undefined;
      const all = [own, g?.[id], hyper ? h?.[hyper] : undefined].filter((x): x is Day => !!x && x.before > 0).sort((a, b) => b.volume - a.volume);
      if (!all.length) continue;
      const range = all.find((x) => x.high && x.low);
      out[id] = { ...all[0], high: range?.high, low: range?.low, volume: all.reduce((n, x) => n + x.volume, 0) };
    }
    return out;
  }, [list, k, g, h]);
}

// ---------------------------------------------------------------- the order book

export interface Book {
  venue: Venue;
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
type GateBook = Record<"asks" | "bids", ([string, string] | { p: string; s: number })[]>;
/** Gate counts perpetuals in contracts of a part of a share. */
const contracts = new Map<string, Promise<number>>();
function perContract(id: string): Promise<number> {
  const { symbol, spot } = sourcesOf(id).gate;
  if (spot) return Promise.resolve(1);
  let n = contracts.get(symbol);
  if (!n) {
    n = fetch(`https://api.gateio.ws/api/v4/futures/usdt/contracts/${symbol}`).then(async (r) => {
      if (!r.ok) throw new Error(`Gate answered ${r.status}`);
      return Number(((await r.json()) as { quanto_multiplier: string }).quanto_multiplier) || 1;
    });
    n.catch(() => contracts.delete(symbol));
    contracts.set(symbol, n);
  }
  return n;
}

/** The public order book of an exchange our price is from: Kraken's or Hyperliquid's, and Gate's where neither has one worth showing. */
export function useBook(id: string): Book | undefined {
  const { kraken: symbol, hyper: coin, book: first } = sourcesOf(id);
  const onKraken = first === "Kraken" ? symbol : undefined, onHyper = first === "Hyperliquid" ? coin : undefined;
  useEffect(() => (onKraken ? want(wantBooks, "book", [onKraken]) : undefined), [onKraken]);
  const v = useSyncExternalStore(listenB, () => version);
  const kraken = useMemo<Book | undefined>(() => {
    const l = onKraken ? ladders.get(onKraken) : undefined;
    return l && { venue: "Kraken", asks: side(l.asks, false), bids: side(l.bids, true) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onKraken, v]);
  const [hyper, setHyper] = useState<{ coin: string; book: Book }>();
  useEffect(() => {
    if (!onHyper) return;
    let held: Book | undefined, soon = 0;
    const end = hyperBook(onHyper, (b) => {
      held = b;
      soon ||= window.setTimeout(() => {
        soon = 0;
        if (held) setHyper({ coin: onHyper, book: held });
      }, 250);
    });
    return () => {
      end();
      window.clearTimeout(soon);
    };
  }, [onHyper]);
  const main = onHyper ? (hyper?.coin === onHyper ? hyper.book : undefined) : kraken;
  // a moment for the first one to answer before anybody else is asked
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    const t = window.setTimeout(() => setLate(true), 2_500);
    return () => window.clearTimeout(t);
  }, [id]);
  const ask = first === "Gate" || (!good(main) && (late || (!!onKraken && refused.has(onKraken)) || !!main));
  const gate = useLive(
    ask ? `gate-book:${id}` : null,
    async (): Promise<Book> => {
      const [r, per] = await Promise.all([fetch(gateUrl(id, "order_book", { limit: DEPTH })), perContract(id)]);
      if (!r.ok) throw new Error(r.status === 400 ? "No public order book" : `Gate answered ${r.status}`);
      const j = (await r.json()) as GateBook;
      const rows = (x: GateBook["asks"]) => x.map((l): [number, number] => (Array.isArray(l) ? [Number(l[0]), Number(l[0]) * Number(l[1])] : [Number(l.p), Number(l.p) * l.s * per]));
      return { venue: "Gate", asks: rows(j.asks), bids: rows(j.bids) };
    },
    3_000,
  );
  if (good(main)) return main;
  if (gate.data && (good(gate.data) || !main)) return gate.data;
  if (main?.asks.length && main.bids.length) return main;
  return gate.error ? { venue: first, asks: [], bids: [], error: gate.error.message } : undefined;
}
