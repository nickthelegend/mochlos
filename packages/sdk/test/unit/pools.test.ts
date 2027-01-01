import { describe, expect, it } from "vitest";
import { hedgeOf, maxWin, mostNow, PERP_MARKETS, poolRoom, priceIn, profitAt, sizeOf, TRADE, TradeState, TradeWhy, unitsOf, type PoolMoney, type Tick, type TradeBook, type TradeMarket, type TradePosition } from "../../src/index.js";

const U = 10_000_000n, D = 10n ** 14n, SCALE = 10n ** 21n;
const usdc = (x: bigint) => Number(x) / 1e7;
const market: TradeMarket = { ticker: "NVDA", max_leverage: 2_500, tolerance_bps: 25, spread_bps: 0, largest_bps: 5_000, total_bps: 20_000, net_bps: 10_000, counted: 30_000n * U };
const none = { size: 0n, units: 0n, stake: 0n, max_win: 0n, size_time: 0n };
const side = (size: number, at = 180) => ({ ...none, size: BigInt(size) * U, units: unitsOf(BigInt(size) * U, BigInt(at) * D, true) });
const pool = (size: number, more: Partial<PoolMoney> = {}): PoolMoney => ({ usdc: BigInt(size) * U, locked: 0n, shares: BigInt(size) * U, stakes: 0n, waiting: 0n, ...more });
const priced = (usd: number) => priceIn({ at: 1_800_000_000, reports: ["KRAKEN", "GATE", "HYPERLIQ"].map((by) => ({ by, sig: "", prices: { NVDA: BigInt(Math.round(usd * 100)) * (D / 100n) } })) } as Tick, "NVDA", 25)!;
const mine = (long: boolean, size: number, more: Partial<TradePosition> = {}): TradePosition => ({
  id: 1n, owner: "G", ticker: "NVDA", long, state: TradeState.Open, why: TradeWhy.Running, leverage: 500, put: 0n, stake: (BigInt(size) * U) / 5n, size: BigInt(size) * U, units: unitsOf(BigInt(size) * U, 180n * D, long), entry: 180n * D,
  limit: 0n, take: 0n, stop: 0n, max_win: (BigInt(size) * U) / 2n, tolerance_bps: 25, spread_bps: 0, asked: 0n, until: 0n, closing_bps: 0, close_since: 0n, exits_since: 0n, opened: 0n, exit: 0n, ended: 0n, paid: 0n, fees: 0n, ...more,
});

describe("a pool of its own for every market", () => {
  it("lets 100 USDC in at the market's most, on both sides and twice, with what we put in", () => {
    for (const { id, maxLeverage, own } of PERP_MARKETS) {
      const m = { ...market, ticker: id, max_leverage: maxLeverage * 100, largest_bps: own.largestBps, total_bps: own.totalBps, net_bps: own.netBps, counted: BigInt(own.counted) * U };
      const size = sizeOf(100n * U, m.max_leverage), win = maxWin(100n * U, size), b = (long: bigint, short: bigint) => ({ long: { ...none, size: long }, short: { ...none, size: short } });
      const order = (long: boolean) => ({ size, long, maxWin: win });
      expect(poolRoom(pool(own.seed), m, b(0n, 0n), order(true)), id).toBeUndefined();
      expect(poolRoom(pool(own.seed, { locked: win }), m, b(size, 0n), order(true)), id).toBeUndefined();
      expect(poolRoom(pool(own.seed, { locked: win * 2n }), m, b(size, size), order(false)), id).toBeUndefined();
    }
  });
  it("never lets more USDC of positions in than the one pool of 300,000 does, however large it gets", () => {
    for (const m of PERP_MARKETS) {
      const now = (bps: number) => (300_000 * bps) / 1e4, then = (bps: number) => (m.own.counted * bps) / 1e4;
      expect(then(m.own.largestBps) <= now(m.largestBps) && then(m.own.netBps) <= now(m.netBps) && then(m.own.totalBps) <= now(m.totalBps), m.id).toBe(true);
      expect(m.own.largestBps <= m.own.netBps && m.own.netBps <= m.own.totalBps && m.own.totalBps <= 50_000 && m.own.seed <= m.own.counted, m.id).toBe(true);
    }
  });
  it("counts a pool up to its limit and no further", () => {
    const at = (size: number) => usdc(mostNow(pool(size), market, { long: none, short: none }, true, 1_000).stake);
    expect([at(10_000), at(30_000), at(900_000)]).toEqual([500, 1_500, 1_500]);
    // without the limit, as in the one pool, it goes on
    expect(usdc(mostNow(pool(900_000), { ...market, counted: undefined }, { long: none, short: none }, true, 1_000).stake)).toBe(45_000);
  });
});

