/**
 * Interest and Blend's auction, as the stress slider adds them. The rules are Blend's (src/blend.ts names the files);
 * the prices are a recorded day of Reflector's. The same math against a real liquidated loan: testnet/costs.testnet.test.ts.
 */
import { describe, expect, it } from "vitest";
import { accrue, auction, borrowApr, FULL_LOT, incentive, largestPercent, replay, supplyApr, utilization, type LoanCosts, type Reserve, type StressSetup } from "../../src/index.js";

const S7 = 10_000_000n;
const YEAR = 31_536_000n;
/** Our pool's settings: base 0.05%, 3% at the target, 20% more to 95%, 100% more past it. */
const reserve = (lent: number, mod = 1): Reserve => ({
  config: { c_factor: 8_000_000, l_factor: 10_000_000, util: 8_000_000, max_util: 9_500_000, r_base: 5_000, r_one: 300_000, r_two: 2_000_000, r_three: 10_000_000 },
  data: { b_rate: 10n ** 12n, b_supply: 1_000n * S7, d_rate: 10n ** 12n, d_supply: BigInt(Math.round(lent * 1_000)) * S7, ir_mod: BigInt(Math.round(mod * 1e7)) },
});
const setup: StressSetup = {
  long: true, target: 3n * S7, band_lo: 28_500_000n, band_hi: 31_500_000n, ripcord: 36_000_000n, bounty_bps: 10, crank_bps: 20,
  period: 600n, min_drift_bps: 50, fee_bps: 10, health_factor: 8_000_000n, liquidation: 5n * S7,
};
const costs: LoanCosts = { borrow: 600_000n, supply: 100_000n, healthFactor: 8_000_000n };
const tape = (prices: number[]) => prices.map((p, i) => ({ price: BigInt(Math.round(p * 1e12)), timestamp: BigInt(1_766_000_000 + i * 900) }));

describe("Blend's interest", () => {
  it("climbs in Blend's three steps", () => {
    expect(borrowApr(reserve(0.4))).toBe(155_000n); // half of the way to the target
    expect(borrowApr(reserve(0.8))).toBe(305_000n);
    expect(borrowApr(reserve(0.95))).toBe(2_305_000n);
    expect(borrowApr(reserve(1))).toBe(12_305_000n);
    expect(borrowApr(reserve(0.8, 2))).toBe(610_000n);
  });
  it("pays lenders what borrowers pay, on the part lent out, less the backstop's share", () => {
    const r = reserve(0.8);
    expect(utilization(r)).toBe(8_000_000n);
    expect(supplyApr(r, 2_000_000)).toBe((305_000n * 8n * 8n) / 100n);
  });
  it("is linear in time", () => {
    expect(accrue(1_000n * S7, 1_000_000n, YEAR)).toBe(1_100n * S7);
    expect(accrue(1_000n * S7, 1_000_000n, YEAR / 2n)).toBe(1_050n * S7);
  });
});

