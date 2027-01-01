import { TradeState, unitsOf, worthAt, type Tick, type TickPrice, type TradePosition } from "@mochlos/sdk";
import { describe, expect, it } from "vitest";
import { continuous, joined } from "../../src/lib/candles";
import { behind, mostStake, poolAt, putFor, standing, type Desk } from "../../src/lib/desk";
import { awayStr, coverStake, covered, daysGone, exchangeHours, exchangeOf, liquidationWords, nextBell, orderPlan, plan, toPrice, toUsdc, worse, wrongPrices } from "../../src/lib/trade";

const SPY = { spreadBps: 0 };
/** What a tick says: one price, or two where only two exchanges have one. */
const said = (low: number, high = low): TickPrice => {
  const [l, h] = [toPrice(low), toPrice(high)];
  return { low: l, high: h, price: (l + h) / 2n, toOpen: (long) => (long ? h : l), toClose: (long) => (long ? l : h) };
};

describe("the candles", () => {
  const c = (time: number, open: number, high: number, low: number, close: number) => ({ time, open, high, low, close });
  it("joins continuous prices without a split wick or a mixed-unit candle", () => {
    const rows = [c(0, 100, 100, 100, 100), c(60, 100, 100, 10, 10), c(120, 10, 10, 10, 10)];
    expect(joined(continuous(rows, "1m", [[90, 10]]))).toEqual([rows[0], c(120, 100, 100, 100, 100)]);
  });
  it("open where the last one closed, keep every close and lose no traded price", () => {
    // SPYx, two hours of a weekend: the first trade of the second hour was $3 above the last of the first
    const [a, b] = joined([c(0, 739.2, 739.4, 739.1, 739.3), c(3600, 742.3, 742.3, 739, 739.1)]);
    expect(a).toEqual(c(0, 739.2, 739.4, 739.1, 739.3));
    expect(b).toEqual(c(3600, 739.3, 742.3, 739, 739.1));
    // a gap down widens the candle to where it came from
    expect(joined([a, c(7200, 735, 736, 734, 735.5)])[1]).toEqual(c(7200, 739.3, 739.3, 734, 735.5));
  });
});

describe("an order before it is signed", () => {
  it("$100 at 20x is $2,000, costs $1 each way and reaches liquidation 4.4% down", () => {
    const p = plan(SPY, 100, 20, true, 737.37);
    expect([p.size, p.fee, p.hour, p.maxWin]).toEqual([2000, 1, 0.1, 500]);
    expect(p.liq).toBeLessThan(737.37);
    expect(awayStr(p.away)).toBe("4.4%");
  });
  it("a short reaches liquidation above", () => {
    const p = plan(SPY, 100, 20, false, 737.37);
    expect(p.liq).toBeGreaterThan(737.37);
    expect(awayStr(p.away)).toBe("4.4%");
  });
  it("quotes the return at the line, the Rust liquidation example and a gap", () => {
    // contracts/trade/src/test.rs: liquidation_takes_two_ticks_and_gives_back_what_is_left
    const p = plan(SPY, 100, 20, true, 700);
    expect(liquidationWords(p, true)).toBe("Liquidation ≈4.4% down · $0–$10 back");
    const held = { ...position(), opened: 0n };
    expect(worthAt(held, p.quote.line, 0).left).toBe(toUsdc(10));
    const paid = worthAt(held, toPrice(669.1), 40);
    expect(paid.past).toBe(true);
    expect(paid.left).toBeGreaterThan(toUsdc(9));
    expect(paid.left).toBeLessThan(toUsdc(10));
    expect(worthAt(held, toPrice(600), 40).left).toBe(0n);
  });
  it("scales the upper return with size on either side", () => {
    for (const long of [true, false]) for (const lev of [2, 5, 10, 20]) {
      const p = plan(SPY, 10, lev, long, 700), q = p.quote;
      const held = { ...q, long, units: unitsOf(q.size, q.entry, long), max_win: q.maxWin, opened: 0n };
      const paid = Number(worthAt(held, q.line, 0).left) / 1e7;
      expect(liquidationWords(p, long)).toContain(`${long ? "down" : "up"} · $0–$${paid} back`);
    }
  });
  it("without a price the distance is still right, and there is no liquidation price", () => {
    const p = plan(SPY, 100, 10, true);
    expect(p.liq).toBeNaN();
    expect(awayStr(p.away)).toBe(awayStr(plan(SPY, 100, 10, true, 140.15).away));
  });
  it("the distance doesn't move with a tiny stake", () => {
    expect(plan(SPY, 1, 20, true, 737.37).away).toBe(plan(SPY, 5000, 20, true, 737.37).away);
  });
  it("never rounds a distance to the safer side", () => {
    expect(awayStr(0.0449)).toBe("4.4%");
    expect(awayStr(0.043999)).toBe("4.4%");
    expect(awayStr(0.0439)).toBe("4.3%");
  });
});

