import { describe, expect, it } from "vitest";
import { agree, close, jumps } from "../../src/rule.js";
import { inSlot, lookAround, missing, type Looked } from "../../src/reporter.js";
import type { Exchange, Shown } from "../../src/sources.js";

const USD = 10n ** 14n;
const SLOT = 1_800_000_000;
const show = (at: number, spy?: bigint): Shown => ({ at, prices: spy ? { SPY: spy * USD } : {}, left: {} });

describe("the rule is the contract's", () => {
  // the same cases as in contracts/stock-feed/src/test.rs
  it("takes the middle one of three and halfway between two", () => {
    expect(agree([732n, 734n, 733n])).toEqual({ price: 733n, all: true });
    expect(agree([734n, 732n])).toEqual({ price: 733n, all: false });
    expect(agree([732n, 5n, 734n])).toEqual({ price: 733n, all: false });
    expect(agree([1000n, 1009n, 1018n])).toEqual({ price: 1009n, all: false });
  });
  it("gives nothing when nobody agrees", () => {
    for (const p of [[], [732n], [674n, 690n], [700n, 720n, 740n]]) expect(agree(p)).toBeNull();
  });
  it("draws the lines at exactly 1% and 15%", () => {
    expect([close(100n, 101n), close(1000n, 1011n)]).toEqual([true, false]);
    expect([jumps(100n, 115n), jumps(100n, 85n), jumps(1000n, 1151n), jumps(1000n, 849n)]).toEqual([false, false, true, true]);
  });
});

describe("a round", () => {
  it("goes on when one exchange is down, and says which", async () => {
    const looked = await lookAround(async (e: Exchange) => {
      if (e === "GATE") throw new Error("api.gateio.ws said HTTP 502");
      return show(SLOT + 5, 732n);
    });
    expect(looked.GATE).toBe("api.gateio.ws said HTTP 502");
    expect(inSlot(SLOT, looked).map(([e]) => e)).toEqual(["KRAKEN", "RAYDIUM"]);
    expect(missing("SPY", SLOT, looked, undefined)).toBeNull();
  });
  it("has no price when two are down, and says so", () => {
    const looked: Looked = { KRAKEN: show(SLOT + 5, 732n), GATE: "down", RAYDIUM: "down" };
    expect(missing("SPY", SLOT, looked, 732n * USD)).toBe("only KRAKEN 732.00 had a price");
    expect(missing("QQQ", SLOT, looked, undefined)).toBe("nobody had a price");
  });
  it("leaves out what was shown before the slot began", () => {
    const looked: Looked = { KRAKEN: show(SLOT + 5, 732n), GATE: show(SLOT - 1, 732n), RAYDIUM: "down" };
    expect(missing("SPY", SLOT, looked, undefined)).toBe("only KRAKEN 732.00 had a price");
  });
  it("explains a disagreement and a jump", () => {
    expect(missing("SPY", SLOT, { KRAKEN: show(SLOT, 732n), GATE: show(SLOT, 750n), RAYDIUM: "down" }, undefined)).toBe("no two within 1%: KRAKEN 732.00, GATE 750.00");
    const two: Looked = { KRAKEN: show(SLOT, 100n), GATE: show(SLOT, 100n), RAYDIUM: "down" };
    expect(missing("SPY", SLOT, two, 732n * USD)).toBe("100.00 is more than 15% from the last price 732.00, and that needs all three");
    expect(missing("SPY", SLOT, { ...two, RAYDIUM: show(SLOT, 100n) }, 732n * USD)).toBeNull();
  });
});
