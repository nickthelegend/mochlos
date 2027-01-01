import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TESTNET } from "../../src/index.js";
import { askJob, askMissed, entryAt, firstTick, holdFee, leastOut, lineOf, lowestOut, maxWin, mostNow, poolRoom, poolWorth, priceIn, profitAt, quoteTrade, sharesFor, sizeOf, takeAt, tradeFee, Trade, TRADE, tradeJob, TradeState, TradeWhy, unitsOf, usdcFor, worthAt, type Tick, type TradeAsk, type TradeBook, type TradeMarket, type TradePool, type TradePosition } from "../../src/trade.js";

const U = 10_000_000n, D = 10n ** 14n;

/**
 * The same 600 positions are worked out here and by the contract's own arithmetic (contracts/trade/src/cases_test.rs), and both
 * have to come to the last digit of contracts/trade/src/cases.txt. WRITE_CASES=1 writes that file anew.
 */
const FILE = fileURLToPath(new URL("../../../../contracts/trade/src/cases.txt", import.meta.url));
function cases(): string {
  // a small random generator that gives the same numbers every time
  let s = 20261224;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const between = (a: number, b: number) => a + next() * (b - a);
  const lines = ["# long stake leverage price spread_bps exit seconds | size fee entry units max_win | profit fees left past line"];
  for (let i = 0; i < 600; i++) {
    const long = next() < 0.5, leverage = Math.floor(between(200, 5001)), spread = Math.floor(between(0, 12));
    const stake = i % 10 === 0 ? U : BigInt(Math.floor(between(1, 100_000) * 1e7));
    const price = BigInt(Math.floor(between(3, 800) * 1e8)) * 1_000_000n + BigInt(Math.floor(next() * 1e6));
    const far = i % 7 === 0 ? between(0.05, 12) : between(0.9, 1.1);
    const exit = (price * BigInt(Math.floor(far * 1e9))) / 1_000_000_000n, seconds = Math.floor(between(0, i % 5 ? 90_000 : 3_000_000));
    const size = sizeOf(stake, leverage), fee = tradeFee(size), entry = entryAt(price, long, spread), units = unitsOf(size, entry, long), win = maxWin(stake, size);
    const held = { long, stake: stake - fee, size, units, entry, max_win: win, opened: 1_800_000_000n };
    const w = worthAt(held, exit, 1_800_000_000 + seconds);
    lines.push(`${[long ? 1 : 0, stake, leverage, price, spread, exit, seconds].join(" ")} | ${[size, fee, entry, units, win].join(" ")} | ${[w.profit, w.fees, w.left, w.past ? 1 : 0, lineOf(held, 1_800_000_000 + seconds)].join(" ")}`);
  }
  return lines.join("\n") + "\n";
}

describe("a position's arithmetic", () => {
  it("is what the contract's test file says, to the last digit", () => {
    const now = cases();
    if (process.env.WRITE_CASES || !existsSync(FILE)) writeFileSync(FILE, now);
    expect(readFileSync(FILE, "utf8")).toBe(now);
  });

  it("comes to the numbers of an order by hand", () => {
    const q = quoteTrade({ stake: 100n * U, leverage: 2000, long: true, price: 700n * D, spreadBps: 0 });
    expect(q).toMatchObject({ size: 2000n * U, fee: U, perHour: U / 10n, entry: 700n * D, maxWin: 500n * U, stake: 99n * U });
    // 99 behind it, 1 to close, 10 have to be left: 88 of 2,000 is 4.4%
    expect(Number(q.line) / 1e14).toBeCloseTo(700 * (1 - 0.044), 6);
    const s = quoteTrade({ stake: 100n * U, leverage: 200, long: false, price: 700n * D, spreadBps: 10 });
    expect(s.entry).toBe((6993n * D) / 10n);
    // half the size is less than five times the stake
    expect(s.maxWin).toBe(100n * U);
    expect(Number(s.line) / 1e14).toBeCloseTo(699.3 * (1 + 0.4940), 1);
  });

  it("puts the line exactly between open and liquidated", () => {
    for (const long of [true, false]) {
      const size = sizeOf(50n * U, 1370), entry = 14_015n * D / 100n;
      const p = { long, stake: 50n * U - tradeFee(size), size, units: unitsOf(size, entry, long), entry, max_win: maxWin(50n * U, size), opened: 0n };
      const line = lineOf(p, 7200);
      expect(worthAt(p, line, 7200).past).toBe(true);
      expect(worthAt(p, long ? line + 1n : line - 1n, 7200).past).toBe(false);
    }
  });

  it("caps a win and never owes", () => {
    const p = { long: true, stake: 99n * U, size: 2000n * U, units: unitsOf(2000n * U, 700n * D, true), entry: 700n * D, max_win: 500n * U, opened: 0n };
    expect(worthAt(p, 7000n * D, 0)).toMatchObject({ profit: 500n * U, left: 598n * U, past: false });
    expect(worthAt(p, 644n * D, 0)).toMatchObject({ left: 0n, past: true });
    expect(holdFee(2000n * U, 3600)).toBe(U / 10n);
    expect(holdFee(2000n * U, 3600.9)).toBe(U / 10n);
    expect(profitAt(false, 2000n * U, unitsOf(2000n * U, 700n * D, false), 700n * D)).toBeLessThanOrEqual(0n);
  });
});

