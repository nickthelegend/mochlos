import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PERP_MARKETS, priceIn, type Tick } from "@mochlos/sdk";
import { afterAll, describe, expect, it } from "vitest";
import { JUMP, JumpGuard, release } from "../../src/jumps.js";
import { ONE, type Ask } from "../../src/sources.js";
import { TickBook } from "../../src/ticks.js";
import { PERPS, see, VENUES, type Seen } from "../../src/venues.js";

/** What the exchanges answered on Jan 1 2027, cut down to two or three markets. Nothing here is asked again. */
const NOW = 1_798_786_310;
const answers: [RegExp, unknown][] = [
  [/coinbase/, { bid: "0.9987", ask: "0.99871" }],
  [/kraken/, { error: [], result: { SPYxUSD: { b: ["723.58"], a: ["723.64"] }, NVDAxUSD: { b: ["135.56"], a: ["135.57"] }, TSLAxUSD: { b: ["390.00"], a: ["395.00"] } } }],
  [/spot\/order_book.*GLDX_USDT/, { current: NOW * 1000, bids: [["328.60", "1"]], asks: [["328.80", "1"]] }],
  [/futures.*contract=SPY_USDT/, { current: NOW + 0.123, bids: [{ p: "724.91", s: 5 }], asks: [{ p: "724.95", s: 7 }] }],
  [/futures.*contract=XAU_USDT/, { current: NOW + 0.5, bids: [{ p: "3585.3", s: 5 }], asks: [{ p: "3585.5", s: 7 }] }],
  [/futures.*contract=NVDA_USDT/, { current: NOW + 0.5, bids: [], asks: [{ p: "135.8", s: 7 }] }],
  [/hyperliquid/, [{ universe: [{ name: "xyz:NVDA" }, { name: "xyz:GOLD" }, { name: "xyz:TLT" }] }, [{ impactPxs: ["135.55", "135.59"] }, { impactPxs: ["3580.2", "3580.9"] }, { impactPxs: null }]]],
  [/asterdex/, [{ symbol: "SPYUSDT", bidPrice: "724.75", askPrice: "725.16", time: NOW * 1000 }, { symbol: "QQQUSDT", bidPrice: "664.34", askPrice: "664.35", time: (NOW - 300) * 1000 }]],
];
const ask: Ask = (async (url: string) => {
  const found = answers.find(([r]) => r.test(url));
  if (!found) throw new Error("HTTP 404");
  return { data: found[1], date: NOW };
}) as Ask;
const usd = (p?: bigint) => (p === undefined ? undefined : Math.round(Number(p) / 1e10) / 1e4);

describe("what the exchanges show", () => {
  it("reads Kraken's tokens as they are, and leaves out a book wider than 1%", async () => {
    const s = await see("KRAKEN", ask, NOW);
    expect([usd(s.prices.SPY), usd(s.prices.NVDA), s.prices.TSLA]).toEqual([723.61, 135.565, undefined]);
    expect(s.left.TSLA).toMatch(/more than 1% apart/);
    expect(s.left.AAPL).toMatch(/nobody offers/);
  });
  it("turns Gate's and Aster's USDT into dollars, and knows their other names for gold", async () => {
    const g = await see("GATE", ask, NOW), a = await see("ASTER", ask, NOW);
    expect(usd(g.prices.SPY)).toBeCloseTo(724.93 * 0.998705, 3);
    expect(usd(g.prices.GOLD)).toBeCloseTo(3585.4 * 0.998705, 3);
    expect(usd(g.prices.GLD)).toBeCloseTo(328.7 * 0.998705, 3);
    expect([g.at, g.prices.NVDA, g.left.NVDA, g.left.MU]).toEqual([NOW, undefined, "nobody offers to buy or to sell", "HTTP 404"]);
    expect(usd(a.prices.SPY)).toBeCloseTo(724.955 * 0.998705, 3);
    expect(a.left.QQQ).toBe("its book is from 300 s ago");
  });
  it("takes Hyperliquid's prices for 6,000 USD, and none where it has none", async () => {
    const s = await see("HYPERLIQUID", ask, NOW);
    expect([usd(s.prices.NVDA), usd(s.prices.GOLD), s.prices.TLT]).toEqual([135.57, 3580.55, undefined]);
    expect(s.prices.SPY).toBeUndefined();
  });
  it("counts nothing from a clock that is more than a minute off", async () => {
    await expect(see("KRAKEN", ask, NOW + 61)).rejects.toThrow(/time is/);
    await expect(see("GATE", ask, NOW - 61)).rejects.toThrow(/time is/);
  });
  it("asks each exchange for exactly the markets on the list", () => {
    for (const v of VENUES) expect(PERP_MARKETS.some((m) => m.sources.some((s) => s.exchange === v))).toBe(true);
    expect(PERPS).toEqual(PERP_MARKETS.map((m) => m.id));
  });
});

