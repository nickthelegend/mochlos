/** Gate's public closes of the tokenized shares (SPYx against USDT and so on), which trade around the clock. No key. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Close } from "./coinbase.js";
import { REPO } from "./env.js";

/** The most candles Gate gives at once is 1,000. It only reaches 10,000 candles back: a year of hours, 100 days of quarters. */
const PAGE = 900;
const CACHE = resolve(REPO, ".cache/gate");
export const SOURCE = "https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=<ticker>X_USDT";

/** Every close after `from` up to and including `to`, each at the end of its candle. An hour or quarter without a trade repeats the last price. */
export async function closes(ticker: string, step: 900 | 3600, from: number, to: number): Promise<Close[]> {
  const file = resolve(CACHE, `${ticker}-${step}-${from}-${to}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as Close[];
  const found = new Map<number, number>();
  for (let start = from; start < to; start += PAGE * step) {
    const end = Math.min(start + PAGE * step, to) - step;
    const url = `${SOURCE.replace("<ticker>", ticker)}&interval=${step === 900 ? "15m" : "1h"}&from=${start}&to=${end}`;
    let rows: string[][] | undefined;
    for (let i = 0; !rows; i++) {
      const r = await fetch(url, { signal: AbortSignal.timeout(30_000) }).catch((e: Error) => e);
      if (r instanceof Response && r.ok) rows = (await r.json()) as string[][];
      else if (i === 5) throw new Error(`Gate didn't answer for ${ticker}x: ${r instanceof Response ? `HTTP ${r.status}` : r.message}`);
      else await new Promise((ok) => setTimeout(ok, 1000 * (i + 1)));
    }
    // time (start of the candle), dollars traded, close, high, low, open, amount, whether the candle is over
    for (const c of rows) if (+c[0] >= start && +c[0] <= end) found.set(+c[0] + step, +c[2]);
    await new Promise((ok) => setTimeout(ok, 120));
  }
  const all = [...found].sort((a, b) => a[0] - b[0]);
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(file, JSON.stringify(all));
  return all;
}
