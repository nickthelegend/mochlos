import { xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { FEE_LIMIT, FeeError, networkCost, refundableTooLow, xlm } from "../../src/index.js";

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
  it("adds nothing flat to a tiny fee, and leaves more room on the second try", () => {
    expect(networkCost(50_000n).max).toBe(50_100n + 2_500n);
    expect(networkCost(50_000n, 3n).max).toBe(50_100n + 7_500n);
  });
  it("has no cap: a call dearer than an ordinary transaction can offer keeps its margin", () => {
    const c = networkCost(40_000_000_000n);
    expect(c.max).toBe(40_000_000_100n + 2_000_000_000n);
    expect(c.max).toBeGreaterThan(FEE_LIMIT);
    expect(new FeeError(c.fee).message).toBe("Too dear today: 4,000 XLM in fees.");
    expect(xlm(148_000_000n)).toBe("14.80");
    expect(xlm(48_780n)).toBe("0.0049");
  });
  it("retries on INSUFFICIENT_REFUNDABLE_FEE and on no other failure", () => {
    for (const make of [failed, failedInBump]) {
      expect(refundableTooLow(make(-5))).toBe(true);
      for (const code of [-1, -2, -3, -4]) expect(refundableTooLow(make(code))).toBe(false);
    }
    expect(refundableTooLow(undefined)).toBe(false);
  });
});
