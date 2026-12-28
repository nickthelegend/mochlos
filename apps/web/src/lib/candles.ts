/** Real candles for the trade chart: Gate's public ones, read by the visitor's own browser, with the newest kept up to date. */
import { useEffect, useState } from "react";
import { assetInfo } from "@mochlos/sdk";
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

/** The newest `limit` candles, joined. One more is read, because the first needs the close before it. */
async function read(pair: string, step: Step, limit: number): Promise<Candle[]> {
  const r = await fetch(`${API}/candlesticks?currency_pair=${pair}&interval=${step}&limit=${limit + 1}`);
  if (!r.ok) throw new Error(`Gate answered ${r.status}`);
  const rows = ((await r.json()) as string[][])
    .map((x) => ({ time: Number(x[0]), close: Number(x[2]), high: Number(x[3]), low: Number(x[4]), open: Number(x[5]) }))
    .filter((c) => c.close > 0);
  return joined(rows).slice(rows.length > limit ? 1 : 0);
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

export function useCandles(id: string, step: Step): Candles {
  const key = `${id}:${step}`;
  const [c, set] = useState<Candles>({ key, rows: [], tail: [] });
  useEffect(() => {
    const pair = gatePair(assetInfo(id))!;
    let gone = false;
    let newest = 0;
    const go = async () => {
      if (document.hidden && newest) return;
      try {
        const tail = await read(pair, step, newest ? 3 : 500);
        if (gone || !tail.length) return;
        // after a long time in the background the newest few don't reach back to what is drawn: read them all again
        const whole = !newest ? tail : tail[0].time > newest ? await read(pair, step, 500) : undefined;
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
  }, [id, step, key]);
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