describe("ticks", () => {
  it("names the only tick a request can fill at", () => {
    expect([0, 7, 8, 9, 10, 17, 18].map((s) => firstTick(1_800_000_000 + s) - 1_800_000_000)).toEqual([10, 10, 20, 20, 20, 20, 30]);
  });

  const tick = (...said: (number | undefined)[]): Tick => ({ at: 0, reports: said.map((p, i) => ({ by: `R${i}`, sig: "", prices: p === undefined ? {} : { SPY: BigInt(Math.round(p * 1e4)) * 10n ** 10n } })) });
  it("takes the middle one of three that agree, and of two the one that is worse for the trader", () => {
    const got = (t: Tick) => {
      const p = priceIn(t, "SPY", 30)!;
      return [p.toOpen(true), p.toClose(false), p.toOpen(false), p.toClose(true), p.price].map((x) => Number(x / 10n ** 10n) / 1e4);
    };
    expect(got(tick(700.1, 699.9, 700))).toEqual([700, 700, 700, 700, 700]);
    expect(got(tick(900, 699, 700))).toEqual([700, 700, 699, 699, 699.5]);
    expect(got(tick(undefined, 699, 701))).toEqual([701, 701, 699, 699, 700]);
    for (const none of [tick(700, 710, 720), tick(700), tick(700, undefined, 703), tick()]) expect(priceIn(none, "SPY", 30)).toBeUndefined();
    expect(priceIn(tick(700, 700, 700), "QQQ", 30)).toBeUndefined();
  });
});

describe("room in the pool", () => {
  const pool: TradePool = { usdc: 10_000n * U, locked: 0n, shares: 0n, stakes: 0n, waiting: 0n, owed: 0n, stopped: false };
  const market: TradeMarket = { ticker: "SPY", max_leverage: 2000, tolerance_bps: 30, spread_bps: 0, largest_bps: 2000, total_bps: 5000, net_bps: 2500 };
  const side = (size: bigint) => ({ size, units: 0n, stake: 0n, max_win: 0n, size_time: 0n });
  const book = (long: bigint, short: bigint): TradeBook => ({ long: side(long * U), short: side(short * U) });
  it("says which limit an order would break", () => {
    const o = (size: bigint, long = true, win = 0n) => ({ size: size * U, long, maxWin: win * U });
    expect(poolRoom(pool, market, book(0n, 0n), o(2000n))).toBeUndefined();
    expect(poolRoom(pool, market, book(0n, 0n), o(2001n))).toBe("largest");
    expect(poolRoom(pool, market, book(2000n, 2000n), o(1001n))).toBe("total");
    expect(poolRoom(pool, market, book(2000n, 0n), o(501n))).toBe("net");
    // one that brings the two sides closer together is fine
    expect(poolRoom(pool, market, book(3500n, 0n), o(1000n, false))).toBeUndefined();
    // over the limit nothing may turn them around, even if they were closer together then
    const wide = { ...market, largest_bps: 10_000, total_bps: 20_000 };
    expect(poolRoom(pool, wide, book(3500n, 0n), o(6100n, false))).toBe("net");
    expect(poolRoom(pool, wide, book(3500n, 0n), o(6000n, false))).toBeUndefined();
    expect(poolRoom({ ...pool, locked: 9_999n * U }, market, book(0n, 0n), o(10n, true, 2n))).toBe("locked");
  });
});

