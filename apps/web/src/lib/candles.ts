/** Short candles use the signed continuous price. Longer ones are Gate's own trades. */
import { useEffect, useMemo, useState } from "react";
import { assetInfo, HISTORY_SECONDS, priceIn, type Median } from "@mochlos/sdk";
import { now, readHistory, recent, type Quote } from "./ticks";
import type { Market } from "./trade";
import { gatePair } from "./history";

export interface Candle {
  /** Start, unix seconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}
export type Step = "1m" | "5m" | "15m" | "1h" | "1d";
export const STEPS: Step[] = ["1m", "5m", "15m", "1h", "1d"];

const API = "https://api.gateio.ws/api/v4/spot";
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
  const seconds = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "1d": 86400 }[step];
  return rows.flatMap(({ time, open, high, low, close }) => {
    if (changes.some(([at]) => time < at && at < time + seconds)) return [];
    const factor = changes.findLast(([at]) => at <= time)?.[1] ?? 1;
    return [{ time, open: open * factor, high: high * factor, low: low * factor, close: close * factor }];
  });
}

/** The newest `limit` candles, joined. One more is read, because the first needs the close before it. */
async function read(pair: string, step: Step, limit: number, changes: [number, number][]): Promise<Candle[]> {
  const r = await fetch(`${API}/candlesticks?currency_pair=${pair}&interval=${step}&limit=${limit + 1}`);
  if (!r.ok) throw new Error(`Gate answered ${r.status}`);
  const rows = ((await r.json()) as string[][])
    .map((x) => ({ time: Number(x[0]), close: Number(x[2]), high: Number(x[3]), low: Number(x[4]), open: Number(x[5]) }))
    .filter((c) => c.close > 0);
  return joined(continuous(rows, step, changes)).slice(-limit);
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

export const sourceOf = (step: Step) => step === "1m" || step === "5m" ? "Ours" : "Gate";

export function useCandles({ id, toleranceBps }: Market, step: Step, quote: Quote): Candles {
  const changes = quote.changes ?? [];
  const short = sourceOf(step) === "Ours";
  const key = `${id}:${step}:${short ? toleranceBps : JSON.stringify(changes)}`;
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
    if (short) return;
    const pair = gatePair(assetInfo(id))!;
    let gone = false;
    let newest = 0;
    const go = async () => {
      if (document.hidden && newest) return;
      try {
        const tail = await read(pair, step, newest ? 3 : 500, changes);
        if (gone || !tail.length) return;
        // after a long time in the background the newest few don't reach back to what is drawn: read them all again
        const whole = !newest ? tail : tail[0].time > newest ? await read(pair, step, 500, changes) : undefined;
        if (gone) return;
        if (whole?.length) set({ key, rows: whole, tail: [], at: Date.now() });
        else set((o) => ({ ...o, tail, at: Date.now(), error: undefined }));
        newest = tail.at(-1)!.time;
      } catch (e) {
        if (!gone) set((o) => ({ ...(o.key === key ? o : { key, rows: [], tail: [] }), error: e instanceof Error ? e.message : String(e) }));
      }
    };
    void go();
    const t = window.setInterval(go, LIVE);
    return () => {
      gone = true;
      window.clearInterval(t);
    };
  }, [id, step, key, short]);
  const rows = useMemo(() => {
    if (!short) return [];
    const points = live.series === series ? live.points : [];
    return tickCandles(points, step === "1m" ? 60 : 300, quote.at ?? Math.floor(now()));
  }, [series, short, step, live, quote.at]);
  if (short) return { key, rows, tail: [], error: quote.error };
  return c.key === key ? c : { key, rows: [], tail: [] };
}

/** Change over the last 24 hours, as Gate has it. */
export function useDay(id: string) {
  const [day, set] = useState<{ id: string; change: number }>();
  useEffect(() => {
    let gone = false;
    const go = () =>
      fetch(`${API}/tickers?currency_pair=${gatePair(assetInfo(id))}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((x: { change_percentage: string }[]) => !gone && set({ id, change: Number(x[0].change_percentage) / 100 }))
        .catch(() => undefined);
    void go();
    const t = window.setInterval(go, 60_000);
    return () => {
      gone = true;
      window.clearInterval(t);
    };
  }, [id]);
  return day?.id === id ? day.change : undefined;
}