describe("prices in the boxes", () => {
  const long = { long: true, take: 0, stop: 0, price: 700, liq: 669 };
  const short = { long: false, take: 0, stop: 0, price: 700, liq: 731 };
  it("empty boxes are fine", () => expect(wrongPrices(long)).toBeUndefined());
  it("each on its side", () => {
    expect(wrongPrices({ ...long, take: 720, stop: 680 })).toBeUndefined();
    expect(wrongPrices({ ...short, take: 680, stop: 720 })).toBeUndefined();
    expect(wrongPrices({ ...long, take: 690 })).toMatch(/above 700/);
    expect(wrongPrices({ ...short, take: 710 })).toMatch(/below 700/);
    expect(wrongPrices({ ...long, stop: 710 })).toMatch(/below 700/);
    expect(wrongPrices({ ...short, stop: 690 })).toMatch(/above 700/);
  });
  it("a stop loss behind the liquidation would never be reached", () => {
    expect(wrongPrices({ ...long, stop: 660 })).toMatch(/liquidated/);
    expect(wrongPrices({ ...short, stop: 740 })).toMatch(/liquidated/);
  });
  it("uses today’s entry for a crossing long, short or exact match, including exits", () => {
    for (const [buy, limit] of [[true, 9999], [false, 1], [true, 669], [false, 669]] as const) {
      const p = orderPlan(SPY, 100, 20, buy, 669, limit);
      expect(p.marketable).toBe(true);
      expect(p.liq).toBeCloseTo(669 * (buy ? 0.956 : 1.044), 4);
      expect(wrongPrices({ long: buy, price: Number(p.quote.entry) / 1e14, take: buy ? 680 : 660, stop: 0, liq: p.liq })).toBeUndefined();
    }
  });
  it("respects the opening side, spread and resting limit without predicting a fill offline", () => {
    const pair = said(669, 670);
    const spread = { spreadBps: 5 };
    for (const buy of [true, false]) {
      const price = Number(pair.toOpen(buy)) / 1e14;
      const p = orderPlan(spread, 100, 10, buy, price, price);
      expect(p.marketable).toBeFalsy();
      expect(p.quote.entry).toBe(toPrice(price));
      expect(orderPlan(spread, 100, 10, buy, price, 669.5).marketable).toBeFalsy();
      expect(orderPlan(spread, 100, 10, buy, undefined, price).marketable).toBeFalsy();
    }
    expect(orderPlan(SPY, 100, 20, true, 700, 650).liq).toBeCloseTo(621.4);
  });
});

const now = () => BigInt(Math.floor(Date.now() / 1000));
const position = (o: Partial<TradePosition> = {}): TradePosition => {
  const at = plan(SPY, 100, 20, true, 700);
  return {
    id: 1n, owner: "G", ticker: "SPY", long: true, state: TradeState.Open, put: toUsdc(100), stake: at.quote.stake, size: at.quote.size, units: unitsOf(at.quote.size, toPrice(700), true),
    leverage: 2000, entry: toPrice(700), limit: 0n, take: 0n, stop: 0n, max_win: at.quote.maxWin, tolerance_bps: 30, spread_bps: 0, asked: now(), until: 0n, closing_bps: 0,
    exits_since: 0n, opened: now(), paid: 0n, ...o,
  } as TradePosition;
};