const dir = mkdtempSync(join(tmpdir(), "perps-"));
afterAll(() => rmSync(dir, { recursive: true }));
const two = (usd: number): Seen[] => [0, 1].map(() => ({ at: 0, prices: { NVDA: BigInt(Math.round(usd * 100)) * (ONE / 100n) }, left: {} }));

describe("a price that jumps", () => {
  it("has no price from anybody until a person has looked, and then goes on without a break", () => {
    const file = join(dir, "jumps.json"), told = join(dir, "told.json");
    let g = new JumpGuard(["NVDA"], file, told);
    expect(g.apply(10, two(1_000)).NVDA).toEqual({ factor: 1, changes: undefined });
    // ten for one
    let seen = two(100);
    expect(g.apply(20, seen).NVDA).toEqual({ factor: 1, changes: undefined, pausedSince: 20, reason: JUMP });
    expect(seen.map((s) => [s.prices.NVDA, s.left.NVDA])).toEqual([[undefined, JUMP], [undefined, JUMP]]);
    // a new start doesn't forget it, and a price that comes back doesn't end it
    g = new JumpGuard(["NVDA"], file, told);
    expect(g.apply(30, two(1_000)).NVDA!.pausedSince).toBe(20);
    release(told, "NVDA", 10, 35);
    seen = two(101);
    expect(g.apply(40, seen).NVDA).toEqual({ factor: 10, changes: [[40, 10]] });
    expect(seen[0]!.prices.NVDA).toBe(1_010n * ONE);
    // told once, it counts once
    seen = two(102);
    expect(g.apply(50, seen).NVDA!.factor).toBe(10);
    expect(seen[1]!.prices.NVDA).toBe(1_020n * ONE);
    expect(JSON.parse(readFileSync(file, "utf8")).NVDA.factor).toBe(10);
  });
  it("is no matter of one exchange that is far off, nor of a fall of a fifth over some ticks", () => {
    const g = new JumpGuard(["NVDA"]);
    g.apply(10, two(1_000));
    const odd = two(1_000);
    odd[1]!.prices.NVDA = 500n * ONE;
    expect(g.apply(20, odd).NVDA!.pausedSince).toBeUndefined();
    for (const [at, p] of [[30, 850], [40, 720], [50, 610]] as const) expect(g.apply(at, two(p)).NVDA!.pausedSince).toBeUndefined();
  });
  it("refuses a number that can't be a split", () => {
    for (const n of [0, -1, NaN, 5_000]) expect(() => release(join(dir, "x.json"), "NVDA", n, 1)).toThrow();
  });
});

describe("the ticks of many markets", () => {
  const tick = (at: number, ids: string[]): Tick => ({ at, reports: VENUES.slice(0, 3).map((by) => ({ by, sig: "", prices: Object.fromEntries(ids.map((t) => [t, 100n * ONE])) })) as Tick["reports"] });
  it("keeps the charts' medians over a new start", () => {
    const file = join(dir, "medians.json");
    const book = new TickBook(5, undefined, ["A", "B"], 0, file);
    book.add({ tick: tick(1_000, ["A"]), left: {} });
    book.keep();
    const next = new TickBook(5, undefined, ["A", "B"], 0, file);
    next.add({ tick: tick(1_010, ["A"]), left: {} });
    expect(next.history("A")).toEqual({ tolerance: 25, prices: { A: [[1_000, 100], [1_010, 100]] } });
  });
  it("tells which markets have no price, and only raises an alarm when they are many", () => {
    const ids = ["A", "B", "C", "D"], book = new TickBook(5, undefined, ids, 1);
    book.add({ tick: tick(1_000, ["A", "B", "C"]), left: {} });
    expect(book.health(1_010)).toMatchObject({ code: 200, body: { ok: true, missing: ["D"] } });
    const bad = new TickBook(5, undefined, ids, 1);
    bad.add({ tick: tick(1_000, ["A", "B"]), left: {} });
    expect(bad.health(1_010).code).toBe(503);
    expect(priceIn(tick(1_000, ["A"]), "A", 25)!.price).toBe(100n * ONE);
  });
});
