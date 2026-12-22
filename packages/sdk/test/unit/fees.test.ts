import { xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { FEE_LIMIT, FeeError, growthPerLedger, networkCost, refundableTooLow, xlm } from "../../src/index.js";

const bytes = (v: number[]) => {
  const b = Buffer.alloc(v.length * 4);
  v.forEach((n, i) => b.writeInt32BE(n, i * 4));
  return b;
};
/** A real TransactionResult: one failed invoke_host_function operation with this result code. */
const body = (code: number) => bytes([0, 1000, -1, 1, 0, 24, code, 0]);
const failed = (code: number) => xdr.TransactionResult.fromXdr(body(code).toString("base64"), "base64");
/** The same failure inside a fee bump: txFEE_BUMP_INNER_FAILED, the inner hash, the inner result. */
const failedInBump = (code: number) => xdr.TransactionResult.fromXdr(Buffer.concat([bytes([0, 1000, -13]), Buffer.alloc(32, 7), body(code), bytes([0])]).toString("base64"), "base64");

describe("network fee", () => {
  it("shows the simulated fee and signs for 5% more", () => {
    const c = networkCost(148_000_000n);
    expect(c.fee).toBe(148_000_100n);
    expect(c.max).toBe(148_000_100n + 7_400_000n);
  });
  it("leaves at least 0.1 XLM, and more on the second try", () => {
    expect(networkCost(50_000n).max).toBe(50_100n + 1_000_000n); // never under 0.1 XLM
    expect(networkCost(100_000_000n, 3n).max).toBe(100_000_100n + 15_000_000n);
  });
  it("leaves room on the second try for what a call gets dearer per ledger", () => {
    // redeeming −2x XLM (v1) on Dec 22 2026: testnet refused 0.0395 XLM (65758340), and then 0.2521 (487a537b)
    const before = { fee: 376_000n, ledger: 6_386_652 }, now = { fee: 2_401_000n, ledger: 6_386_654 };
    const growth = growthPerLedger(before, now);
    expect(growth).toBe(1_012_500n);
    expect(networkCost(now.fee, 3n, growth * 12n).max).toBeGreaterThan(5n * 2_521_277n);
    expect(growthPerLedger(undefined, now)).toBe(0n);
    expect(growthPerLedger(now, before)).toBe(0n);
    expect(growthPerLedger(before, { ...now, ledger: before.ledger })).toBe(2_025_000n);
  });
  it("has no cap: a call dearer than an ordinary transaction can offer keeps its margin", () => {
    const c = networkCost(40_000_000_000n);
    expect(c.max).toBe(40_000_000_100n + 2_000_000_000n);
    expect(c.max).toBeGreaterThan(FEE_LIMIT);
    expect(new FeeError(c.fee).message).toBe("Too dear today: 4,000 XLM in fees.");
    expect(xlm(148_000_000n)).toBe("14.80");
  });
  it("never says a fee is nothing", () => {
    expect(xlm(48_780n)).toBe("under 0.01");
    expect(xlm(99_999n)).toBe("under 0.01");
    expect(xlm(100_000n)).toBe("0.01");
    expect(xlm(1n)).toBe("under 0.01");
    expect(new FeeError(1n).message).toBe("Too dear today: under 0.01 XLM in fees.");
  });
  it("retries on INSUFFICIENT_REFUNDABLE_FEE and on no other failure", () => {
    for (const make of [failed, failedInBump]) {
      expect(refundableTooLow(make(-5))).toBe(true);
      for (const code of [-1, -2, -3, -4]) expect(refundableTooLow(make(code))).toBe(false);
    }
    expect(refundableTooLow(undefined)).toBe(false);
  });
});