describe("an open position", () => {
  it("starts $2 down: both fees", () => {
    const s = standing(position(), said(700));
    expect(s.result).toBeCloseTo(-2, 2);
    expect(s.health).toBeGreaterThan(0.99);
  });
  it("1% up is about $20", () => expect(standing(position(), said(707)).result).toBeCloseTo(18, 1));
  it("what came back already counts", () => expect(standing(position({ paid: toUsdc(10) }), said(700)).result).toBeCloseTo(8, 2));
  it("behind its line there is no distance left", () => {
    const s = standing(position(), said(660));
    expect([s.away, s.health]).toEqual([0, 0]);
  });
  it("with two prices it is worth the lower one, and its line is measured from the higher one", () => {
    const s = standing(position(), said(700, 707));
    expect(s.result).toBeCloseTo(-2, 2);
    expect(s.away).toBeCloseTo((707 - s.liq) / 707, 6);
  });
  it("never loses more than was put in", () => expect(standing(position(), said(100)).result).toBeGreaterThanOrEqual(-100));
});

describe("two prices, or a market that opens worse", () => {
  it("$100 at 20x on 333.00 and 333.50 costs $3.00 on top of the fees", () => {
    const two = said(333, 333.5);
    expect(worse(SPY, 100, 20, true, two).pair).toBeCloseTo((2000 * 0.5) / 333.5, 5);
    expect(worse(SPY, 100, 20, false, two).pair).toBeCloseTo((2000 * 0.5) / 333, 5);
  });
  it("costs nothing with one price, and 0.05% of the size where every position opens 0.05% worse", () => {
    expect(worse(SPY, 100, 20, true, said(333))).toEqual({ pair: 0, spread: 0 });
    const w = worse({ spreadBps: 5 }, 100, 10, true, said(392.71));
    expect([w.pair, w.spread.toFixed(4)]).toEqual([0, "0.4998"]);
  });
  // contracts/trade/src/math.rs, written out once more: the opening price, the units and what a close pays
  const up = (a: bigint, b: bigint) => (a + b - 1n) / b;
  const paid = (put: bigint, lev: bigint, long: boolean, low: bigint, high: bigint, bps: bigint) => {
    const size = put * lev, fee = up(size * 5n, 10_000n);
    const entry = long ? up(high * (10_000n + bps), 10_000n) : (low * (10_000n - bps)) / 10_000n;
    const units = long ? (size * 10n ** 21n) / entry : up(size * 10n ** 21n, entry);
    const move = long ? (units * low) / 10n ** 21n - size : size - up(units * high, 10n ** 21n);
    return { left: put - fee + move - fee, fee, entry, units, size };
  };
  it("opened and closed at once, exactly that and both fees are gone, and the position says the same", () => {
    for (const bps of [0, 5])
      for (const long of [true, false])
        for (const [stake, lev] of [[1, 2], [12.34, 7], [100, 10], [100, 20], [5000, 20]])
          for (const [low, high] of [[332.912845, 333.145], [139.93, 140.27], [738.77, 738.77]]) {
            const two = said(low, high);
            const c = paid(toUsdc(stake), BigInt(lev), long, two.low, two.high, BigInt(bps));
            const w = worse({ spreadBps: bps }, stake, lev, long, two);
            const gone = (2 * Number(c.fee)) / 1e7 + w.pair + w.spread;
            expect(Math.abs(stake - Number(c.left) / 1e7 - gone)).toBeLessThan(3e-7);
            const p = position({ long, put: toUsdc(stake), stake: toUsdc(stake) - c.fee, size: c.size, units: c.units, entry: c.entry, leverage: lev * 100, max_win: toUsdc(stake * 5), opened: now() + 60n });
            expect(Math.abs(standing(p, two).result + gone)).toBeLessThan(3e-7);
          }
  });
});

const none = { size: 0n, stake: 0n, units: 0n, max_win: 0n, size_time: 0n };
const rules = (ticker: string) => ({ ticker, max_leverage: 2000, tolerance_bps: 30, spread_bps: 0, largest_bps: 1000, total_bps: 10_000, net_bps: 5000 });
const desk = (long = none): Desk =>
  ({
    stopped: false,
    markets: { SPY: { market: rules("SPY"), book: { long, short: none }, pool: { usdc: toUsdc(100_000), locked: long.max_win, shares: toUsdc(100_000) } } },
  }) as unknown as Desk;

