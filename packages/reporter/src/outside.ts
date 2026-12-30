import { price, type PricePoint, type PriceSample } from "@mochlos/sdk";
import type { Ticker } from "./sources.js";

interface Chart {
  meta: { symbol: string; currency: string; regularMarketPrice: number; regularMarketTime: number; dataGranularity: string };
  timestamp: number[];
  indicators: { quote: { open: (number | null)[] }[] };
}

/** Reflector re-stamps XAU. Use the earliest observation of the current value,
 * and withhold a comparison when the history does not reach a different value. */
export function goldEstimate(records: PricePoint[]): PriceSample | undefined {
  const changed = records.findIndex(p => p.price !== records[0].price);
  if (changed <= 0) return;
  // SPDR's reported ounces per GLD share, 29 Dec 2026 (docs/PRICES.md).
  return { usd: price(records[0].price) * 0.09158379, at: Number(records[changed - 1].timestamp) };
}

let waitUntil = 0;
/** One chart per ticker. Never substitute the HTTP response date for the exchange timestamp. */
async function chart(t: Ticker, range: "1d" | "7d"): Promise<Chart> {
  if (Date.now() < waitUntil) throw new Error("Yahoo Finance asked us to wait.");
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${t}?range=${range}&interval=1m`, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; Mochlos/1.0; +https://github.com/nickthelegend/mochlos)" },
    signal: AbortSignal.timeout(8_000),
  });
  if (r.status === 429 || r.status === 403) {
    const retry = r.headers.get("retry-after") ?? "";
    const until = /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry);
    waitUntil = Math.max(Date.now() + 300_000, until || 0);
  }
  if (!r.ok) throw new Error(`Yahoo Finance returned HTTP ${r.status}.`);
  const data = (await r.json()).chart?.result?.[0] as Chart | undefined;
  if (data?.meta?.symbol !== t || data.meta.currency !== "USD" || data.meta.dataGranularity !== "1m")
    throw new Error(`Yahoo Finance did not return a USD minute chart for ${t}.`);
  return data;
}

export async function quote(t: Ticker): Promise<PriceSample> {
  const { meta } = await chart(t, "1d");
  if (!(Number.isFinite(meta.regularMarketPrice) && meta.regularMarketPrice > 0 && Number.isSafeInteger(meta.regularMarketTime)))
    throw new Error(`Yahoo Finance has no timed price for ${t}.`);
  return { usd: meta.regularMarketPrice, at: meta.regularMarketTime };
}

export async function bars(t: Ticker) {
  const { timestamp, indicators } = await chart(t, "7d");
  const opens = indicators.quote[0].open;
  const prices = new Map<number, number>();
  timestamp.forEach((at, i) => {
    const p = opens[i];
    if (at % 60 === 0 && p !== null && Number.isFinite(p) && p > 0) prices.set(at, p);
  });
  return prices;
}
