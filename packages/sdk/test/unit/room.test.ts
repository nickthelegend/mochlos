import { describe, expect, it } from "vitest";
import { funds, lendable, roomFor, supplyFor, TESTNET, toUnits, type Reserve, type Stock } from "../../src/index.js";

const [XLM3L, BTC3L] = funds(TESTNET);
const XLM2S = funds(TESTNET).find((f) => f.key === "XLM2S")!;
/** The desk and the pool on Dec 22 2026, 16:33 UTC, when a $25 buy of 3x XLM was refused. */
const DRAINED: Stock = { asset: toUnits(332.6979), usdc: toUnits(9478.4202), perDollar: toUnits(9.06), lendable: toUnits(5500) };
const dollars = (x: bigint) => Math.floor(Number(x) / 1e7);

describe("the largest trade a fund can take", () => {
  it("is what the desk can hand over, less a percent", () => {
    const room = roomFor(XLM3L, DRAINED);
    expect(dollars(room.buy)).toBe(12); // $25 did not fit
    expect(room.limit).toBe("desk");
    expect(dollars(room.sell)).toBe(3127); // redeeming brings XLM and takes USDC
  });
  it("is what Blend can lend, when that is less", () => {
    const room = roomFor(BTC3L, { asset: toUnits(4.99), usdc: toUnits(5558), perDollar: toUnits(0.000022), lendable: toUnits(5505) });
    expect(dollars(room.buy)).toBe(2724); // two of the three dollars are borrowed
    expect(room.limit).toBe("pool");
  });
  it("turns round for an inverse fund: a buy takes USDC off the desk and borrows the asset", () => {
    const room = roomFor(XLM2S, { asset: toUnits(332.6979), usdc: toUnits(5558), perDollar: toUnits(9), lendable: toUnits(90_000) });
    expect(dollars(room.buy)).toBe(2751);
    expect(dollars(room.sell)).toBe(18);
  });
  it("says what has to be supplied before the pool can lend an amount", () => {
    // Blend's pool for the coin funds on Dec 24 2026, 16:52 UTC, when a 3x fund took $103 at the most
    const rate = 1_000_000_000_000n;
    const pool = (more = 0n) => ({ config: { max_util: 9_500_000 }, data: { b_rate: rate, d_rate: rate, b_supply: toUnits(9390.3551995) + more, d_supply: toUnits(8711.4833305) } }) as unknown as Reserve;
    const missing = supplyFor(pool(), toUnits(5022));
    expect(dollars(missing)).toBe(5065);
    expect(lendable(pool(missing))).toBeGreaterThanOrEqual(toUnits(5022));
    expect(lendable(pool(missing - 20n))).toBeLessThan(toUnits(5022));
    expect(supplyFor(pool(missing), toUnits(5022))).toBe(0n);
  });
  it("is zero, not less, with nothing left", () => {
    expect(roomFor(XLM3L, { asset: 0n, usdc: 0n, perDollar: toUnits(9), lendable: 0n })).toMatchObject({ buy: 0n, sell: 0n });
    expect(roomFor(XLM3L, { ...DRAINED, perDollar: 0n }).buy).toBe(0n);
  });
});
