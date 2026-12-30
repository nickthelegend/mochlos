import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { ShareStatus } from "@mochlos/sdk";
import type { Prices } from "./feed.js";
import { agree } from "./rule.js";
import { active, TICKERS, type Scale, type Shown, type Ticker } from "./sources.js";

// Active Token-2022 multipliers in the recorded snapshot just before the first stock-feed slot.
// Fixed for the life of these markets. Restarting must never reset the denominator.
export const OPEN: Record<Ticker, bigint> = {
  SPY: 100976546344806n, QQQ: 100468000958320n, NVDA: 100282009454467n,
  AAPL: 100380230305880n, TSLA: 100000000000000n, GLD: 100000000000000n,
};
export const PAUSED = "Paused: share count changed";
const CONFIRM = 3, EXTREME_CONFIRM = 30;
// How long a count may be reused when Solana doesn't answer and no change is announced. A split missed in that time
// still shows as a jump of the price, and that pauses the market by itself.
const KEEP = 600;
const distance = (x: bigint, y: bigint) => x > y ? x - y : y - x;
const jump = (last: bigint, p: bigint) => distance(last, p) * 5n > last;

interface State {
  last?: bigint; // last accepted continuous consensus
  multiplier?: bigint;
  scale?: Scale;
  read?: number;
  since?: number;
  reason?: string;
  changes?: [number, number][];
  candidate?: { price: bigint; multiplier: bigint; count: number; at: number; read: number };
}
type History = Partial<Record<Ticker, State>>;

/** One independent history per signing service. No secrets in this file. */
export class SplitGuard {
  private readonly history: History;
  constructor(private readonly file?: string, initial: Prices = {}) {
    this.history = file && existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8"), (_, v) => typeof v === "string" && /^\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v)
      : Object.fromEntries(TICKERS.map(t => [t, { last: initial[t] }]));
  }

  /** Convert the fresh per-share quotes in place, before any reporter gets to sign. */
  apply(at: number, venues: Shown[]): ShareStatus {
    const status: ShareStatus = {};
    const mint = venues.find(s => s.scales);
    for (const t of TICKERS) {
      const state = this.history[t] ??= {};
      // An answer older than the one before it (another Solana node, a few seconds behind) counts as no answer.
      const fresh = mint && mint.at >= (state.read ?? 0) ? mint.scales?.[t] : undefined;
      const quotes = venues.filter(s => s.prices[t] !== undefined);
      if (!quotes.length && !fresh && !state.last && !state.since) continue;
      const old = state.scale;
      const boundary = old && old.next !== old.current && old.effective;
      const stale = fresh && mint && (active(fresh, mint.at) !== active(fresh, at)
        || (boundary && at >= boundary && mint.at < boundary));
      if (fresh && !stale) {
        state.scale = fresh;
        state.read = mint!.at;
      }
      const scale = state.scale;
      const mult = scale && active(scale, at);
      const info: ShareStatus[string] = {
        factor: Number(mult ?? OPEN[t]) / Number(OPEN[t]),
        changes: state.changes?.slice(),
        effective: scale && scale.current !== scale.next ? scale.effective : undefined,
      };
      status[t] = info;
      const pause = (why: string, reset = true) => {
        state.since ??= at;
        state.reason = why;
        if (reset) state.candidate = undefined;
        Object.assign(info, { pausedSince: state.since, reason: why });
        for (const s of quotes) {
          delete s.prices[t];
          s.left[t] = PAUSED;
        }
      };
      // The HTTP fallback is polled every 30 seconds. Never carry a reading across a known change.
      const nearChange = boundary && (boundary > (state.read ?? 0) || at <= boundary + 60) && at >= boundary - 60;
      if (!scale || !mult || stale || (!fresh && (at - state.read! > KEEP || nearChange))) {
        pause("The share count cannot be confirmed.");
        continue;
      }
      const values = quotes.map(s => s.prices[t]! * mult / OPEN[t]);
      const consensus = agree(values);
      const last = state.last, prior = state.multiplier ?? OPEN[t];
      const changed = prior !== mult;
      if (changed && quotes.some(s => active(scale, s.at) !== mult)) {
        pause("An exchange is still quoting before the share change.");
        continue;
      }
      // What two exchanges agree on decides: one alone that is far off is outvoted by the contract, as always.
      const moved = last && (consensus ? jump(last, consensus.price) : values.some(p => jump(last, p)));
      // A split must remove most of its own discontinuity. A dividend changes the count by a percent or so: no more than
      // the price moves by itself, so there is nothing to compare it with, and comparing would hold the market for days.
      const split = distance(prior, mult) * 10n > prior;
      const mismatch = last && split && values.some(p => distance(last, p) * 2n * prior > last * distance(prior, mult));
      // Even a severe crash can be real. Require sustained agreement from all
      // three books, including the raw pool, before accepting a move of 40% or more.
      const extreme = last && consensus && distance(last, consensus.price) * 5n >= last * 2n;
      if (mismatch || (changed && moved) || (changed && !consensus)) {
        pause("The price has not followed the new share count.");
        continue;
      }
      if (moved || state.since !== undefined) {
        const reason = state.reason ?? "The price jumped without a matching share change.";
        if (!consensus || !fresh || (moved && (!consensus.all || (boundary && boundary > at)))) {
          pause(reason, !!fresh || !consensus);
          continue;
        }
        const prev = state.candidate;
        const consistent = prev && prev.multiplier === mult && !jump(prev.price, consensus.price);
        if (consistent && (at - prev.at < 10 || mint!.at <= prev.read)) {
          pause(reason, false);
          continue;
        }
        const count = consistent ? prev.count + 1 : 1;
        state.candidate = { count, at, read: mint!.at, multiplier: mult, price: consensus.price };
        if (count < (extreme ? EXTREME_CONFIRM : CONFIRM)) {
          pause(reason, false);
          continue;
        }
      }
      if (consensus) {
        if (changed) {
          const changes = state.changes ??= [];
          changes.push([scale.effective || at, info.factor]);
          info.changes = changes.slice();
        }
        state.last = consensus.price;
        state.multiplier = mult;
        state.since = state.reason = state.candidate = undefined;
      }
      quotes.forEach((s, i) => { s.prices[t] = values[i]; });
    }
    if (this.file) {
      writeFileSync(this.file + ".next", JSON.stringify(this.history, (_, v) => typeof v === "bigint" ? v + "n" : v));
      renameSync(this.file + ".next", this.file);
    }
    return status;
  }
}