describe("the pool", () => {
  it("is worth what it holds while nobody trades", () => expect([poolAt(behind(desk())!, undefined, true), poolAt(behind(desk())!, undefined, false)]).toEqual([toUsdc(100_000), toUsdc(100_000)]));
  it("without a price for an open market takes no deposit, and a withdrawal counts the most traders can win", () => {
    const p = position();
    const b = behind(desk({ size: p.size, stake: p.stake, units: p.units, max_win: p.max_win, size_time: p.size * now() }))!;
    const nothing = { at: 0, reports: [] } as unknown as Tick;
    for (const tick of [undefined, nothing]) {
      expect(poolAt(b, tick, true)).toBeUndefined();
      expect(poolAt(b, tick, false)).toBe(b.pool.usdc - p.max_win);
    }
  });
  it("of one market needs that market's price alone, and takes only as much as it holds itself", () => {
    const p = position();
    const d = desk({ size: p.size, stake: p.stake, units: p.units, max_win: p.max_win, size_time: p.size * now() });
    d.markets.NVDA = { market: rules("NVDA"), book: { long: none, short: none }, pool: { usdc: toUsdc(5_000), locked: 0n, shares: toUsdc(4_000) } } as unknown as Desk["markets"][string];
    // SPY has something open and no price: its pool waits, NVDA's doesn't
    expect(poolAt(behind(d, "SPY")!, undefined, true)).toBeUndefined();
    expect(poolAt(behind(d, "NVDA")!, undefined, true)).toBe(toUsdc(5_000));
    expect(behind(d, "NVDA")!.markets.map((m) => m.market.ticker)).toEqual(["NVDA"]);
    expect(behind(d, "QQQ")).toBeUndefined();
    expect(mostStake(d, "NVDA", true, 20)).toBe(25);
  });
  it("says what you put in only when it is known for the very shares you have", () => {
    const before = { usdc: 0n, shares: 0n }, after = { usdc: toUsdc(500), shares: toUsdc(500) };
    expect(putFor(before, 0n)).toBe(0);
    expect(putFor(before, after.shares)).toBeNull(); // the shares are there, the deposit isn't yet: not "$500 earned"
    expect(putFor(after, after.shares)).toBe(500);
    expect([putFor(undefined, after.shares), putFor(after, undefined)]).toEqual([undefined, undefined]);
  });
  it("says the largest stake it takes, and nothing for a market that isn't there", () => {
    expect(mostStake(desk(), "SPY", true, 20)).toBe(500);
    expect(mostStake(desk(), "SPY", true, 2)).toBe(5_000);
    expect(mostStake(desk(), "QQQ", true, 20)).toBe(0);
  });
});

describe("the past year", () => {
  it("counts by leverage, from 2x on", () => {
    expect([daysGone("SPY", true, 20), daysGone("SPY", true, 17), daysGone("GLD", true, 20), daysGone("SPY", true, 2)]).toEqual([1, 0, 19, 0]);
    expect([daysGone("NVDA", true, 10), daysGone("NVDA", true, 20), daysGone("NVDA", true, 26), daysGone("XLM", true, 5)]).toEqual([3, 33, undefined, undefined]);
  });
});

