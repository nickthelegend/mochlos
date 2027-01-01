/** Short candles use the signed continuous price. Longer ones are Gate's own trades. */
import { useEffect, useMemo, useState } from "react";
import { HISTORY_SECONDS, priceIn, type Median } from "@mochlos/sdk";
import { now, readHistory, recent, type Quote } from "./ticks";
import type { Market } from "./trade";
import { gateUrl, sourcesOf, type Venue } from "./sources";

export interface Candle {
  /** Start, unix seconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Dollars traded on the exchange the candle is from. Our own ticks have none. */
  volume?: number;
}
export type Step = "1m" | "5m" | "15m" | "1h" | "4h" | "1d" | "1w";
export const STEPS: Step[] = ["1m", "5m", "15m", "1h", "4h", "1d", "1w"];
export const SECONDS: Record<Step, number> = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14_400, "1d": 86_400, "1w": 604_800 };

const LIVE = 4_000;

/**
 * Each candle opens where the one before it closed. On a thin market the first trade of an hour often stands dollars away from the
 * last one, and drawn as traded the bodies hang in the air. Every close is the exchange's own, and no traded price is left out: such a first trade is in the wick.
 */
export const joined = (rows: Candle[]): Candle[] =>
  rows.map((c, i) => {
    const open = i ? rows[i - 1].close : c.open;
    return { ...c, open, high: Math.max(c.high, c.open, open), low: Math.min(c.low, c.open, open) };
  });

/** Convert before joining, or a split draws a huge false wick. A candle spanning a change mixes units. */
export function continuous(rows: Candle[], step: Step, changes: [number, number][]): Candle[] {
  const seconds = SECONDS[step];
  return rows.flatMap(({ time, open, high, low, close, ...rest }) => {
    if (changes.some(([at]) => time < at && at < time + seconds)) return [];
    const factor = changes.findLast(([at]) => at <= time)?.[1] ?? 1;
    return [{ time, open: open * factor, high: high * factor, low: low * factor, close: close * factor, ...rest }];
  });
}

