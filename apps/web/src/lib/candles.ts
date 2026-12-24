/** Real candles for the trade chart: Gate's public ones, read by the visitor's own browser, with the last one kept live. */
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

async function read(pair: string, step: Step, limit: number): Promise<Candle[]> {
  const r = await fetch(`${API}/candlesticks?currency_pair=${pair}&interval=${step}&limit=${limit}`);
  if (!r.ok) throw new Error(`Gate answered ${r.status}`);
  return ((await r.json()) as string[][])
    .map((x) => ({ time: Number(x[0]), close: Number(x[2]), high: Number(x[3]), low: Number(x[4]), open: Number(x[5]) }))
    .filter((c) => c.close > 0);
}

export interface Candles {
  /** Which market and step `rows` belong to. */
  key: string;
  rows: Candle[];
  last?: Candle;
  /** When the newest answer came in. */
  at?: number;
  error?: string;
}

export function useCandles(id: string, step: Step): Candles {
  const key = `${id}:${step}`;
  const [c, set] = useState<Candles>({ key, rows: [] });
  useEffect(() => {
    const pair = gatePair(assetInfo(id))!;
    let gone = false;
    let have = false;
    const go = async () => {
      if (document.hidden && have) return;
      try {
        const rows = await read(pair, step, have ? 3 : 500);
        if (gone || !rows.length) return;
        if (have) set((o) => ({ ...o, last: rows.at(-1), at: Date.now(), error: undefined }));
        else set({ key, rows, last: rows.at(-1), at: Date.now() });
        have = true;
      } catch (e) {
        if (!gone) set((o) => ({ ...(o.key === key ? o : { key, rows: [] }), error: e instanceof Error ? e.message : String(e) }));
      }
    };
    void go();
    const t = window.setInterval(go, LIVE);
    return () => {
      gone = true;
      window.clearInterval(t);
    };
  }, [id, step, key]);
  return c.key === key ? c : { key, rows: [] };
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
