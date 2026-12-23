import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { base58, decimal, middle, POOLS, poolPrice, sharesPerToken } from "../../src/sources.js";

// real accounts, read from Solana on Dec 23 2026
const real = JSON.parse(readFileSync(new URL("./fixtures/solana.json", import.meta.url), "utf8")) as { now: number; pool: string; spy: string; qqq: string };
const bytes = (s: string) => Buffer.from(s, "base64");

describe("prices as text", () => {
  it("become 14 decimals exactly", () => {
    expect(decimal("732.05")).toBe(73_205_000_000_000_000n);
    expect(decimal("0.99884000")).toBe(99_884_000_000_000n);
    expect(decimal("342")).toBe(34_200_000_000_000_000n);
    for (const bad of ["", "-1", "1e3", "abc", "1.2.3"]) expect(() => decimal(bad)).toThrow("not a price");
  });
  it("meet halfway between bid and ask", () => {
    expect(middle("731.95", "732.05")).toBe(73_200_000_000_000_000n);
  });
  it("don't come from an empty, crossed or wide book", () => {
    expect(() => middle(undefined, "732")).toThrow("nobody offers");
    expect(() => middle("733", "732")).toThrow("make no sense");
    expect(() => middle("0", "732")).toThrow("make no sense");
    // KuCoin's SPYx book on Dec 23 2026
    expect(() => middle("590.38", "760")).toThrow("more than 2% apart");
    expect(middle("100", "102")).toBe(10_100_000_000_000_000n);
    expect(() => middle("100", "102.01")).toThrow("more than 2% apart");
  });
});

describe("Solana accounts", () => {
  it("give the pool's price for one raw token", () => {
    const usdc = Number(poolPrice(bytes(real.pool), POOLS.SPY.mint)) / 1e14;
    expect(usdc).toBeGreaterThan(738);
    expect(usdc).toBeLessThan(741);
  });
  it("give the shares one raw token stands for, and the new number from its day on", () => {
    expect(sharesPerToken(bytes(real.spy), real.now)).toBe(100_976_546_344_806n);
    const from = 1_797_836_400; // QQQx, Dec 21 2026
    expect(sharesPerToken(bytes(real.qqq), from - 1)).toBe(100_345_607_589_684n);
    expect(sharesPerToken(bytes(real.qqq), from)).toBe(100_468_000_958_320n);
  });
  it("are refused when they are something else", () => {
    expect(() => poolPrice(bytes(real.pool), POOLS.QQQ.mint)).toThrow("isn't the pool");
    expect(() => poolPrice(bytes(real.spy), POOLS.SPY.mint)).toThrow("isn't the pool");
    const drained = bytes(real.pool);
    drained.fill(0, 237, 253);
    expect(() => poolPrice(drained, POOLS.SPY.mint)).toThrow("empty");
    expect(() => sharesPerToken(bytes(real.spy).subarray(0, 170), real.now)).toThrow("how many shares");
  });
  it("have addresses of 32 bytes", () => {
    expect(base58("11111111111111111111111111111111")).toBe("0".repeat(64));
    for (const p of Object.values(POOLS)) expect(base58(p.mint)).toHaveLength(64);
  });
});
