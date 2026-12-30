import { quoteTrade, unitsOf, worthAt } from "@mochlos/sdk";
import fixture from "../fixtures/splits.json" with { type: "json" };
import { ONE, type Shown, type Ticker } from "./sources.js";
import { OPEN, SplitGuard } from "./splits.js";

const dollars = (v: number) => BigInt(Math.round(v * 100)) * (ONE / 100n);
const usd = (v: bigint) => (Number(v) / 1e14).toFixed(2);

/** A daily close is one observation, replicated across venues for this scenario.
 * The historical shares predate xStocks. Use the actual event ratio in place of a mint update.
 */
export function replaySplits() {
  return fixture.samples.map(({ ticker, splits, days }) => {
    const t = ticker as Ticker;
    const event = splits[0];
    // Yahoo's quote series is split-adjusted. Undo later events too (TSLA in 2022).
    const close = (i: number) => {
      const d = days[i];
      const later = fixture.samples.filter(x => x.ticker === ticker).flatMap(x => x.splits).filter(e => e.date > d.at);
      return dollars(later.reduce((p, e) => p * e.numerator / e.denominator, d.close));
    };
    const entry = close(0);
    const q = quoteTrade({ price: entry, stake: 100n * 10_000_000n, leverage: 1000, long: true, spreadBps: 0 });
    const closeTime = (open: number) => open + 6.5 * 3600;
    const held = { long: true, stake: q.stake, size: q.size, entry, units: unitsOf(q.size, entry, true), max_win: q.maxWin, opened: BigInt(closeTime(days[0].at)) };
    const guard = new SplitGuard();
    let fixed = false, raw = false, pauses = 0, resumed = "", adjusted = "";
    const scale = { current: OPEN[t], next: event ? OPEN[t] * BigInt(event.numerator) / BigInt(event.denominator) : OPEN[t], effective: event?.date ?? 0 };
    for (const [i, day] of days.entries()) {
      const at = closeTime(day.at);
      const venues: Shown[] = [0, 1, 2].map(() => ({ at, prices: { [t]: close(i) }, left: {} }));
      venues[2].scales = { [t]: scale };
      guard.apply(at, venues);
      // Assume each close persists for the two ticks required by liquidate.
      const past = (p: bigint) => worthAt(held, p, at).past && worthAt(held, p, at + 10).past;
      raw ||= past(close(i));
      const p = venues[0].prices[t];
      if (p === undefined) {
        pauses++;
        continue;
      }
      if (pauses && !resumed) resumed = day.day;
      if (i === 1) adjusted = usd(p);
      fixed ||= past(p);
    }
    return { ticker, date: days[1].day, event: event?.splitRatio ?? "crash", before: usd(entry), after: usd(close(1)),
      continuous: adjusted || "paused", without: raw ? "liquidated" : "open", guarded: fixed ? "liquidated" : "open", pauses, resumed };
  });
}
