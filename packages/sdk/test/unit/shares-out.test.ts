import { describe, expect, it } from "vitest";
import { sharesOut } from "../../src/notes.js";

/** What the contract pays for these shares (contracts/notes, `withdraw`), and whether it lets them go. */
const pays = (v: { assets: bigint; shares: bigint; unearned?: bigint }, shares: bigint) => (shares * (v.assets - (v.unearned ?? 0n))) / v.shares;

describe("what can leave the vault while notes lock a part of it", () => {
  it("never asks for a unit more than is free, where the nearest number would", () => {
    const v = { assets: 34_700_000_003n, shares: 34_659_000_000n, free: 1_234_567_891n };
    const nearest = BigInt(Math.round((Number(v.free) / Number((v.assets * 10_000_000n) / v.shares)) * 1e7));
    expect(pays(v, nearest)).toBeGreaterThan(v.free);
    expect(pays(v, sharesOut(v, v.shares))).toBeLessThanOrEqual(v.free);
  });

  it("holds for a thousand vaults, and leaves less than a share's price behind", () => {
    let x = 20261223n;
    const next = (n: bigint) => (x = (x * 6364136223846793005n + 1442695040888963407n) % 2n ** 64n) % n;
    for (let i = 0; i < 1000; i++) {
      const assets = 1n + next(10n ** 12n);
      const v = { assets, shares: 1n + next(10n ** 12n), free: next(assets + 1n), unearned: next(assets / 10n + 1n) };
      const out = sharesOut(v, v.shares);
      expect(pays(v, out)).toBeLessThanOrEqual(v.free);
      if (out < v.shares) expect(pays(v, out + 1n)).toBeGreaterThanOrEqual(v.free);
    }
  });

  it("gives all of it when nothing is in the way, and nothing when all is locked", () => {
    const v = { assets: 5_000_0000000n, shares: 4_990_0000000n, free: 4_000_0000000n };
    expect(sharesOut(v, 20_0000000n)).toBe(20_0000000n);
    expect(sharesOut({ ...v, free: 0n }, 20_0000000n)).toBe(0n);
  });
});
