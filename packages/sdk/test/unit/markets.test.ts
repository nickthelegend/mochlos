import { Keypair } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { PERP_MARKETS, perpMarket, priceIn, quoteTrade, TESTNET, tickMessage, ticksOf, TRADE, verifiedTick, type PerpExchange, type Tick } from "../../src/index.js";

const D = 10n ** 14n;
const FIVE: PerpExchange[] = ["KRAKEN", "GATE", "HYPERLIQUID", "ASTER", "RAYDIUM"];

it("reads every market at two or three exchanges, and each exchange once", () => {
  expect(PERP_MARKETS.length).toBe(40);
  expect(new Set(PERP_MARKETS.map((m) => m.id)).size).toBe(40);
  for (const m of PERP_MARKETS) {
    const names = m.sources.map((s) => s.exchange);
    expect([2, 3], m.id).toContain(names.length);
    expect(new Set(names).size, m.id).toBe(names.length);
    expect(names.every((n) => FIVE.includes(n))).toBe(true);
    // the page's book and candles are of one of its own sources
    expect(m.sources.map((s) => s.symbol), m.id).toContain(m.book.symbol);
    expect(m.sources.map((s) => s.symbol), m.id).toContain(m.candles.symbol);
  }
});

it("stays within what the contract takes as settings", () => {
  for (const m of PERP_MARKETS) {
    expect(m.maxLeverage * 100, m.id).toBeGreaterThanOrEqual(TRADE.minLeverage);
    expect(m.maxLeverage, m.id).toBeLessThanOrEqual(50);
    expect(m.toleranceBps >= 5 && m.toleranceBps <= 100 && m.spreadBps <= 100).toBe(true);
    expect(m.largestBps <= m.netBps && m.netBps <= m.totalBps && m.totalBps <= 50_000).toBe(true);
    // two sources are never offered at the highest leverage
    if (m.sources.length < 3) expect(m.maxLeverage, m.id).toBeLessThanOrEqual(25);
  }
  expect(PERP_MARKETS.filter((m) => m.maxLeverage === 50).map((m) => m.id)).toEqual(["SPY", "QQQ", "GOLD"]);
  expect(perpMarket("GLD")!.maxLeverage).toBe(10);
  expect(perpMarket("GLD")!.sources.map((s) => s.symbol)).toEqual(["GLDx/USD", "GLDX_USDT", "GLDx/USDC"]);
  expect(perpMarket("NOPE")).toBeUndefined();
});

it("finds a market's price among five reports, and takes four prices for none", () => {
  const tick = (said: (number | undefined)[]): Tick => ({ at: 1_800_000_000, reports: FIVE.map((by, i) => ({ by, sig: "", prices: said[i] === undefined ? {} : { SPY: BigInt(Math.round(said[i]! * 100)) * (D / 100n) } })) as Tick["reports"] });
  expect(priceIn(tick([700.1, 700, undefined, 700.3]), "SPY", 25)!.price).toBe((7_001n * D) / 10n);
  expect(priceIn(tick([700.1, 700, undefined, undefined]), "SPY", 25)!.toOpen(true)).toBe((7_001n * D) / 10n);
  expect(priceIn(tick([700.1, undefined, undefined, undefined]), "SPY", 25)).toBeUndefined();
  expect(priceIn(tick([700, 700, 700, 700]), "SPY", 25)).toBeUndefined();
});

it("checks five signatures against the contract's five keys", () => {
  const at = 1_800_000_000, signers = FIVE.map((name) => ({ name, k: Keypair.random() })), prices = { SPY: 700n * D };
  const keys = signers.map(({ name, k }) => ({ name, key: k.rawPublicKey() }));
  const tick: Tick = { at, reports: signers.map(({ name, k }) => ({ by: name, prices, sig: Buffer.from(k.sign(tickMessage(TESTNET.d.trade, at, prices))).toString("hex") })) };
  expect(verifiedTick(tick, keys)).toBe(true);
  // signed for one contract, so for another it is nothing
  expect(verifiedTick(tick, keys, TESTNET.d.trade_v1)).toBe(false);
  expect(verifiedTick({ at, reports: tick.reports.slice(0, 4) }, keys)).toBe(false);
  expect(verifiedTick({ at, reports: [...tick.reports.slice(0, 4), { ...tick.reports[4]!, prices: { SPY: 701n * D } }] }, keys)).toBe(false);
});

it("says what 50x means before an order is sent", () => {
  const q = quoteTrade({ stake: 100_0000000n, leverage: 5_000, long: true, price: 700n * D, spreadBps: 0 });
  expect(q.size).toBe(5_000_0000000n);
  // 1.4% down
  expect(Number(q.line) / 1e14).toBeGreaterThan(690.1);
  expect(Number(q.line) / 1e14).toBeLessThan(690.3);
});

it("knows which ticks belong to which of the two contracts", () => {
  const net = { ...TESTNET, d: { ...TESTNET.d, trade: "NEW", ticks: "new", trade_v1: "OLD", ticks_v1: "old" } } as unknown as typeof TESTNET;
  expect([ticksOf(net), ticksOf(net, "NEW"), ticksOf(net, "OLD")]).toEqual(["new", "new", "old"]);
});
