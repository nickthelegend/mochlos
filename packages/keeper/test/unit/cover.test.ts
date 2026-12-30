import { expect, it } from "vitest";
import saved from "../../../../apps/web/src/lib/cover-year.json" with { type: "json" };
import { month, replayCover } from "../../src/cover.js";
import { price } from "../../src/hourly.js";

const flat = () => Array.from({ length: 721 }, () => ({ open: price("100"), high: price("100"), low: price("100") }));

it("charges both fees and all 720 hours on a flat month", () => {
  expect(month(flat(), 0)).toEqual({ held: 0, short: -37, both: -37, end: "close" });
});

it("returns the remainder at liquidation and leaves the shares exposed", () => {
  const rows = flat();
  rows[0].high = price("119.5");
  rows[720].open = price("90");
  expect(month(rows, 0, 5)).toEqual({ held: -100, short: -196.05, both: -296.05, end: "line" });
});

it("ends at the win cap even when the shares recover", () => {
  const rows = flat();
  rows[0].low = price("45");
  expect(month(rows, 0, 5)).toMatchObject({ held: 0, short: 498.95, end: "cap" });
});

it("reproduces the page from every saved hour: at 2x every month cost its fee, at 5x a month of AAPL was worse than none", () => {
  expect(JSON.parse(JSON.stringify(replayCover()))).toEqual(saved);
  expect(saved.leverage).toBe(2);
  for (const r of Object.values(saved.data)) expect([r.both.loss, r.liquidated]).toEqual([37, 0]);
  expect(saved.data.AAPL.levels["5"].loss).toBeGreaterThan(saved.data.AAPL.held.loss);
}, 120_000);
