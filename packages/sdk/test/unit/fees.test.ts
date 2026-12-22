import { xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { FLAT_MARGIN, MAX_FEE, networkCost, refundableTooLow, xlm } from "../../src/index.js";

/** A real TransactionResult: one failed invoke_host_function operation with this result code. */
function failed(code: number) {
  const b = Buffer.alloc(32);
  let o = b.writeBigInt64BE(1000n, 0);
  for (const v of [-1, 1, 0, 24, code, 0]) o = b.writeInt32BE(v, o);
  return xdr.TransactionResult.fromXdr(b.toString("base64"), "base64");
}

describe("network fee", () => {
  it("shows the simulated fee and signs for 25% plus a flat 2 XLM more", () => {
    const c = networkCost(148_000_000n);
    expect(c.fee).toBe(148_000_100n);
    expect(c.max).toBe(148_000_100n + 37_000_000n + FLAT_MARGIN);
    expect(c.tooHigh).toBe(false);
  });
  it("leaves room on a tiny fee too, and more on the second try", () => {
    expect(networkCost(50_000n).max).toBe(50_100n + 12_500n + FLAT_MARGIN);
    expect(networkCost(50_000n, 3n).max).toBe(50_100n + 3n * (12_500n + FLAT_MARGIN));
  });
  it("never signs for more than a transaction can carry, and says when a call is dearer", () => {
    expect(networkCost(4_000_000_000n)).toMatchObject({ max: MAX_FEE, tooHigh: false });
    expect(networkCost(MAX_FEE)).toMatchObject({ max: MAX_FEE, tooHigh: true });
    expect(xlm(MAX_FEE)).toBe("429.50");
  });
  it("retries on INSUFFICIENT_REFUNDABLE_FEE and on no other failure", () => {
    expect(refundableTooLow(failed(-5))).toBe(true);
    for (const code of [-1, -2, -3, -4]) expect(refundableTooLow(failed(code))).toBe(false);
    expect(refundableTooLow(undefined)).toBe(false);
  });
});
