import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { worthAt } from "@mochlos/sdk";
import { adverse, HOUR, position, price, type Hour } from "./hourly.js";

const USD = 10_000_000n;
export const LEVERAGE = 2; // where /cover starts
const LEVELS = [2, 3, 4, 5, 6, 8, 10, 15, 20];
const SIZE = 1000n * USD;
const ETFS = ["SPY", "QQQ", "GLD"]; // up to 20x; the stocks up to 10x
const LENGTH = 30 * 24;
const date = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
const cents = (n: number) => Math.round(n * 100) / 100;

export function month(rows: Hour[], start: number, leverage = LEVERAGE) {
  const entry = rows[start].open, put = SIZE / BigInt(leverage);
  const p = position(put, false, leverage, entry, 0);
  const exit = rows[start + LENGTH].open;
  const held = 1000 * Number(exit - entry) / Number(entry);
  const result = (left: bigint, end: "close" | "line" | "cap") => {
    const short = Number(left - put) / Number(USD);
    return { held, short, both: held + short, end };
  };
  for (let i = 0; i < LENGTH; i++) {
    const hour = rows[start + i], at = (i + 1) * HOUR;
    const high = adverse(p, hour, at);
    if (high.past) return result(high.left, "line");
    const low = worthAt(p, hour.low, at);
    if (low.profit >= p.max_win) return result(low.left, "cap");
  }
  return result(worthAt(p, exit, LENGTH * HOUR).left, "close");
}

export function summarize(rows: Hour[], from: number, leverage = LEVERAGE) {
  const all = Array.from({ length: 365 }, (_, i) => ({ start: date(from + i * 24 * HOUR), ...month(rows, i * 24, leverage) }));
  const worst = (key: "held" | "both") => {
    const w = all.reduce((a, b) => a[key] < b[key] ? a : b);
    return { loss: cents(-w[key]), start: w.start, over5: all.filter(r => r[key] < -50).length, over10: all.filter(r => r[key] < -100).length };
  };
  const good = all.filter(r => r.held > 0), gone = all.filter(r => r.end === "line");
  const mean = (a: typeof all, key: "held" | "both" | "short") => a.length ? cents(a.reduce((sum, r) => sum + r[key], 0) / a.length) : null;
  return {
    held: worst("held"), both: worst("both"),
    liquidated: gone.length, capped: all.filter(r => r.end === "cap").length,
    afterLine: gone.length ? { meanShort: mean(gone, "short"), meanBoth: mean(gone, "both"), losses: gone.filter(r => r.both < 0).length, worstBoth: cents(Math.min(...gone.map(r => r.both))) } : null,
    good: good.length, meanGain: mean(good, "held"), meanShort: mean(good, "short"), meanBoth: mean(good, "both"),
  };
}

export function replayCover() {
  const file = new URL("../fixtures/cover.json.gz", import.meta.url);
  const { from, to, markets } = JSON.parse(gunzipSync(readFileSync(file)).toString()) as { from: number; to: number; markets: Record<string, string[][]> };
  if (from % 86400 || to - from !== 394 * 86400) throw new Error("The sample needs 365 complete thirty-day windows starting at midnight UTC.");
  const data: Record<string, ReturnType<typeof summarize> & { levels: Record<string, { loss: number; ended: number }> }> = {};
  for (const ticker of ["SPY", "QQQ", "GLD", "NVDA", "AAPL", "TSLA"]) {
    const rows = markets[ticker];
    if (rows?.length !== 394 * 24 + 1) throw new Error(`The sample for ${ticker} is incomplete.`);
    const hours = rows.map(([o, h, l, c], i) => {
      const open = price(o), high = price(h), low = price(l), close = price(c);
      if (low <= 0n || low > open || low > close || high < open || high < close) throw new Error(`Bad ${ticker} candle at hour ${i}.`);
      return { open, high, low };
    });
    const levels = LEVELS.filter((l) => l <= (ETFS.includes(ticker) ? 20 : 10)).map((l) => {
      const at = summarize(hours, from, l);
      return [l, { loss: at.both.loss, ended: at.liquidated }] as const;
    });
    data[ticker] = { ...summarize(hours, from), levels: Object.fromEntries(levels) };
  }
  return { from: date(from), to: date(to), days: 365, leverage: LEVERAGE, shares: 1000, data };
}
