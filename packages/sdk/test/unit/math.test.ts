import { describe, expect, it } from "vitest";
import { amount, bandState, fmtLeverage, fromUnits, payoutAt, realisedVol, toUnits } from "../../src/index.js";

const XAU = 367_068_443_952_966_081n;
const note = { up: true, strike: XAU, cap_bps: 1000, notional: 100_0000000n, leverage: 30_000_000n, max_payout: 30_0000000n };

describe("payoutAt mirrors the notes contract", () => {
  it("pays leverage x move inside the cap", () => {
    expect(payoutAt(note, (XAU * 104n) / 100n)).toBe(11_9999997n);
  });
  it("pays exactly the cap on a big move", () => {
    expect(payoutAt(note, (XAU * 130n) / 100n)).toBe(30_0000000n);
  });
  it("pays nothing on a loss: the premium is the whole risk", () => {
    expect(payoutAt(note, (XAU * 50n) / 100n)).toBe(0n);
  });
  it("down notes pay on a drop", () => {
    expect(payoutAt({ ...note, up: false, leverage: 20_000_000n, cap_bps: 500, max_payout: 10_0000000n }, (XAU * 97n) / 100n)).toBe(6_0000000n);
  });
});

describe("amounts for people", () => {
  it("a payment that exists never prints as zero", () => {
    expect(amount(0.0344)).toBe("0.0344");
    expect(amount(0.0001)).toBe("0.0001");
    expect(amount(0.00004)).toBe("under 0.0001");
    expect(amount(0.004, 2, "$")).toBe("under $0.01");
    expect(amount(0.4, 0, "$")).toBe("under $1");
    expect(amount(1234.5, 2, "$")).toBe("$1,234.50");
  });
  it("and nothing prints as zero", () => {
    expect(amount(0)).toBe("0.0000");
    expect(amount(0, 2, "$")).toBe("$0.00");
  });
});

describe("bandState", () => {
  const c = { band_lo: 28_500_000n, band_hi: 31_500_000n, ripcord: 36_000_000n };
  const s = (leverage: bigint, extra = {}) =>
    ({ leverage, supply: 1n, fresh: true, ...extra }) as unknown as Parameters<typeof bandState>[0];
  it("classifies leverage against the band and ripcord", () => {
    expect(bandState(s(30_000_000n), c)).toBe("in-band");
    expect(bandState(s(27_000_000n), c)).toBe("relever");
    expect(bandState(s(32_000_000n), c)).toBe("delever");
    expect(bandState(s(36_500_000n), c)).toBe("ripcord");
    expect(bandState(s(-36_500_000n), { band_lo: 19_000_000n, band_hi: 21_000_000n, ripcord: 24_000_000n })).toBe("ripcord");
    expect(bandState(s(30_000_000n, { fresh: false }), c)).toBe("stale");
    expect(bandState(s(0n, { supply: 0n }), c)).toBe("empty");
  });
});

describe("realisedVol matches the contract's formula", () => {
  it("annualises squared log returns over elapsed time", () => {
    const pts = [];
    let p = 1_000_000_000_000n;
    for (let i = 0; i < 21; i++) {
      pts.push({ price: p, timestamp: BigInt(1_800_000_000 - i * 300) });
      p = i % 2 === 0 ? (p * 101n) / 100n : (p * 100n) / 101n;
    }
    expect(realisedVol(pts)).toBeCloseTo(3.226, 2);
    expect(realisedVol(pts.slice(0, 2))).toBeNull();
  });
});

describe("units", () => {
  it("round-trips 7-decimal amounts", () => {
    expect(toUnits("12.5")).toBe(125_000_000n);
    expect(toUnits(3)).toBe(30_000_000n);
    expect(fromUnits(125_000_000n)).toBe(12.5);
    expect(fmtLeverage(-20_040_081n)).toBe("-2.00x");
  });
});