describe("the exchange's hours", () => {
  /** New York, in winter 5 hours behind UTC. */
  const at = (day: string, time: string) => exchangeHours(Date.parse(`${day}T${time}:00-05:00`));
  it("knows the regular day, the hours around it and the short days", () => {
    expect([at("2026-12-23", "09:29"), at("2026-12-23", "09:30"), at("2026-12-23", "15:59"), at("2026-12-23", "16:00")]).toEqual(["thin", "open", "open", "thin"]);
    expect([at("2026-12-24", "12:59"), at("2026-12-24", "13:00"), at("2026-12-24", "17:00")]).toEqual(["open", "thin", "closed"]);
    expect(exchangeHours(Date.UTC(2027, 6, 6, 13, 30))).toBe("open"); // summer time
  });
  it("never calls an exchange closed that trades at night", () => {
    expect([at("2026-12-22", "20:30"), at("2026-12-22", "21:00"), at("2026-12-23", "03:00")]).toEqual(["closed", "thin", "thin"]);
    expect([at("2027-01-03", "20:59"), at("2027-01-03", "21:00")]).toEqual(["closed", "thin"]); // Sunday
  });
  it("is closed on weekends, on holidays and the night before them", () => {
    expect([at("2027-01-08", "21:00"), at("2027-01-09", "12:00"), at("2027-01-10", "12:00")]).toEqual(["closed", "closed", "closed"]);
    expect([at("2026-12-31", "15:00"), at("2026-12-31", "21:00"), at("2027-01-01", "11:00"), at("2027-01-01", "22:00")]).toEqual(["open", "closed", "closed", "closed"]);
    expect([at("2027-01-17", "22:00"), at("2027-01-18", "11:00"), at("2027-01-18", "21:00")]).toEqual(["closed", "closed", "thin"]); // a Monday
  });
  it("says when the bell rings next", () => {
    expect(nextBell(Date.parse("2026-12-31T17:00:00-05:00"))).toBe(Date.parse("2027-01-04T09:30:00-05:00"));
    expect(nextBell(Date.parse("2027-01-04T09:31:00-05:00"))).toBe(Date.parse("2027-01-04T10:00:00-05:00"));
  });
  it("names the exchange each one is listed on", () => {
    expect(["SPY", "QQQ", "GLD", "NVDA", "AAPL", "TSLA"].map(exchangeOf)).toEqual(["NYSE Arca", "Nasdaq", "NYSE Arca", "Nasdaq", "Nasdaq", "Nasdaq"]);
  });
});

describe("shares with a short against them", () => {
  // $1,000 at 0.05% in and out, and 24 hours at 0.005%
  const COSTS = 0.5 + 0.5 + 1.2;

  it("puts up the shares' worth over the leverage, never a cent too little", () => {
    expect([coverStake(1000, 5), coverStake(1000, 3), coverStake(1000, 7), coverStake(250, 20)]).toEqual([200, 333.34, 142.86, 12.5]);
  });
  it("leaves only the costs, whichever way the price goes", () => {
    for (const move of [-0.1, -0.05, 0, 0.05, 0.1]) {
      const c = covered(SPY, 1000, 5, said(690), move);
      expect(c.shares).toBeCloseTo(1000 * move, 6);
      expect(c.both).toBeCloseTo(-COSTS, 4);
      expect(c.ended).toBe(false);
    }
  });
  it("takes a rise away as well", () => {
    expect(covered(SPY, 1000, 5, said(690), 0.1).cover).toBeCloseTo(-100 - COSTS, 4);
  });
  it("returns the remainder on liquidation and nothing after a large gap", () => {
    const line = plan(SPY, 200, 5, false, 690);
    expect(covered(SPY, 1000, 5, said(690), line.away - 0.005).ended).toBe(false);
    const gone = covered(SPY, 1000, 5, said(690), line.away + 0.001);
    expect(gone.ended).toBe(true);
    expect(gone.cover).toBeGreaterThan(-200);
    // $195 adverse move plus $1 for both sides and $1.20 to hold.
    expect(gone.cover).toBeCloseTo(-195 - COSTS, 2);
    expect(covered(SPY, 1000, 20, said(690), 0.1)).toMatchObject({ cover: -50, ended: true });
    expect(covered(SPY, 1000, 20, said(690), 0.1).both).toBeCloseTo(50, 6);
  });
  it("counts a market's own spread, and two prices where only two exchanges agree", () => {
    expect(covered({ spreadBps: 5 }, 1000, 5, said(400), -0.05).both).toBeCloseTo(-COSTS - 0.5, 1);
    expect(covered(SPY, 1000, 5, said(400, 400.4), 0).both).toBeCloseTo(-COSTS - 1, 1);
  });
  it("is what the contract would pay, to the last unit, for the same order", () => {
    // the ticket shows `plan` and `worse` for a short of the same stake: at no move both have to agree with the table
    const pair = said(400, 400.4), p = plan(SPY, 200, 5, false, 400), w = worse(SPY, 200, 5, false, pair);
    expect(covered(SPY, 1000, 5, pair, 0).cover).toBeCloseTo(-(2 * p.fee + w.pair + p.hour * 24), 5);
  });
});
