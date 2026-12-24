/**
 * pnpm year:trade                    how often a position opened at midnight UTC would have been liquidated within a day,
 *                                    for every ticker, side and leverage of the last year; writes packages/sdk/src/past-trades.ts
 * pnpm year:trade --to 2026-12-24    the year that ends there (00:00 UTC)
 *
 * The rule is the contract's, from the SDK, with its fees. Prices are Gate's public hourly candles of SPYx and so on: the
 * position opens at the day's first price and an hour's worst price counts, because a liquidation needs only two prices
 * ten seconds apart. Orders really fill at the middle of three exchanges, so this is close to the truth and not the truth.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { entryAt, maxWin, sizeOf, tradeFee, unitsOf, worthAt } from "@mochlos/sdk";
import { REPO } from "./env.js";
import { SOURCE } from "./gate.js";

const { values: said } = parseArgs({ options: { to: { type: "string", default: "2026-12-24" } } });
const DAY = 86_400;
const HOUR = 3_600;
const to = Date.parse(`${said.to}T00:00:00Z`) / 1000;
if (!Number.isInteger(to) || to * 1000 > Date.now()) {
  console.error("--to needs a past day, like 2026-12-24");
  process.exit(1);
}
const from = to - 365 * DAY;
const TICKERS: [string, number][] = [["SPY", 20], ["QQQ", 20], ["GLD", 20], ["NVDA", 10], ["AAPL", 10], ["TSLA", 10]];
const STAKE = 100n * 10_000_000n;

interface Hour {
  open: bigint;
  high: bigint;
  low: bigint;
}
const price = (v: string) => BigInt(Math.round(Number(v) * 1e6)) * 100_000_000n;
async function hours(ticker: string): Promise<Map<number, Hour>> {
  const found = new Map<number, Hour>();
  for (let start = from; start < to; start += 900 * HOUR) {
    const url = `${SOURCE.replace("<ticker>", ticker)}&interval=1h&from=${start}&to=${Math.min(start + 900 * HOUR, to) - HOUR}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`Gate answered ${r.status} for ${ticker}x`);
    // time (start of the candle), dollars traded, close, high, low, open
    for (const c of (await r.json()) as string[][]) found.set(Number(c[0]), { open: price(c[5]), high: price(c[3]), low: price(c[4]) });
  }
  return found;
}

function liquidated(day: number, of: Map<number, Hour>, long: boolean, leverage: number): boolean {
  const size = sizeOf(STAKE, leverage * 100);
  const entry = entryAt(of.get(day)!.open, long, 0);
  const held = { long, stake: STAKE - tradeFee(size), size, units: unitsOf(size, entry, long), entry, max_win: maxWin(STAKE, size), opened: BigInt(day) };
  for (let h = 0; h < 24; h++) {
    const x = of.get(day + h * HOUR);
    if (x && worthAt(held, long ? x.low : x.high, day + (h + 1) * HOUR).past) return true;
  }
  return false;
}

const out: string[] = [];
for (const [ticker, max] of TICKERS) {
  const of = await hours(ticker);
  const days = Array.from({ length: 365 }, (_, i) => from + i * DAY);
  const missing = days.filter((d) => !of.has(d));
  if (missing.length) throw new Error(`${ticker}x: no first price on ${missing.length} days`);
  const count = (long: boolean) => Array.from({ length: max - 1 }, (_, i) => days.filter((d) => liquidated(d, of, long, i + 2)).length);
  const [long, short] = [count(true), count(false)];
  console.log(`${ticker} ${max}x: ${long.at(-1)} of 365 days a long, ${short.at(-1)} a short`);
  out.push(`  ${ticker}: { long: [${long.join(", ")}], short: [${short.join(", ")}] },`);
}
writeFileSync(
  resolve(REPO, "packages/sdk/src/past-trades.ts"),
  `/** Written by \`pnpm year:trade\`: on how many of the 365 days before ${said.to} a position opened at 00:00 UTC would have been liquidated within a day, at 2x, 3x and so on. Hourly highs and lows of Gate. */
export const PAST_TRADES_TO = "${said.to}";
export const PAST_TRADES: Record<string, { long: number[]; short: number[] }> = {
${out.join("\n")}
};
`,
);