type Raw = (string | number)[];
/** Kraken has some tickers that Gate doesn't. */
async function kraken(id: string, step: Step): Promise<Candle[]> {
  const symbol = sourcesOf(id).kraken;
  if (!symbol) throw new Error("No candles for this market");
  const r = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(symbol.replace("/", ""))}&interval=${SECONDS[step] / 60}&asset_class=tokenized_asset`);
  if (!r.ok) throw new Error(`Kraken answered ${r.status}`);
  const j = (await r.json()) as { error: string[]; result?: Record<string, Raw[] | number> };
  const rows = Object.values(j.result ?? {}).find(Array.isArray);
  if (!rows) throw new Error("No candles for this market");
  return rows.map((x) => ({ time: Number(x[0]), open: Number(x[1]), high: Number(x[2]), low: Number(x[3]), close: Number(x[4]), volume: Number(x[5]) * Number(x[6]) }));
}
type Perp = { t: number; o: string; h: string; l: string; c: string; sum: string };
async function gate(id: string, step: Step, limit: number): Promise<Candle[] | undefined> {
  const r = await fetch(gateUrl(id, "candlesticks", { interval: step === "1w" ? "7d" : step, limit }));
  if (r.status === 400) return undefined; // not listed there
  if (!r.ok) throw new Error(`Gate answered ${r.status}`);
  return ((await r.json()) as (string[] | Perp)[]).map((x) =>
    Array.isArray(x)
      ? { time: Number(x[0]), close: Number(x[2]), high: Number(x[3]), low: Number(x[4]), open: Number(x[5]), volume: Number(x[1]) }
      : { time: x.t, close: Number(x.c), high: Number(x.h), low: Number(x.l), open: Number(x.o), volume: Number(x.sum) },
  );
}
const notOnGate = new Set<string>();
/** The newest `limit` candles, joined. One more is read, because the first needs the close before it. */
async function read(id: string, step: Step, limit: number, changes: [number, number][]): Promise<Candle[]> {
  const rows = notOnGate.has(id) ? undefined : await gate(id, step, limit + 1);
  if (!rows?.length) notOnGate.add(id);
  const all = (rows?.length ? rows : (await kraken(id, step)).slice(-limit - 1)).filter((c) => c.close > 0);
  return joined(continuous(all, step, changes)).slice(-limit);
}

export interface Candles {
  /** Which market and step `rows` belong to. */
  key: string;
  rows: Candle[];
  /** The newest few, oldest first, as Gate had them at `at`: a finished candle gets its last word here too. */
  tail: Candle[];
  /** When the newest answer came in. */
  at?: number;
  error?: string;
}

/** Later copies of the same tick win. Empty buckets stay empty, even across a restart. */
export function tickCandles(points: Median[], seconds: 60 | 300, end: number): Candle[] {
  const seen = new Map(points.filter(([at, v]) => at > end - HISTORY_SECONDS && at <= end && Number.isFinite(v) && v > 0));
  const rows: Candle[] = [];
  for (const [at, v] of [...seen].sort(([a], [b]) => a - b)) {
    const time = Math.floor(at / seconds) * seconds;
    const last = rows.at(-1);
    if (!last || last.time !== time) rows.push({ time, open: v, high: v, low: v, close: v });
    else {
      last.high = Math.max(last.high, v);
      last.low = Math.min(last.low, v);
      last.close = v;
    }
  }
  return rows;
}

/** The short candles are made of our own signed ticks, as far back as those go. What is before them is the exchange's. */
export const signed = (step: Step) => step === "1m" || step === "5m";
export const candlesOf = (id: string): Venue => (notOnGate.has(id) ? "Kraken" : "Gate");
/** The exchange's candles up to our first one, and ours from there on. */
export const before = (theirs: Candle[], ours: Candle[]) => (ours.length ? [...theirs.filter((c) => c.time < ours[0].time), ...ours] : theirs);

export function useCandles({ id, toleranceBps }: Market, step: Step, quote: Quote): Candles {
  const changes = quote.changes ?? [];
  const short = signed(step);
  const key = `${id}:${step}:${JSON.stringify(changes)}`;
  const [c, set] = useState<Candles>({ key, rows: [], tail: [] });
  // Share observations across the two short intervals, including on an older server.
  const series = `${id}:${toleranceBps}`;
  const [live, setLive] = useState<{ series: string; points: Median[] }>({ series, points: [] });
  useEffect(() => {
    if (!short) return;
    let gone = false;
    const readBack = async () => {
      const h = await readHistory(id);
      if (gone || h?.tolerance !== toleranceBps || !Array.isArray(h.prices[id])) return;
      setLive(o => {
        const points = new Map([...h.prices[id], ...(o.series === series ? o.points : [])]);
        const cutoff = now() - HISTORY_SECONDS;
        return { series, points: [...points].filter(([at]) => at > cutoff) };
      });
    };
    const visible = () => { if (!document.hidden) void readBack(); };
    void readBack();
    window.addEventListener("online", readBack);
    document.addEventListener("visibilitychange", visible);
    return () => {
      gone = true;
      window.removeEventListener("online", readBack);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [series, short, id, toleranceBps]);
  useEffect(() => {
    const at = quote.at;
    if (!short || !at) return;
    const local: Median[] = [];
    for (const t of recent()) {
      const said = priceIn(t, id, toleranceBps);
      if (said) local.push([t.at, Number(said.price) / 1e14]);
    }
    setLive(o => {
      const points = new Map(o.series === series ? o.points : []);
      for (const [time, value] of local) points.set(time, value);
      return { series, points: [...points].filter(([time]) => time > at - HISTORY_SECONDS) };
    });
  }, [series, short, id, toleranceBps, quote.at]);
  useEffect(() => {
    let gone = false;
    let newest = 0;
    const go = async () => {
      if (document.hidden && newest) return;
      try {
        const tail = await read(id, step, newest ? 3 : 500, changes);
        if (gone || !tail.length) return;
        // after a long time in the background the newest few don't reach back to what is drawn: read them all again
        const whole = !newest ? tail : tail[0].time > newest ? await read(id, step, 500, changes) : undefined;
        if (gone) return;
        if (whole?.length) set({ key, rows: whole, tail: [], at: Date.now() });
        else set((o) => ({ ...o, tail, at: Date.now(), error: undefined }));
        newest = tail.at(-1)!.time;
      } catch (e) {
        if (!gone) set((o) => ({ ...(o.key === key ? o : { key, rows: [], tail: [] }), error: e instanceof Error ? e.message : String(e) }));
      }
    };
    void go();
    // behind our own candles theirs only have to be there once
    if (short) return () => void (gone = true);
    const t = window.setInterval(go, LIVE);
    return () => {
      gone = true;
      window.clearInterval(t);
    };
  }, [id, step, key, short]);
  const rows = useMemo(() => {
    if (!short) return [];
    const points = live.series === series ? live.points : [];
    return before(c.key === key ? c.rows : [], tickCandles(points, step === "1m" ? 60 : 300, quote.at ?? Math.floor(now())));
  }, [series, short, step, live, quote.at, c, key]);
  if (short) return { key, rows, tail: [], error: quote.error };
  return c.key === key ? c : { key, rows: [], tail: [] };
}
