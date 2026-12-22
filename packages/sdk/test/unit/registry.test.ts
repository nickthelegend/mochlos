import { describe, expect, it } from "vitest";
import { ASSETS, funds, NOTE_MARKETS, poolOf, REFLECTOR, TESTNET, UNLISTED_FEEDS } from "../../src/index.js";

describe("funds and markets", () => {
  const all = funds(TESTNET);
  it("has six current funds and still lists the first three", () => {
    expect(all.filter((f) => f.version === 2)).toHaveLength(6);
    expect(all.filter((f) => f.version === 1).map((f) => f.key)).toEqual(["XLM3L-V1", "XLM2S-V1", "GOLD2L-V1"]);
    expect(new Set(all.map((f) => f.key)).size).toBe(9);
    expect(new Set(all.map((f) => f.id)).size).toBe(9);
    expect(poolOf(TESTNET, all[0])).not.toBe(poolOf(TESTNET, all.at(-1)!));
  });
  it("marks every fund that holds a token we issue", () => {
    expect(all.filter((f) => !f.standIn).every((f) => f.assetId === "XLM")).toBe(true);
    expect(all.filter((f) => f.assetId !== "XLM").every((f) => f.standIn)).toBe(true);
  });
  it("lists a feed once, and never lists one it says is left out", () => {
    const tickers = ASSETS.map((a) => `${a.feed}:${a.ticker}`);
    expect(new Set(tickers).size).toBe(ASSETS.length);
    for (const u of UNLISTED_FEEDS) expect(tickers).not.toContain(`${u.feed}:${u.ticker}`);
    expect(ASSETS.every((a) => REFLECTOR[a.feed])).toBe(true);
  });
  it("keeps stocks blocked until there is a Pyth key", () => {
    expect(NOTE_MARKETS.filter((m) => m.kind === "stock").every((m) => !m.live)).toBe(true);
    expect(NOTE_MARKETS.filter((m) => m.live)).toHaveLength(ASSETS.length);
  });
});