describe("what there is to do for a position", () => {
  const T0 = 1_800_000_000;
  const tick = (at: number, ...usd: (number | undefined)[]): Tick => ({
    at: T0 + at,
    reports: (["KRAKEN", "GATE", "RAYDIUM"] as const).slice(0, Math.max(usd.length, 1)).map((by, i) => ({ by, prices: usd[i] === undefined ? {} : { SPY: BigInt(Math.round(usd[i]! * 100)) * 10n ** 12n }, sig: "" })),
  }) as Tick;
  const same = (at: number, usd: number) => tick(at, usd, usd, usd);
  const size = 2000n * U, entry = 700n * D;
  const pos = (more: Partial<TradePosition> = {}): TradePosition => ({
    id: 1n, owner: "G", ticker: "SPY", long: true, state: TradeState.Open, why: TradeWhy.Running, leverage: 2000, put: 100n * U, stake: 99n * U, size, units: unitsOf(size, entry, true), entry,
    limit: 0n, take: 0n, stop: 0n, max_win: 500n * U, tolerance_bps: 30, spread_bps: 0, asked: BigInt(T0), until: 0n, closing_bps: 0, close_since: 0n, exits_since: 0n, opened: BigInt(T0 + 10), exit: 0n, ended: 0n, paid: 0n, fees: 0n, ...more,
  });
  const job = (p: TradePosition, now: number, ...ticks: Tick[]) => {
    const j = tradeJob(p, ticks, T0 + now);
    return j && ("tick" in j ? [j.do, j.tick.at - T0] : "second" in j ? [j.do, j.first.at - T0, j.second.at - T0] : [j.do]);
  };

  it("fills an order at its own tick only, and gives it back when that never came", () => {
    const p = pos({ state: TradeState.Waiting });
    expect(job(p, 12, same(0, 700))).toBeUndefined();
    expect(job(p, 22, same(10, 700), same(20, 600))).toEqual(["fill", 10]);
    // its tick has no price: a newer one is no replacement
    expect(job(p, 22, tick(10, 700, 720, undefined), same(20, 700))).toBeUndefined();
    // somebody left a report out
    expect(job(p, 22, tick(10, 700, 700))).toBeUndefined();
    expect(job(p, 40, same(20, 700))).toBeUndefined();
    expect(job(p, 41, same(40, 700))).toEqual(["cancel"]);
  });

  it("asks for a close again once there are prices again", () => {
    const p = pos({ closing_bps: 10_000, asked: BigInt(T0 + 100), close_since: BigInt(T0 + 100) });
    expect(job(p, 112, same(110, 600))).toEqual(["fill", 110]);
    // nothing else ends it before its tick has come or gone, however low the price
    expect(job(p, 118, same(90, 600), same(100, 600))).toBeUndefined();
    expect(job(p, 145, tick(140, undefined, undefined, undefined))).toBeUndefined();
    expect(job(p, 145, same(140, 700))).toEqual(["ask again"]);
    // half of it closing doesn't protect the rest
    expect(job({ ...p, closing_bps: 5_000 }, 118, same(90, 600), same(100, 600))).toEqual(["liquidate", 90, 100]);
  });

  it("takes a less exact price for a close after ten minutes, and gives the stake back after seven days", () => {
    const far = (at: number) => tick(at, 700, 706, undefined);
    const p = pos({ closing_bps: 10_000, asked: BigInt(T0 + 688), close_since: BigInt(T0 + 100) });
    expect(job(p, 702, far(700))).toEqual(["fill", 700]);
    expect(job(p, 702, tick(700, 700, 708, undefined))).toBeUndefined();
    expect(job({ ...p, close_since: BigInt(T0 + 101) }, 702, far(700))).toBeUndefined();
    expect(job(p, 745, far(740))).toEqual(["ask again"]);
    expect(job({ ...p, close_since: BigInt(T0 + 150) }, 745, far(740))).toBeUndefined();
    // an order never takes such a price
    expect(job(pos({ state: TradeState.Waiting, asked: BigInt(T0 + 688) }), 702, far(700))).toBeUndefined();
    const week = 100 + 7 * 86_400;
    expect(job(p, week)).toBeUndefined();
    // one more request, which has to find nothing either
    expect(job(p, week + 10)).toEqual(["ask again"]);
    const late = { ...p, asked: BigInt(T0 + week) };
    expect(job(late, week + 40)).toBeUndefined();
    expect(job(late, week + 41)).toEqual(["refund"]);
    expect(job(late, week + 45, tick(week + 40, 700, 700, 700))).toEqual(["ask again"]);
  });

  it("takes a limit order up when its price is there, and gives it back when it ran out", () => {
    const p = pos({ state: TradeState.Resting, limit: 690n * D, until: BigInt(T0 + 1000) });
    expect(job(p, 52, same(40, 690), same(50, 691))).toBeUndefined();
    expect(job(p, 52, same(50, 690))).toEqual(["fill", 50]);
    expect(job({ ...p, long: false }, 52, same(50, 690))).toEqual(["fill", 50]);
    expect(job({ ...p, long: false }, 52, same(50, 689.9))).toBeUndefined();
    expect(job(p, 1001, same(1000, 690))).toEqual(["cancel"]);
  });

  it("closes at the first tick past a take profit or stop loss, also when the newest is back", () => {
    const p = pos({ take: 710n * D, stop: 680n * D });
    expect(job(p, 112, same(100, 709), same(110, 700))).toBeUndefined();
    expect(job(p, 112, same(90, 711), same(100, 710), same(110, 700))).toEqual(["trigger", 90]);
    expect(job(p, 131, same(90, 711), same(130, 700))).toBeUndefined();
    expect(job(p, 112, same(110, 680))).toEqual(["trigger", 110]);
    // new exits count from the first tick after they were set
    expect(job({ ...p, exits_since: BigInt(T0 + 98) }, 112, same(100, 720), same(110, 700))).toBeUndefined();
    expect(job({ ...p, exits_since: BigInt(T0 + 98) }, 112, same(110, 720))).toEqual(["trigger", 110]);
    // the most it can win: 25% on 20x
    expect(job(pos(), 112, same(110, 875.01))).toEqual(["trigger", 110]);
  });

  it("wants a condition to hold at both prices where only two exchanges have one", () => {
    const two = (at: number, a: number, b: number) => tick(at, a, b, undefined);
    const p = pos({ take: 710n * D, stop: 680n * D });
    expect(job(p, 112, two(110, 709.9, 711))).toBeUndefined();
    expect(job(p, 112, two(110, 710, 711))).toEqual(["trigger", 110]);
    expect(job(p, 112, two(110, 679, 680.1))).toBeUndefined();
    expect(job(p, 112, two(110, 679, 680))).toEqual(["trigger", 110]);
    // the line is at 669.2
    expect(job(pos(), 112, same(100, 669), two(110, 668.5, 669.5))).toBeUndefined();
    expect(job(pos(), 112, same(100, 669), two(110, 668.5, 669))).toEqual(["liquidate", 100, 110]);
    const rests = pos({ state: TradeState.Resting, limit: 690n * D, until: BigInt(T0 + 1000) });
    expect(job(rests, 52, two(50, 689.5, 690.1))).toBeUndefined();
  });

  it("pays a take profit its price, and one on the wrong side 0.25% less than the tick at the worst", () => {
    expect(takeAt({ long: true, take: 719n * D }, 720n * D)).toBe(719n * D);
    expect(takeAt({ long: true, take: 665n * D }, 720n * D)).toBe((7182n * D) / 10n);
    expect(takeAt({ long: false, take: 735n * D }, 680n * D)).toBe((6817n * D) / 10n);
  });

  it("settles a request to the pool at its own tick, and without one when that was missed", () => {
    const a: TradeAsk = { asked: BigInt(T0 + 1), usdc: 0n, shares: U, least: 0n };
    let open = ["SPY"];
    const next = (a: TradeAsk, now: number, ...ticks: Tick[]) => {
      const j = askJob(a, open, ticks, T0 + now);
      return j && [j.do, j.tick && j.tick.at - T0];
    };
    expect(next(a, 12, same(0, 700), same(20, 700))).toBeUndefined();
    expect(next(a, 12, same(10, 700))).toEqual(["settle", 10]);
    // both need a price for everything that is open
    const none = tick(10, undefined, undefined, undefined), into = { ...a, usdc: U, shares: 0n };
    for (const x of [a, into]) {
      expect(next(x, 12, none)).toBeUndefined();
      expect(next(x, 12, tick(10, 700, 706, undefined))).toEqual(["settle", 10]);
    }
    // missed: a deposit goes back, and a withdrawal is up to its owner
    expect([40, 41].map((s) => askMissed(a, T0 + s))).toEqual([false, true]);
    expect(next(into, 41, none)).toEqual(["settle", undefined]);
    expect(next(a, 41, none)).toBeUndefined();
    open = [];
    expect(next(a, 12, none)).toEqual(["settle", 10]);
    expect(next(a, 41)).toEqual(["settle", undefined]);
  });

  it("knows what the pool is worth", () => {
    const pool: TradePool = { usdc: 10_000n * U, locked: 500n * U, shares: 10_000n * U, stakes: 99n * U, waiting: 0n, owed: 0n, stopped: false };
    const market: TradeMarket = { ticker: "SPY", max_leverage: 2000, tolerance_bps: 30, spread_bps: 0, largest_bps: 2000, total_bps: 5000, net_bps: 2500 };
    const none = { size: 0n, units: 0n, stake: 0n, max_win: 0n, size_time: 0n };
    const held = { size: 2000n * U, units: unitsOf(2000n * U, 700n * D, true), stake: 99n * U, max_win: 500n * U, size_time: 2000n * U * BigInt(T0) };
    const worth = (t: Tick | undefined, deposit: boolean, now = 0) => {
      const w = poolWorth(pool, [{ market, book: { long: held, short: none } }], t, T0 + now, deposit);
      return w === undefined ? undefined : Number(w) / 1e7;
    };
    expect(worth(same(0, 707), false)).toBeCloseTo(9_980, 5);
    // an hour of holding fees belongs to those who are in already
    expect(worth(same(0, 707), true, 3600)).toBeCloseTo(9_980.1, 5);
    // a loss counts up to the stake, a win up to its most
    expect(worth(same(0, 600), true)).toBeCloseTo(10_099, 5);
    expect(worth(same(0, 7000), false)).toBeCloseTo(9_500, 5);
    // two prices: whoever comes pays the dearer, whoever leaves gets the cheaper
    expect(worth(tick(0, 700, 707, undefined), true)).toBeCloseTo(10_000, 5);
    expect(worth(tick(0, 700, 707, undefined), false)).toBeCloseTo(9_980, 5);
    expect(worth(undefined, false)).toBeCloseTo(9_500, 5);
    expect(worth(undefined, true)).toBeUndefined();
    expect(sharesFor(100n * U, pool, 5_000n * U)).toBe(200n * U);
    expect(sharesFor(100n * U, { ...pool, shares: 0n }, 0n)).toBe(99n * U);
    expect(usdcFor(100n * U, pool, 5_000n * U)).toBe((4995n * U) / 100n);

    // a withdrawal asks for that minus 1%, and for nothing while there is no price
    const books = [{ market, book: { long: held, short: none } }];
    expect(Number(lowestOut(100n * U, pool, books)) / 1e7).toBeCloseTo(95 * 0.999, 5);
    expect(Number(leastOut(100n * U, pool, books, same(0, 707), T0)) / 1e7).toBeCloseTo(99.8 * 0.999 * 0.99, 4);
    expect(Number(leastOut(100n * U, pool, books, same(0, 707), T0, 0)) / 1e7).toBeCloseTo(99.8 * 0.999, 4);
    expect(() => leastOut(100n * U, pool, books, tick(0, undefined, undefined, undefined), T0)).toThrow(/no price for SPY/);
    expect(leastOut(100n * U, pool, [{ market, book: { long: none, short: none } }], undefined, T0)).toBeGreaterThan(98n * U);
  });

  it("never asks for a withdrawal without a least amount", async () => {
    const sent: unknown[] = [];
    const t = Reflect.construct(Trade, [{ write: async (...a: unknown[]) => sent.push(a) }]) as Trade;
    await expect(t.askWithdraw("G", U, 0n)).rejects.toThrow(/above zero/);
    expect(sent).toEqual([]);
    await t.askWithdraw("G", U, 5n);
    expect(sent).toEqual([["ask_withdraw", { lp: "G", shares: U, least: 5n }]]);
  });

  it("drops pre-pause liquidation candidates and fills even while they are fresh", () => {
    const pause = { ...tick(110, undefined, undefined, undefined), shares: { SPY: { pausedSince: T0 + 110, factor: 1 } } };
    expect(job(pos(), 121, same(90, 660), same(100, 660), pause)).toBeUndefined();
    expect(job(pos(), 121, same(100, 660), pause, same(120, 660))).toBeUndefined();
    expect(job(pos(), 131, pause, same(120, 660), same(130, 660))).toEqual(["liquidate", 120, 130]);
    expect(job({ ...pos(), state: TradeState.Waiting, asked: BigInt(T0 + 90) }, 111, same(100, 700), pause)).toBeUndefined();
  });

  it("liquidates only with two ticks past the line, 10 to 60 s apart, both after it opened", () => {
    expect(job(pos(), 112, same(110, 660))).toBeUndefined();
    expect(job(pos(), 112, same(100, 675), same(110, 660))).toBeUndefined();
    expect(job(pos(), 112, same(100, 660), same(110, 660))).toEqual(["liquidate", 100, 110]);
    expect(job(pos(), 112, same(80, 660), same(90, 700), tick(100, undefined, undefined, undefined), same(110, 660))).toEqual(["liquidate", 80, 110]);
    expect(job(pos(), 112, same(40, 660), same(110, 660))).toBeUndefined();
    expect(job(pos({ opened: BigInt(T0 + 100) }), 112, same(100, 660), same(110, 660))).toBeUndefined();
    expect(job(pos({ state: TradeState.Closed }), 112, same(100, 660), same(110, 660))).toBeUndefined();
  });
});

