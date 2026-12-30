import { expect, it } from "vitest";
import { matchBars } from "../../src/price-history.js";
import { goldEstimate } from "../../src/outside.js";
import { ONE } from "../../src/sources.js";

const at = Date.parse("2026-12-28T15:00:00Z") / 1000;
it("matches the exact minute, counts closed and missing separately from absent rounds, and retains the worst transaction", () => {
  const rounds = [0, 300, 600, 86400 * 5].map((dt, i) => ({
    slot: at + dt, ledger: i, tx: String(i), prices: { SPY: [String(BigInt(99 + i * 4) * ONE), null] as [string, number | null] },
  }));
  const bars = new Map([0, 300, 660, 86400 * 5].map(dt => [at + dt, 100]));
  expect(matchBars(rounds, "SPY", bars)).toMatchObject({ compared: 2, missing: 2, median: 2, worst: { tx: "1", gap: 3 } });
  expect(rounds.map(r => r.prices.SPY[1])).toEqual([100, 100, null, null]);
  expect(matchBars(rounds, "GLD", bars)).toEqual({ compared: 0, missing: 0, median: null, p99: null, worst: null });
});
it("ages gold from the change and never treats repeated timestamps as a new market price", () => {
  const points = [0, 300, 600].map(dt => ({ price: 3500n * ONE, timestamp: BigInt(at - dt) }));
  expect(goldEstimate(points)).toBeUndefined();
  expect(goldEstimate([])).toBeUndefined();
  points[2].price -= ONE;
  expect(goldEstimate(points)).toEqual({ usd: 3500 * 0.09158379, at: at - 300 });
});