describe("Blend's liquidation auction", () => {
  it("offers half of what the factors leave on top of the debt", () => {
    expect(incentive(8_000_000n)).toBe(11_000_000n);
    expect(incentive(8_075_000n)).toBe(10_962_500n);
  });
  it("takes from a loan what it took from a real one", () => {
    // Testnet, Dec 22 2026: 100 USDC held, 730.08 XLM owed, at Reflector's 15:35 prices. Auction opened in cb1e241d…
    // for 57%, bought 186 ledgers later in 4478a983…; what changed hands is in that transaction's events.
    const coll = 999_874_534n, debt = 808_721_625n, factor = 8_075_000n;
    expect(largestPercent(coll, debt, factor)).toBe(57);
    const a = auction(coll, debt, factor, 57, 186n);
    expect(Math.abs(Number(coll - a.collateral - 469_965_974n))).toBeLessThan(100); // 46.9966 dollars of collateral
    expect(Math.abs(Number(debt - a.debt - 460_971_326n))).toBeLessThan(100); // for 46.0971 of debt
    expect(Math.abs(Number(a.penalty - 8_994_648n))).toBeLessThan(100); // 0.8995 lost
  });
  it("sells the largest share that leaves health at 1.15 or under", () => {
    for (const k of [8_000_000n, 8_075_000n])
      for (const health of [9_990_000n, 9_900_000n, 9_500_000n]) {
        const debt = 2_000n * S7;
        const coll = (debt * health) / k;
        const p = largestPercent(coll, debt, k);
        const after = (x: number) => {
          const a = auction(coll, debt, k, x);
          return Number(a.collateral * k) / Number(a.debt * S7);
        };
        expect(p).toBeGreaterThan(0);
        if (p === 100) continue;
        expect(after(p)).toBeLessThanOrEqual(1.15);
        expect(after(p + 1)).toBeGreaterThan(1.15);
      }
  });
  it("takes half a percent more of the lot with every ledger, then less of the debt", () => {
    const at = (ledgers: bigint) => auction(2_500n * S7, 2_001n * S7, 8_000_000n, 50, ledgers);
    const lot = 2_500n * S7 - at(FULL_LOT).collateral;
    expect(2_500n * S7 - at(100n).collateral).toBe(lot / 2n);
    expect(at(100n).penalty).toBeLessThan(0n); // nobody buys this early: they would pay more than they get
    expect(at(300n).debt).toBeGreaterThan(at(FULL_LOT).debt);
    expect(at(400n).debt).toBe(2_001n * S7);
  });
  it("never takes more than there is", () => {
    const a = auction(2_000n * S7, 2_100n * S7, 8_000_000n);
    expect(a.percent).toBe(100);
    expect(a.collateral).toBe(0n);
  });
});

describe("the replay with costs", () => {
  const calm = tape([1, 1.001, 0.999, 1.002, 1]);
  const crash = tape([1, 0.97, 0.9, 0.82, 0.8, 0.84]);
  it("without them is the contract's replay, unchanged", () => {
    expect(replay(setup, crash, 100).costs).toBeUndefined();
    expect(replay(setup, crash, 100).loan_liquidated).toBe(3);
  });
  it("a loan that holds pays only interest, and the bill adds up", () => {
    const bare = replay(setup, calm, 100);
    const r = replay(setup, calm, 100, costs);
    const day = (2_000n * S7 * costs.borrow - 3_000n * S7 * costs.supply) * 3_600n / S7 / YEAR;
    expect(r.costs!.loan.penalty).toBe(0n);
    expect(Number(r.costs!.loan.interest - day)).toBeLessThan(Number(day) / 50);
    expect(Math.abs(Number(bare.loan.at(-1)! - r.loan.at(-1)! - r.costs!.loan.interest))).toBeLessThan(200);
    expect(r.fund.at(-1)!).toBeLessThan(bare.fund.at(-1)!);
  });
  it("a loan that breaks loses the auction's cut and goes on, smaller", () => {
    const bare = replay(setup, crash, 100);
    const r = replay(setup, crash, 100, costs);
    const i = r.loan_liquidated!;
    expect(i).toBe(bare.loan_liquidated);
    // 10% on the share sold: about 110 dollars of the 460 that were left
    expect(Number(r.costs!.loan.penalty) / 1e7).toBeGreaterThan(80);
    expect(Math.abs(Number(bare.loan[i] - r.loan[i] - r.costs!.loan.penalty)) / 1e7).toBeLessThan(0.5);
    expect(r.loan[i + 1]).not.toBe(r.loan[i]); // the contract's stops here, this one still moves with the price
    expect(bare.loan[i + 1]).toBe(bare.loan[i]);
    // the fund was levelled on the way down, so Blend never sold any of it
    expect(r.costs!.fund.penalty).toBe(0n);
  });
});
