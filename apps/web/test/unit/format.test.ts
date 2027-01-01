import { describe, expect, it } from "vitest";
import { n7, px, times, usd } from "../../src/lib/format";

/** The contracts keep money and multipliers as whole numbers. What reaches a page must have gone through one of these. */
describe("numbers from the contracts", () => {
  it("reads a note's multiplier, which has 7 decimals", () => {
    expect(times(50_000_000n)).toBe("5x"); // max_leverage of the live notes contract
    expect(times(10_000_000n)).toBe("1x");
    expect(times(12_500_000n)).toBe("1.25x");
  });
  it("reads USDC with 7 decimals", () => {
    expect(usd(n7(3_000_000_000_000n), 0)).toBe("$300,000");
    expect(usd(n7(46_300_000n))).toBe("$4.63");
  });
  it("reads a price with 14 decimals", () => {
    expect(px(72_392_000_000_000_000n)).toBeCloseTo(723.92, 6);
  });
});