it("everything but a new order bids for a place in a full ledger", async () => {
  const { h } = await Trade.connect(TESTNET, undefined, TESTNET.d.notes);
  expect(["open", "close", "liquidate", "trigger", "fill", "cancel", "settle_ask", "ask_withdraw"].map((c) => h.bid(c))).toEqual([100n, ...Array(7).fill(10_000n)]);
});

describe("what fits right now", () => {
  const side = (size: number) => ({ size: BigInt(size) * U, units: 0n, stake: 0n, max_win: 0n, size_time: 0n });
  const pool = (usdc: number, locked = 0) => ({ usdc: BigInt(usdc) * U, locked: BigInt(locked) * U, shares: 1n, stakes: 0n, waiting: 0n, owed: 0n, stopped: false }) as unknown as TradePool;
  const spy = { ticker: "SPY", max_leverage: 2_000, tolerance_bps: 25, spread_bps: 0, largest_bps: 1_000, total_bps: 4_500, net_bps: 2_500 } as TradeMarket;
  const usdc = (x: bigint) => Number(x) / 1e7;

  it("a first pool of 200,000 USDC and the settings of Dec 24", () => {
    const now = (long: number, short: number, up: boolean, lev = 2_000) => mostNow(pool(200_000), spy, { long: side(long), short: side(short) } as TradeBook, up, lev);
    expect([usdc(now(0, 0, true).stake), now(0, 0, true).why]).toEqual([1_000, "largest"]);
    // 25 people with 100 USDC at 20x each, all long: full for longs, open for shorts
    expect([usdc(now(48_000, 0, true).stake), now(48_000, 0, true).why]).toEqual([100, "net"]);
    expect([now(50_000, 0, true).stake, now(50_000, 0, true).why]).toEqual([0n, "net"]);
    expect(usdc(now(50_000, 0, false).stake)).toBe(1_000);
    // both sides full
    expect(now(45_000, 45_000, true)).toEqual({ stake: 0n, size: 0n, why: "total" });
    // almost the three quarters locked that may be: at 20x five stakes, at 2x half the size
    const tight = (lev: number) => mostNow(pool(200_000, 149_900), spy, { long: side(0), short: side(0) } as TradeBook, true, lev);
    expect([usdc(tight(2_000).stake), usdc(tight(200).stake), tight(200).why]).toEqual([20, 100, "locked"]);
  });

  it("is exactly where the contract's own rule turns, for any book", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    const met = new Set<string>();
    for (let i = 0; i < 4_000; i++) {
      const p = pool(1_000 + rnd(300_000)), b = { long: side(rnd(4) ? rnd(60_000) : 0), short: side(rnd(4) ? rnd(60_000) : 0) } as TradeBook;
      p.locked = (p.usdc * BigInt(rnd(1_001))) / 1_000n;
      const m = { ...spy, largest_bps: rnd(2_000), total_bps: rnd(8_000), net_bps: rnd(4_000) }, long = rnd(2) === 1, lev = 200 + rnd(1_801);
      const { stake, why } = mostNow(p, m, b, long, lev);
      const fits = (s: bigint) => poolRoom(p, m, b, { size: sizeOf(s, lev), long, maxWin: maxWin(s, sizeOf(s, lev)) });
      if (stake) expect(fits(stake), `${i}`).toBeUndefined();
      // a cent more doesn't fit, and for the reason it names
      const more = (stake || TRADE.minStake) + 100_000n;
      if (why) expect(fits(more), `${i} ${why}`).toBeDefined();
      met.add(why ?? "stake");
    }
    expect([...met].sort()).toEqual(["largest", "locked", "net", "total"]);
  });
});
