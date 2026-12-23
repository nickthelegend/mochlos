import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { base58, decimal, dollars, EXCHANGES, look, middle, POOLS, poolPrice, sharesPerToken, TICKERS, type Ask, type Shown } from "../../src/sources.js";

/**
 * What Kraken, Gate, Coinbase and Solana really answered on Dec 23 2026 at 18:35:40 UTC, word for word. The tests below
 * replay it, and change one thing where they say so.
 */
const { now, answers } = JSON.parse(readFileSync(new URL("./fixtures/answers.json", import.meta.url), "utf8")) as { now: number; answers: Record<string, { data: unknown; date: number }> };
const replay = (change: (url: string, data: any) => void = () => {}): Ask => (async (url: string) => {
  if (!answers[url]) throw new Error(`nothing was recorded for ${url}`);
  const a = structuredClone(answers[url]);
  change(url, a.data);
  return a;
}) as Ask;
const down = (host: string) => (url: string) => {
  if (url.includes(host)) throw new Error(`${host} said HTTP 503`);
};
const usd = (p: bigint | undefined) => Number(p) / 1e14;

const accounts = (answers["https://api.mainnet-beta.solana.com"]!.data as { result: { value: { data: string[] }[] } }).result.value.map((a) => Buffer.from(a.data[0]!, "base64"));
const pool = (t: (typeof TICKERS)[number]) => accounts[2 * TICKERS.indexOf(t)]!;
const token = (t: (typeof TICKERS)[number]) => accounts[2 * TICKERS.indexOf(t) + 1]!;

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
    // KuCoin's SPYx book on Dec 23 2026, 18:22 UTC
    expect(() => middle("590.38", "760")).toThrow("more than 2% apart");
    expect(middle("100", "102")).toBe(10_100_000_000_000_000n);
    expect(() => middle("100", "102.01")).toThrow("more than 2% apart");
  });
});

describe("the three exchanges at one moment", () => {
  it("are within 0.12% of each other on all six, after both corrections", async () => {
    const shown = await Promise.all(EXCHANGES.map((e) => look(e, replay(), now)));
    for (const s of shown) expect([Object.keys(s.prices).length, s.left]).toEqual([6, {}]);
    for (const t of TICKERS) {
      const p = shown.map((s) => usd(s.prices[t]));
      expect(Math.max(...p) / Math.min(...p) - 1).toBeLessThan(0.0012);
    }
    expect(shown.map((s) => usd(s.prices.SPY).toFixed(2))).toEqual(["732.42", "732.44", "732.18"]);
  });

  it("Gate's USDT become dollars: 733.33 USDT are 732.44", async () => {
    expect(usd(await dollars("USDT", replay()))).toBeCloseTo(0.998785, 9);
    expect(usd((await look("GATE", replay(), now)).prices.SPY)).toBeCloseTo(733.33 * 0.998785, 6);
  });

  it("Raydium's raw SPYx stands for 1.0098 shares and its USDC become dollars: 739.49 are 732.18", async () => {
    const raw = usd(poolPrice(pool("SPY"), POOLS.SPY.mint));
    const usdc = 0.998785 / 0.99895;
    expect(usd(await dollars("USDC", replay()))).toBeCloseTo(usdc, 9);
    expect(raw).toBeCloseTo(739.49, 1);
    expect(usd((await look("RAYDIUM", replay(), now)).prices.SPY)).toBeCloseTo((raw / 1.0097654634480615) * usdc, 6);
    // without the multiplier it would stand 1% away from the other two
    expect(raw / usd((await look("KRAKEN", replay(), now)).prices.SPY)).toBeGreaterThan(1.009);
  });
});

describe("when something is missing", () => {
  const solana = (change: (accounts: { owner: string; data: string[] }[]) => void) => (url: string, d: any) => {
    if (url.includes("solana")) change(d.result.value);
  };
  it("a token without a readable multiplier has no Raydium price; the others keep theirs", async () => {
    const s: Shown = await look("RAYDIUM", replay(solana((a) => (a[1]!.data[0] = token("SPY").subarray(0, 170).toString("base64")))), now);
    expect(s.prices.SPY).toBeUndefined();
    expect(s.left).toEqual({ SPY: "the token doesn't say how many shares it stands for" });
    expect(Object.keys(s.prices)).toHaveLength(5);
  });
  it("no multiplier at all: no report from Raydium", async () => {
    await expect(look("RAYDIUM", replay(solana((a) => TICKERS.forEach((_, i) => (a[2 * i + 1] = null as never)))), now)).rejects.toThrow("isn't there");
  });
  it("USDT and USDC are priced by Kraken while Coinbase is down, and by nobody when both are", async () => {
    const kraken = { result: { USDTZUSD: { a: ["0.99884"], b: ["0.99882"] } } };
    const noCoinbase = (async (url: string) => (url.endsWith("Ticker?pair=USDTUSD") ? { data: kraken, date: now } : replay(down("coinbase"))(url))) as Ask;
    expect(usd(await dollars("USDT", noCoinbase))).toBeCloseTo(0.99883, 9);
    await expect(look("GATE", replay(down("coinbase")), now)).rejects.toThrow("nobody says what USDT is worth");
  });
  it("an exchange whose clock is a minute off is not believed", async () => {
    await expect(look("KRAKEN", replay(), now + 61)).rejects.toThrow("KRAKEN's time is");
  });
  it("an exchange that is down is an error, not an old price", async () => {
    await expect(look("KRAKEN", replay(down("kraken")), now)).rejects.toThrow("HTTP 503");
    await expect(look("GATE", replay(down("gateio")), now)).rejects.toThrow("HTTP 503");
  });
});

describe("Solana's accounts", () => {
  it("say the new number of shares from its day on", () => {
    expect(sharesPerToken(token("SPY"), now)).toBe(100_976_546_344_806n);
    const from = 1_797_836_400; // QQQx, Dec 21 2026
    expect(sharesPerToken(token("QQQ"), from - 1)).toBe(100_345_607_589_684n);
    expect(sharesPerToken(token("QQQ"), from)).toBe(100_468_000_958_320n);
  });
  it("are refused when they are something else", () => {
    expect(() => poolPrice(pool("SPY"), POOLS.QQQ.mint)).toThrow("isn't the pool");
    expect(() => poolPrice(token("SPY"), POOLS.SPY.mint)).toThrow("isn't the pool");
    const drained = Buffer.from(pool("SPY"));
    drained.fill(0, 237, 253);
    expect(() => poolPrice(drained, POOLS.SPY.mint)).toThrow("empty");
  });
  it("have addresses of 32 bytes", () => {
    expect(base58("11111111111111111111111111111111")).toBe("0".repeat(64));
    for (const p of Object.values(POOLS)) expect(base58(p.mint)).toHaveLength(64);
  });
});
