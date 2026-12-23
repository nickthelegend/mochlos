import { describe, expect, it } from "vitest";
import { adapterOf, ASSETS, deskOf, FEEDS, funds, isShare, poolOf, priceSource, TESTNET, UNLISTED_FEEDS } from "../../src/index.js";

describe("funds and markets", () => {
  const all = funds(TESTNET);
  it("leads with the four stock funds, then six on crypto and gold, then the first three", () => {
    expect(all.slice(0, 4).map((f) => f.key)).toEqual(["SPY3L", "QQQ3L", "NVDA3L", "QQQ2S"]);
    expect(all.filter((f) => f.version === 2)).toHaveLength(10);
    expect(all.filter((f) => f.version === 1).map((f) => f.key)).toEqual(["XLM3L-V1", "XLM2S-V1", "GOLD2L-V1"]);
    expect(new Set(all.map((f) => f.key)).size).toBe(13);
    expect(new Set(all.map((f) => f.id)).size).toBe(13);
  });
  it("gives the stock funds a pool, a desk and a price adapter of their own", () => {
    for (const home of [poolOf, deskOf, adapterOf]) {
      expect(new Set(all.filter((f) => isShare(f.assetId)).map((f) => home(TESTNET, f))).size).toBe(1);
      expect(new Set(all.map((f) => home(TESTNET, f))).size).toBe(3);
    }
  });
  it("marks every fund that holds a token we issue", () => {
    expect(all.filter((f) => !f.standIn).every((f) => f.assetId === "XLM")).toBe(true);
    expect(all.filter((f) => f.assetId !== "XLM").every((f) => f.standIn)).toBe(true);
  });
  it("lists a feed once, and never lists one it says is left out", () => {
    const tickers = ASSETS.map((a) => `${a.feed}:${a.ticker}`);
    expect(new Set(tickers).size).toBe(ASSETS.length);
    for (const u of UNLISTED_FEEDS) expect(tickers).not.toContain(`${u.feed}:${u.ticker}`);
    expect(ASSETS.every((a) => FEEDS[a.feed])).toBe(true);
  });
  it("puts stocks and ETFs first, on our stock feed, and always says whose price it is", () => {
    expect(ASSETS.slice(0, 6).map((a) => a.id)).toEqual(["SPY", "QQQ", "NVDA", "AAPL", "TSLA", "GLD"]);
    expect(ASSETS.every((a) => (a.feed === "stocks") === isShare(a.id))).toBe(true);
    expect(priceSource(ASSETS[0])).toBe("SPYx, the tokenized S&P 500 ETF: median of Kraken, Gate and Raydium. We run the three reporters. On mainnet: Pyth Pro.");
    expect(priceSource(ASSETS[2])).toMatch(/^NVDAx, the tokenized Nvidia share: median/);
  });
});