describe("the hedge", () => {
  const book = (long: number, short: number): TradeBook => ({ long: side(long), short: side(short) });
  /** What the pool's traders, somebody's own positions and a hedge do to them when the price goes from 180 to `to`. */
  const moved = (part: number, b: TradeBook, own: { long: boolean; units: bigint; size: bigint }[], to: number) => {
    const price = BigInt(Math.round(to * 100)) * (D / 100n), won = (long: boolean, s: { size: bigint; units: bigint }) => usdc(profitAt(long, s.size, s.units, price));
    return own.reduce((a, p) => a + won(p.long, p), 0) - part * (won(true, b.long) + won(false, b.short) + own.reduce((a, p) => a + won(p.long, p), 0));
  };

  it("says what they are exposed to, and the order that cancels it", () => {
    // a fifth of a pool whose traders are 3,000 long and 1,000 short
    const h = hedgeOf({ shares: 2_000n * U, pool: pool(10_000), market, book: book(3_000, 1_000), own: [], price: priced(180) });
    expect([usdc(h.now.pool), usdc(h.now.own), usdc(h.now.all)].map(Math.round)).toEqual([-400, 0, -400]);
    if (h.do !== "open") throw new Error(h.do);
    // 400 would leave a fifth of itself open, because the hedge is one of the pool's positions too
    expect([h.long, h.leverage, h.part]).toEqual([true, 500, undefined]);
    expect(usdc(h.size)).toBeCloseTo(500, 4);
    expect(usdc(h.stake)).toBeCloseTo(100, 4);
    expect(Math.abs(usdc(h.left))).toBeLessThan(0.001);
  });

  it("leaves nothing of a move, up or down, for any pool, price and side", () => {
    let seed = 11, opened = 0;
    const rnd = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    for (let i = 0; i < 2_000; i++) {
      const size = 20_000 + rnd(10_000), part = 1 + rnd(79), b = book(rnd(6_000), rnd(6_000)), at = 150 + rnd(60);
      const h = hedgeOf({ shares: (BigInt(size) * U * BigInt(part)) / 100n, pool: pool(size), market, book: b, own: [], price: priced(at) });
      if (h.do !== "open") {
        expect(h.do === "none" && h.why, `${i}`).toBe("nothing");
        continue;
      }
      if (h.part) continue;
      opened++;
      const hedge = { long: h.long, size: h.size, units: unitsOf(h.size, BigInt(at) * D, h.long) };
      // the hedge opened at `at`: what it does from there on, next to what the traders do from there on
      const from = moved(part / 100, b, [hedge], at);
      for (const to of [at * 0.95, at * 1.05]) expect(Math.abs(moved(part / 100, b, [hedge], to) - from), `${i} ${part} ${to}`).toBeLessThan(0.05);
    }
    expect(opened).toBeGreaterThan(1_500);
  });

  it("counts what they have open already, and closes what is too much", () => {
    const o = (own: TradePosition[], b = book(3_500, 1_000)) => hedgeOf({ shares: 2_000n * U, pool: pool(10_000), market, book: b, own, price: priced(180) });
    // 500 long is exactly what a fifth of 2,500 net needs, itself included
    expect(o([mine(true, 500)])).toMatchObject({ do: "none", why: "nothing" });
    // another ticker's position has nothing to do with it
    expect(o([mine(true, 500, { ticker: "SPY" })])).toMatchObject({ do: "open", long: true });
    // the traders' net fell to 1,500, of which 500 are theirs: 250 is enough
    const less = o([mine(true, 500, { id: 7n })], book(2_500, 1_000));
    expect(less).toMatchObject({ do: "close", id: 7n, shareBps: 5_000 });
    expect(Math.abs(usdc(less.do === "close" ? less.left : 1n))).toBeLessThan(0.1);
    // it turned around: all of it goes, and then there is more to do
    expect(o([mine(true, 500, { id: 7n })], book(500, 3_000))).toMatchObject({ do: "close", id: 7n, shareBps: 10_000 });
  });

  it("does nothing while an order or a close of theirs is on its way", () => {
    for (const p of [mine(true, 500, { state: TradeState.Waiting, units: 0n }), mine(true, 500, { closing_bps: 10_000 })])
      expect(hedgeOf({ shares: 2_000n * U, pool: pool(10_000), market, book: book(3_000, 0), own: [p], price: priced(180) })).toMatchObject({ do: "none", why: "waiting" });
  });

  it("says why it can't, and how much of it fits", () => {
    const o = (shares: number, b: TradeBook, p = pool(10_000), m = market) => hedgeOf({ shares: BigInt(shares) * U, pool: p, market: m, book: b, own: [], price: priced(180) });
    expect(o(2_000, book(0, 0))).toMatchObject({ do: "none", why: "nothing" });
    expect(o(2_000, book(5, 0))).toMatchObject({ do: "none", why: "nothing" });
    // almost all of the pool is theirs
    expect(o(9_500, book(3_000, 0))).toMatchObject({ do: "none", why: "alone" });
    // longs minus shorts may be as large as the pool: a tenth of it needs 972 more, and 1,250 fit
    const fits = o(1_000, book(9_000, 250));
    expect(fits).toMatchObject({ do: "open", long: true });
    expect(fits).not.toHaveProperty("part");
    // half of it would need 9,000, and 1,000 fit
    const tight = o(5_000, book(9_000, 0));
    if (tight.do !== "open") throw new Error(tight.do);
    expect([tight.part, usdc(tight.size)]).toEqual(["net", 1_000]);
    // half of 1,000 is their own other side
    expect(Math.round(usdc(tight.left))).toBe(-4_000);
    expect(o(5_000, book(10_000, 0))).toMatchObject({ do: "none", why: "full" });
  });

  it("takes 2x for one that is too small for 5x", () => {
    const h = hedgeOf({ shares: 100n * U, pool: pool(10_000), market, book: book(300, 0), own: [], price: priced(180) });
    expect(h).toMatchObject({ do: "open", long: true, leverage: TRADE.minLeverage });
    if (h.do === "open") expect(h.stake).toBeGreaterThanOrEqual(TRADE.minStake);
  });
});
