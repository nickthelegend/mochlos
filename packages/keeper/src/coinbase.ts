/** Coinbase's public 15-minute closes, for days Reflector's testnet feed no longer has (it keeps about 22 hours). No key. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PricePoint } from "@mochlos/sdk";
import { REPO } from "./env.js";

export const DAY = 86_400;
const STEP = 900;
/** The most candles Coinbase gives at once. */
const PAGE = 300;
const CACHE = resolve(REPO, ".cache/coinbase");
export const SOURCE = "https://api.exchange.coinbase.com/products/<pair>/candles?granularity=900";

/** Unix seconds and dollars, oldest first. Each close stands at the end of its quarter of an hour. */
export type Close = [time: number, usd: number];

/** Every close after `from` up to and including `to`. Quarters without a trade have none. Kept in .cache, so a second run is quick. */
export async function closes(pair: string, from: number, to: number): Promise<Close[]> {
  const file = resolve(CACHE, `${pair}-${from}-${to}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as Close[];
  const found = new Map<number, number>();
  for (let start = from; start < to; start += PAGE * STEP) {
    const end = Math.min(start + PAGE * STEP, to) - STEP;
    const url = `${SOURCE.replace("<pair>", pair)}&start=${start}&end=${end}`;
    let rows: number[][] | undefined;
    for (let i = 0; !rows; i++) {
      const r = await fetch(url, { headers: { "user-agent": "curl/8" }, signal: AbortSignal.timeout(30_000) }).catch((e: Error) => e);
      if (r instanceof Response && r.ok) rows = (await r.json()) as number[][];
      else if (i === 5) throw new Error(`Coinbase didn't answer for ${pair}: ${r instanceof Response ? `HTTP ${r.status}` : r.message}`);
      else await new Promise((ok) => setTimeout(ok, 1000 * (i + 1)));
    }
    // time (start of the quarter), low, high, open, close, volume
    for (const c of rows) if (c[0] >= start && c[0] <= end) found.set(c[0] + STEP, c[4]);
    await new Promise((ok) => setTimeout(ok, 120));
  }
  const all = [...found].sort((a, b) => a[0] - b[0]);
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(file, JSON.stringify(all));
  return all;
}

/** As the replay takes them: Reflector's 14 decimals. */
export const tapeOf = (c: Close[]): PricePoint[] => c.map(([t, usd]) => ({ timestamp: BigInt(t), price: BigInt(Math.round(usd * 1e14)) }));
