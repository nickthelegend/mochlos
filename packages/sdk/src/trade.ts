/**
 * Mochlos Trade: up to 50x on ETFs, stocks and metals. Three things live here:
 * - the arithmetic of a position, the same as in contracts/trade/src/math.rs, for the numbers a page shows before anything is sent;
 * - the reporters' signed ticks, as our server hands them out;
 * - the calls of the contract.
 *
 * Money has 7 decimals, prices 14, leverage is in hundredths (5000 = 50x), times are unix seconds. All of it is bigint until it
 * is shown.
 */
import { Address, nativeToScVal, type rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { goodForBothEndings } from "./both-endings.js";
import { ContractHandle, type Sent, type Signer } from "./chain.js";
import { TRADE_ERRORS } from "./errors.js";
import { goodForNextNumbers } from "./next-numbers.js";
import type { MochlosNetwork } from "./network.js";
import { rpcServer } from "./read.js";

// ------------------------------------------------------------------ what the contract keeps

export enum TradeState {
  /** Asked for: fills at the first tick after `asked`. */
  Waiting = 0,
  /** A limit order whose price hasn't come. */
  Resting = 1,
  Open = 2,
  Closed = 3,
  Liquidated = 4,
  /** Never opened: the stake went back in full. */
  Back = 5,
}

/** Why a position ended, or why an order or a request to the pool came back. */
export enum TradeWhy {
  Running = 0,
  /** The price was worse than the order's limit, or the pool's worse than what was asked for at least. */
  Limit = 1,
  /** No good tick came in time, or the limit order ran out. */
  NoTick = 2,
  /** The pool has no room for it. */
  Full = 3,
  /** The price was already past its take profit or stop loss. */
  Exits = 4,
  Cancelled = 5,
  /** Its owner closed it. */
  Asked = 6,
  Take = 7,
  Stop = 8,
  /** It won the most it can. */
  MaxWin = 9,
  Line = 10,
  /** It was asked to be closed and there was no price for more than 7 days: the stake went back as it was, without profit, loss or fees. */
  Refund = 11,
  /** New positions were stopped, or its leverage isn't allowed any more, before it opened. */
  Stopped = 12,
  /** That USDC is locked behind open positions, so it can't leave the pool now. */
  Locked = 13,
}

export interface TradePosition {
  id: bigint;
  owner: string;
  ticker: string;
  long: boolean;
  state: TradeState;
  why: TradeWhy;
  /** As ordered, in hundredths. */
  leverage: number;
  /** All USDC its owner put in. */
  put: bigint;
  /** What stands behind it now: `put` without the opening fee and without the parts that were closed. */
  stake: bigint;
  /** USD at the opening price. */
  size: bigint;
  /** `size` divided by `entry`, with 14 decimals. */
  units: bigint;
  /** 0 until it is open. */
  entry: bigint;
  /** The worst opening price its owner accepts, 0 for any. */
  limit: bigint;
  /** 0 for none. */
  take: bigint;
  stop: bigint;
  /** The most it can win; locked in the pool. */
  max_win: bigint;
  /** Both as the market had them when this was ordered. */
  tolerance_bps: number;
  spread_bps: number;
  /** Time of the ledger that took the last request, to open or to close. */
  asked: bigint;
  /** A limit order waits until then. 0 for a market order. */
  until: bigint;
  /** The share that is asked to be closed. 0: none. */
  closing_bps: number;
  /** Time of the first request of the close that is still waiting. 0: none. */
  close_since: bigint;
  exits_since: bigint;
  /** Time of the tick it opened at. */
  opened: bigint;
  /** Price and time of the last tick that closed it or a part of it. */
  exit: bigint;
  ended: bigint;
  /** All USDC that went to its owner. */
  paid: bigint;
  /** All fees it paid. */
  fees: bigint;
}

/** Whose signatures make a price. Others count a day after they were announced, at the earliest (`from`, 0 for none). */
export interface TradeKeys {
  now: { name: string; key: Uint8Array }[];
  next: { name: string; key: Uint8Array }[];
  from: bigint;
}

/** What one ticker allows. Changes count for new orders only. */
export interface TradeMarket {
  ticker: string;
  /** Hundredths: 5000 is 50x. 0: no new positions. */
  max_leverage: number;
  tolerance_bps: number;
  /** How much worse than the tick a position opens. Closing has none. */
  spread_bps: number;
  /** Shares of the pool, 10000 = as large as the pool: one position, all of this ticker, longs minus shorts. */
  largest_bps: number;
  total_bps: number;
  net_bps: number;
  /** Where every ticker has its own pool: the three shares count of no more than this many USDC, however large the pool gets. */
  counted?: bigint;
}

export interface TradeSide {
  size: bigint;
  units: bigint;
  stake: bigint;
  max_win: bigint;
  size_time: bigint;
}
export interface TradeBook {
  long: TradeSide;
  short: TradeSide;
}

/** A request to the pool that waits for its tick, `firstTick(asked)`. A deposit has `usdc`, a withdrawal `shares`; the other one is 0. */
export interface TradeAsk {
  asked: bigint;
  usdc: bigint;
  shares: bigint;
  /** The fewest shares for the USDC, or the least USDC for the shares. Else everything goes back. */
  least: bigint;
}

/** What every pool keeps, the one of a ticker and the one of all tickers. */
export interface PoolMoney {
  /** The pool's own money: it pays winners and keeps what losers lose. */
  usdc: bigint;
  /** The part of it that open positions could win. */
  locked: bigint;
  shares: bigint;
  stakes: bigint;
  /** Orders that aren't filled and deposits that aren't settled yet. */
  waiting: bigint;
}
/** One pool for all tickers. */
export interface TradePool extends PoolMoney {
  owed: bigint;
  /** The admin stopped new positions. Closing always works. */
  stopped: boolean;
}
/** The pool of one ticker, the other side of its positions and of no others. */
export interface TickerPool extends PoolMoney {
  /** All fees that came into it so far, less what went to those who brought the ticks. They are in `usdc` already. */
  fees: bigint;
}
/** What somebody has in one ticker's pool. */
export interface MyPool {
  ticker: string;
  shares: bigint;
  /** Time of their last deposit. */
  since: bigint;
  ask?: TradeAsk;
}

// ------------------------------------------------------------------ the rules, as in contracts/trade/src/math.rs

export const TRADE = {
  /** Seconds between two ticks. */
  tick: 10,
  lead: 2,
  /** How long after its tick a request can be filled. */
  window: 30,
  /** Oldest tick for exits and liquidations. */
  fresh: 30,
  /** A tick without one of its reports counts only this many seconds later; until then all of them have to be there. */
  allThree: 15,
  /** Opening and closing, each: 0.05% of the size. */
  feeBps: 5n,
  /** Holding: 0.005% of the size per hour. */
  hourPpm: 50n,
  /** Past the line: 0.5% of the size or less is left. */
  lineBps: 50n,
  minStake: 10_000_000n,
  maxStake: 1_000_000_000_000n,
  minLeverage: 200,
  /** Positions and orders per trader. */
  most: 10,
  /** How long a limit order waits. */
  rest: 7 * 86_400,
  /** A close that has waited this long takes prices up to `wideBps` apart. Nothing else does. */
  wideAfter: 600,
  wideBps: 100,
  /** A close without any price for so long, and for one more request after that, gets its stake back as it is. */
  refundAfter: 7 * 86_400,
  /** A take profit on the wrong side pays at the worst so much less than the tick. */
  takeBps: 25n,
  /** New positions lock this much of their pool at the most. */
  lockBps: 7_500n,
  /** Pool shares stay so many seconds after a deposit, and this much stays with the others when they leave. */
  lpWait: 3_600,
  leavingBps: 10n,
} as const;

const BPS = 10_000n;
const SCALE = 10n ** 21n;

export const divFloor = (a: bigint, b: bigint, c: bigint) => {
  const r = a * b;
  return r >= 0n || r % c === 0n ? r / c : r / c - 1n;
};
export const divCeil = (a: bigint, b: bigint, c: bigint) => -divFloor(-a, b, c);
const least = (a: bigint, b: bigint) => (a < b ? a : b);
const most = (a: bigint, b: bigint) => (a > b ? a : b);

/** The only tick a request can fill at, from the time of the ledger that took it. */
export const firstTick = (asked: number) => (Math.floor((asked + TRADE.lead) / TRADE.tick) + 1) * TRADE.tick;

export const sizeOf = (stake: bigint, leverage: number) => divFloor(stake, BigInt(leverage), 100n);
export const tradeFee = (size: bigint) => divCeil(size, TRADE.feeBps, BPS);
export const holdFee = (size: bigint, seconds: number) => divCeil(size, TRADE.hourPpm * BigInt(Math.floor(seconds)), 3_600_000_000n);
export const maxWin = (stake: bigint, size: bigint) => least(stake * 5n, size / 2n);
/** The price a position opens at: the tick's, made worse by the spread. */
export const entryAt = (price: bigint, long: boolean, spreadBps: number) => (long ? divCeil(price, BPS + BigInt(spreadBps), BPS) : divFloor(price, BPS - BigInt(spreadBps), BPS));
export const unitsOf = (size: bigint, entry: bigint, long: boolean) => (long ? divFloor : divCeil)(size, SCALE, entry);
export const profitAt = (long: boolean, size: bigint, units: bigint, price: bigint) => (long ? divFloor(units, price, SCALE) - size : size - divCeil(units, price, SCALE));

type Held = Pick<TradePosition, "long" | "stake" | "size" | "units" | "entry" | "max_win" | "opened">;

export interface PositionWorth {
  /** Of the move alone, capped at the most it can win. */
  profit: bigint;
  /** Owed if it closed now: closing, and the hours it was held. */
  fees: bigint;
  /** What its owner would get. Never below zero. */
  left: bigint;
  /** 0.5% of its size or less is left. */
  past: boolean;
}

/** What an open position is worth at a price and a time. */
export function worthAt(p: Held, price: bigint, at: number): PositionWorth {
  const top = p.entry * 10n;
  const profit = least(profitAt(p.long, p.size, p.units, least(price, top)), p.max_win);
  const fees = tradeFee(p.size) + holdFee(p.size, Math.max(0, at - Number(p.opened)));
  const left = p.stake + profit - fees;
  return { profit, fees, left: left > 0n ? left : 0n, past: left * BPS <= p.size * TRADE.lineBps };
}

/** The price at which it can be liquidated, with the fees of that time. 0: a long that can't be. */
export function lineOf(p: Held, at: number): bigint {
  const past = (price: bigint) => worthAt(p, price, at).past;
  // past the line is one side of a single price: halve the distance until it is found
  let [safe, gone] = p.long ? [p.entry, 0n] : [p.entry, p.entry * 3n];
  if (past(safe)) return safe;
  if (!past(gone)) return 0n;
  while ((safe > gone ? safe - gone : gone - safe) > 1n) {
    const mid = (safe + gone) / 2n;
    if (past(mid)) gone = mid;
    else safe = mid;
  }
  return gone;
}

export interface TradeQuote {
  size: bigint;
  /** Taken from the stake when it opens. The same again when it closes. */
  fee: bigint;
  perHour: bigint;
  /** If it opened at `price`: the opening price with the spread, and the line. */
  entry: bigint;
  line: bigint;
  maxWin: bigint;
  /** What stands behind it after the opening fee. */
  stake: bigint;
}

/** What an order comes to if the next tick is `price`. */
export function quoteTrade(o: { stake: bigint; leverage: number; long: boolean; price: bigint; spreadBps: number }): TradeQuote {
  const size = sizeOf(o.stake, o.leverage), fee = tradeFee(size), entry = entryAt(o.price, o.long, o.spreadBps);
  const held: Held = { long: o.long, stake: o.stake - fee, size, units: unitsOf(size, entry, o.long), entry, max_win: maxWin(o.stake, size), opened: 0n };
  return { size, fee, perHour: holdFee(size, 3600), entry, line: lineOf(held, 0), maxWin: held.max_win, stake: held.stake };
}

/** What a take profit pays when the tick is `price` for this trader: its own price, but never more than 0.25% less than the tick. */
export function takeAt(p: Pick<TradePosition, "long" | "take">, price: bigint): bigint {
  const slack = divFloor(price, TRADE.takeBps, BPS);
  return p.long ? most(p.take, price - slack) : least(p.take, price + slack);
}

/**
 * What the pool is worth at a tick, as `settle_ask` counts it: without what traders have won so far, with what they have lost.
 * For a deposit at the prices that make it dearer, for a withdrawal at those that make it cheaper; a ticker without a price
 * counts for a withdrawal as if every position on it won all it can. Undefined: a deposit without a price for something open.
 * `markets` are those whose other side it is: all of them for the one pool, its own for a ticker's.
 */
export function poolWorth(pool: PoolMoney, markets: { market: TradeMarket; book: TradeBook }[], tick: Tick | undefined, now: number, deposit: boolean): bigint | undefined {
  let worth = pool.usdc;
  for (const { market, book } of markets) {
    const price = tick && priceIn(tick, market.ticker, TRADE.wideBps);
    for (const [long, s] of [[true, book.long], [false, book.short]] as const) {
      if (s.size === 0n) continue;
      if (price) worth -= least(most(profitAt(long, s.size, s.units, deposit ? price.toClose(long) : price.toOpen(long)), -s.stake), s.max_win);
      else if (deposit) return undefined;
      else worth -= s.max_win;
      if (deposit) worth += most(divCeil(s.size * BigInt(Math.floor(now)) - s.size_time, TRADE.hourPpm, 3_600_000_000n), 0n);
    }
  }
  return most(worth, 0n);
}
/** Shares for a deposit, and USDC for shares, at such a worth. The first deposit leaves one share to nobody. */
export const sharesFor = (usdc: bigint, pool: PoolMoney, worth: bigint) => (pool.shares === 0n ? usdc - 10_000_000n : divFloor(usdc, pool.shares, most(worth, 1n)));
export const usdcFor = (shares: bigint, pool: PoolMoney, worth: bigint) => (pool.shares === 0n ? 0n : divFloor(divFloor(shares, worth, pool.shares), BPS - TRADE.leavingBps, BPS));

/**
 * The least USDC to ask for when shares are taken out: what they are worth at this tick, minus `slackBps`. It throws when
 * something open has no price, because then that worth is a guess.
 */
export function leastOut(shares: bigint, pool: PoolMoney, markets: { market: TradeMarket; book: TradeBook }[], tick: Tick | undefined, now: number, slackBps = 100): bigint {
  const blind = markets.find((m) => m.book.long.size + m.book.short.size > 0n && !(tick && priceIn(tick, m.market.ticker, TRADE.wideBps)));
  if (blind) throw new Error(`There is no price for ${blind.market.ticker} right now, so nobody can say what your shares are worth. Try again in a moment.`);
  return divFloor(usdcFor(shares, pool, poolWorth(pool, markets, tick, now, false)!), BPS - BigInt(slackBps), BPS);
}

/** What a missed withdrawal pays now if its owner takes it as it is: everything open counts as if it won the most it can. */
export const lowestOut = (shares: bigint, pool: PoolMoney, markets: { market: TradeMarket; book: TradeBook }[]) => usdcFor(shares, pool, poolWorth(pool, markets, undefined, 0, false)!);

/** A market's shares of its pool, which counts up to `counted`. */
const partOf = (pool: PoolMoney, m: TradeMarket) => (bps: number) => (least(pool.usdc, m.counted ?? pool.usdc) * BigInt(bps)) / BPS;

export type NoRoom = "largest" | "total" | "net" | "locked";
/** Why the pool can't take this order now; undefined when it can. `mostNow` says what it would take. */
export function poolRoom(pool: PoolMoney, m: TradeMarket, b: TradeBook, o: { size: bigint; long: boolean; maxWin: bigint }): NoRoom | undefined {
  const part = partOf(pool, m);
  const net = b.long.size - b.short.size, after = net + (o.long ? o.size : -o.size);
  const abs = (x: bigint) => (x < 0n ? -x : x);
  if (o.size > part(m.largest_bps)) return "largest";
  if (b.long.size + b.short.size + o.size > part(m.total_bps)) return "total";
  // over the limit only what brings longs and shorts closer together, without turning them around
  if (abs(after) > part(m.net_bps) && !(o.size <= abs(net) && abs(after) < abs(net))) return "net";
  if ((pool.locked + o.maxWin) * BPS > pool.usdc * TRADE.lockBps) return "locked";
  return undefined;
}

/**
 * The largest stake the pool takes on this side at this leverage right now, 0 when it is less than 1 USDC, and which limit says so
 * (undefined: only the most one order may have). For a ticket, before anything is signed: "SPY is full on the long side. Short is
 * open." Orders of others that still wait aren't in it, so the order can come back in full all the same.
 */
export function mostNow(pool: PoolMoney, m: TradeMarket, b: TradeBook, long: boolean, leverage: number): { stake: bigint; size: bigint; why?: NoRoom } {
  const part = partOf(pool, m), lev = BigInt(leverage), free = most(divFloor(pool.usdc, TRADE.lockBps, BPS) - pool.locked, 0n);
  const side = long ? b.long.size - b.short.size : b.short.size - b.long.size;
  // the most to win is five stakes or half the size, whichever is less
  const byStake = (stake: bigint) => (stake * lev) / 100n;
  const limits: [NoRoom | undefined, bigint][] = [
    ["largest", part(m.largest_bps)],
    ["total", part(m.total_bps) - b.long.size - b.short.size],
    ["net", part(m.net_bps) - side],
    ["locked", most(byStake(free / 5n), free * 2n)],
    [undefined, byStake(TRADE.maxStake)],
  ];
  const [why, size] = limits.reduce((a, x) => (x[1] < a[1] ? x : a));
  const stake = size > 0n ? (size * 100n) / lev : 0n;
  return stake < TRADE.minStake ? { stake: 0n, size: 0n, why } : { stake, size: sizeOf(stake, leverage), why };
}

// ------------------------------------------------------------------ the hedge of somebody who is in a ticker's pool

/** At 5x a hedge is liquidated when the price moves about 19% against it, and wins up to a move of 50%. */
const HEDGE_LEVERAGE = 500;

export interface Exposure {
  /** What they have of the pool is long (above 0) or short so much, in USD at this price: the other side of their part of the traders. */
  pool: bigint;
  /** Their own open positions on the same ticker. */
  own: bigint;
  /** Both together. When the price rises 1% they win 1% of this, or lose it if it is below 0. */
  all: bigint;
}

export type Hedge = { now: Exposure } & (
  | { do: "open"; long: boolean; stake: bigint; leverage: number; size: bigint; /** Less than it takes: no more fits into the pool now, for this reason. */ part?: NoRoom | "stake"; /** What is left open after it. */ left: bigint }
  /** A position of theirs is on the wrong side now, or too large. */
  | { do: "close"; id: bigint; shareBps: number; size: bigint; left: bigint }
  /** nothing: no exposure, or less than the smallest position. waiting: an order or a close of theirs is on its way. alone: almost all of the
   * pool is theirs, so a position in it would be against themselves. full: no more fits into the pool. */
  | { do: "none"; why: "nothing" | "waiting" | "alone" | "full" }
);

/**
 * What the traders of a ticker do to somebody in its pool right now, and the one order that cancels it.
 *
 * With a part f of the pool they are the other side of a part f of all longs and shorts. A hedge is a position in the same pool, so
 * they are the other side of a part f of that too: it takes f / (1 - f) of the traders' net and not f. It holds for what is open now.
 * Every position that opens, closes or is liquidated after it changes the sum, and then this says what is missing or too much.
 *
 * `own` are their orders and positions, on any ticker. It counts in units, which don't depend on the price.
 */
export function hedgeOf(o: { shares: bigint; pool: PoolMoney; market: TradeMarket; book: TradeBook; own: TradePosition[]; price: TickPrice }): Hedge {
  const { shares, pool, market, book } = o, abs = (x: bigint) => (x < 0n ? -x : x);
  const mine = o.own.filter((p) => p.ticker === market.ticker);
  const open = mine.filter((p) => p.state === TradeState.Open), signed = (p: TradePosition) => (p.long ? p.units : -p.units);
  const own = open.reduce((a, p) => a + signed(p), 0n), net = book.long.units - book.short.units;
  const usd = (units: bigint) => divFloor(units, o.price.price, SCALE);
  const fromPool = pool.shares ? -divFloor(shares, net, pool.shares) : 0n, all = fromPool + own;
  const now: Exposure = { pool: usd(fromPool), own: usd(own), all: usd(all) };
  if (mine.some((p) => p.state === TradeState.Waiting || (p.state === TradeState.Open && p.closing_bps > 0))) return { now, do: "none", why: "waiting" };
  // less than the smallest position is nothing
  const smallest = sizeOf(TRADE.minStake, TRADE.minLeverage);
  if (abs(now.all) < smallest) return { now, do: "none", why: "nothing" };
  const others = pool.shares - shares;
  if (others * 10n < pool.shares) return { now, do: "none", why: "alone" };
  // above 0: this many units to buy
  const units = -divFloor(all, pool.shares, others), left = (done: bigint) => usd(all + divFloor(done, others, pool.shares));
  // what they have on the other side goes first: closing is cheaper than one more position, and takes no room
  const wrong = open.filter((p) => signed(p) > 0n !== units > 0n).sort((a, b) => (a.units > b.units ? -1 : 1))[0];
  if (wrong) {
    const shareBps = Number(least((abs(units) * BPS + wrong.units / 2n) / wrong.units, BPS));
    if (shareBps === 0) return { now, do: "none", why: "nothing" };
    const closed = (wrong.units * BigInt(shareBps)) / BPS;
    return { now, do: "close", id: wrong.id, shareBps, size: (wrong.size * BigInt(shareBps)) / BPS, left: left(wrong.long ? -closed : closed) };
  }
  const long = units > 0n, at = entryAt(o.price.toOpen(long), long, market.spread_bps), want = divFloor(abs(units), at, SCALE);
  // a small one at 2x, so that its stake is at least the smallest there is
  const leverage = want < sizeOf(TRADE.minStake, HEDGE_LEVERAGE) ? TRADE.minLeverage : Math.min(HEDGE_LEVERAGE, market.max_leverage);
  const most_ = mostNow(pool, market, book, long, leverage), need = divCeil(want, 100n, BigInt(leverage));
  if (most_.stake === 0n) return { now, do: "none", why: "full" };
  const stake = most(least(need, most_.stake), TRADE.minStake), size = sizeOf(stake, leverage), got = unitsOf(size, at, long);
  return { now, do: "open", long, stake, leverage, size, ...(most_.stake < need && { part: most_.why ?? ("stake" as const) }), left: left(long ? got : -got) };
}

// ------------------------------------------------------------------ ticks

export interface TickReport {
  by: string;
  /** Prices with 14 decimals. A ticker its exchange had no good price for is left out. */
  prices: Record<string, bigint>;
  /** 64 bytes, hex. */
  sig: string;
}
/** Unsigned display information. The signatures cover the continuous prices themselves. */
export type ShareStatus = Record<string, { factor: number; pausedSince?: number; reason?: string; effective?: number; changes?: [number, number][] }>;
export interface Tick {
  shares?: ShareStatus;
  /** Unix seconds, a multiple of 10. */
  at: number;
  reports: TickReport[];
}

/** The JSON of our server: prices are texts. */
export interface TickJson {
  shares?: ShareStatus;
  at: number;
  reports: { by: string; prices: Record<string, string>; sig: string }[];
}
export const tickFrom = (j: TickJson): Tick => ({
  at: j.at,
  shares: j.shares,
  reports: j.reports.map((r) => ({ by: r.by, sig: r.sig, prices: Object.fromEntries(Object.entries(r.prices).map(([t, p]) => [t, BigInt(p)])) })),
});

const near = (a: bigint, b: bigint, bps: number) => (a > b ? a - b : b - a) * BPS <= least(a, b) * BigInt(bps);

/** Display history uses the tolerance in markets.ts. Never submitted with an order. */
export const HISTORY_BPS = 25;
export const HISTORY_SECONDS = 6 * 3600;
export type Median = [at: number, usd: number];
export interface TickHistory {
  tolerance: number;
  prices: Record<string, Median[]>;
}

export interface TickPrice {
  /** The same where three exchanges agree. Where only two do, a trade gets the one that is worse for whoever asked. */
  low: bigint;
  high: bigint;
  /** The middle, to show and to draw. */
  price: bigint;
  /** What a trade gets. */
  toOpen(long: boolean): bigint;
  toClose(long: boolean): bigint;
}

/** Whether all reporters signed it, each with what its exchange had. Two exchanges are enough for a price, but the contract wants the others' words too until 15 s after the tick. */
const whole = (t: Tick) => t.reports.length >= 3;

/** What the reports agree on for one ticker. Undefined: no good price, so no order either. At most three exchanges are read for a ticker; more prices than that are none. */
export function priceIn(tick: Tick, ticker: string, toleranceBps: number): TickPrice | undefined {
  const said = tick.reports.flatMap((r) => (r.prices[ticker] === undefined ? [] : [r.prices[ticker]])).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const pair = (low: bigint, high: bigint): TickPrice => ({ low, high, price: low + (high - low) / 2n, toOpen: (long) => (long ? high : low), toClose: (long) => (long ? low : high) });
  const [a, b, c] = said;
  if (a === undefined || b === undefined || said.length > 3) return undefined;
  if (c === undefined) return near(a, b, toleranceBps) ? pair(a, b) : undefined;
  const lower = near(a, b, toleranceBps), upper = near(b, c, toleranceBps);
  if (lower && upper) return pair(b, b);
  return lower ? pair(a, b) : upper ? pair(b, c) : undefined;
}

/** Our server's ticks: the reporters' own signed words, which the contract checks. Nobody has to trust the server for a price. */
export class Ticks {
  constructor(readonly url: string) {}
  private async get(path: string): Promise<Tick | undefined> {
    const r = await fetch(`${this.url}/${path}`, { signal: AbortSignal.timeout(5_000) });
    if (r.status === 404 || r.status === 503) return undefined;
    if (!r.ok) throw new Error(`the tick server said HTTP ${r.status}`);
    return tickFrom((await r.json()) as TickJson);
  }
  /** The newest tick, undefined when there was none in the last 30 s. */
  latest() {
    return this.get("latest");
  }
  /** Exactly this tick, kept for ten minutes. Undefined when there was none, or not yet. */
  at(at: number) {
    return this.get(String(at));
  }
  /** Every tick as it comes. Returns a function that ends it. Browsers only. */
  stream(on: (t: Tick) => void, trouble?: () => void): () => void {
    const s = new EventSource(`${this.url}/stream`);
    s.addEventListener("tick", (e) => on(tickFrom(JSON.parse((e as MessageEvent<string>).data) as TickJson)));
    s.addEventListener("error", () => trouble?.());
    return () => s.close();
  }
}

// ------------------------------------------------------------------ what there is to do

export type TradeJob =
  | { do: "fill" | "trigger"; tick: Tick }
  | { do: "liquidate"; first: Tick; second: Tick }
  | { do: "cancel" | "ask again" | "refund" };

/** The contract goes by its ledger's time, which may be a little behind. */
const LEDGERS = 10;

/**
 * What anybody could do for a position right now, by the contract's rules; undefined: nothing. Our keeper asks this at every
 * tick, and a page can do the same when our keeper is silent. `ticks` are the last ones, in any order.
 */
export function tradeJob(p: TradePosition, ticks: Tick[], now: number): TradeJob | undefined {
  // fewer reports are for when one stays away for good; our server always has all of them
  // A pause discards earlier candidates, including a liquidation pair straddling the gap.
  const barrier = ticks.reduce((at, t) => t.shares?.[p.ticker]?.pausedSince !== undefined ? Math.max(at, t.at) : at, -1);
  const good = ticks.filter((t) => t.at > barrier && whole(t)).sort((a, b) => b.at - a.at);
  const price = (t: Tick, bps = p.tolerance_bps) => priceIn(t, p.ticker, bps);
  const fresh = good.filter((t) => t.at + TRADE.fresh >= now);
  const first = firstTick(Number(p.asked)), missed = now > first + TRADE.window, until = Number(p.until);
  const closing = p.state === TradeState.Open && p.closing_bps > 0;
  if (p.state === TradeState.Waiting || closing) {
    const since = Number(p.close_since), found = (t: Tick | undefined) => t && price(t, closing && t.at >= since + TRADE.wideAfter ? Math.max(p.tolerance_bps, TRADE.wideBps) : undefined);
    if (!missed) {
      const tick = good.find((t) => t.at === first);
      if (tick && found(tick)) return { do: "fill", tick };
      // a position that closes whole can end no other way until then
      if (!closing || p.closing_bps === 10_000) return undefined;
    } else if (!closing) return { do: now > until ? "cancel" : "ask again" };
    // asking again only helps when there are prices again; or after seven days, because then that request counts for the refund
    else if (found(fresh[0])) return { do: "ask again" };
    else if (now >= since + TRADE.refundAfter + LEDGERS) return { do: Number(p.asked) < since + TRADE.refundAfter ? "ask again" : "refund" };
  }
  if (p.state === TradeState.Resting) {
    if (now > until) return { do: "cancel" };
    // only the newest: it opens at the one after it
    const tick = fresh[0], at = tick && tick.at >= first ? price(tick) : undefined, entry = at && entryAt(at.toOpen(p.long), p.long, p.spread_bps);
    return tick && entry && (p.long ? entry <= p.limit : entry >= p.limit) ? { do: "fill", tick } : undefined;
  }
  if (p.state !== TradeState.Open) return undefined;
  const since = p.exits_since ? firstTick(Number(p.exits_since)) : 0;
  const after = good.filter((t) => t.at > Number(p.opened));
  // the first tick that reached it
  const out = after.findLast((t) => {
    const at = t.at >= since && t.at + TRADE.fresh >= now ? price(t) : undefined;
    if (!at) return false;
    const worse = at.toClose(p.long), better = at.toOpen(p.long);
    const reached = (level: bigint, price: bigint, up: boolean) => level > 0n && (up ? price >= level : price <= level);
    return reached(p.take, worse, p.long) || reached(p.stop, better, !p.long) || worthAt(p, worse, t.at).profit >= p.max_win;
  });
  if (out) return { do: "trigger", tick: out };
  const gone = after.filter((t) => {
    const at = price(t);
    return at !== undefined && worthAt(p, at.toOpen(p.long), t.at).past;
  });
  const second = gone.find((t) => t.at + TRADE.fresh >= now), before = second && gone.find((t) => second.at - t.at >= 10 && second.at - t.at <= 60);
  return second && before && { do: "liquidate", first: before, second };
}

/** Whether a request's tick can't settle it any more. */
export const askMissed = (a: TradeAsk, now: number) => now > firstTick(Number(a.asked)) + TRADE.window;

/**
 * The same for a request to the pool: the tick to settle it with, or none once that can't come any more. `open` are the tickers
 * with anything open.
 *
 * Undefined also for a withdrawal in which something open has no price: it would pay the lowest value there is, so the contract
 * wants its owner's word for it. They choose: ask again (`askWithdraw`), or take it (`settleAsk`, `lowestOut` says how much).
 */
export function askJob(a: TradeAsk, open: string[], ticks: Tick[], now: number): { do: "settle"; tick?: Tick } | undefined {
  // a missed deposit goes back, and without anything open nothing needs a price
  if (askMissed(a, now)) return a.usdc > 0n || !open.length ? { do: "settle" } : undefined;
  const tick = ticks.find((t) => t.at === firstTick(Number(a.asked)) && whole(t));
  return tick && open.every((t) => priceIn(tick, t, TRADE.wideBps)) ? { do: "settle", tick } : undefined;
}

// ------------------------------------------------------------------ the contract

export interface TradeOrder {
  ticker: string;
  long: boolean;
  /** USDC, 7 decimals. */
  stake: bigint;
  /** Hundredths: 5000 = 50x. */
  leverage: number;
  /** The worst opening price accepted, 14 decimals. 0 or left out: any. A limit order (`rest`) needs one. */
  limit?: bigint;
  /** Wait up to 7 days for `limit`. */
  rest?: boolean;
  take?: bigint;
  stop?: bigint;
}

/** A tick as an argument of the contract. */
export const tickArg = (t: Tick) => ({
  at: BigInt(t.at),
  reports: t.reports.map((r) => ({ by: r.by, prices: new Map(Object.entries(r.prices).sort(([a], [b]) => (a < b ? -1 : 1))), sig: Buffer.from(r.sig, "hex") })),
});

const orderArgs = (trader: string, o: TradeOrder) => ({ trader, ticker: o.ticker, long: o.long, stake: o.stake, leverage: o.leverage, limit: o.limit ?? 0n, rest: o.rest ?? false, take: o.take ?? 0n, stop: o.stop ?? 0n });

/** Whoever wants out goes before new orders when a ledger is full, for 0.001 XLM at the most. */
export const tradeBid = (call: string) => (call === "open" ? 100n : 10_000n);

/** The tick server of a Trade contract. Ticks are signed for one contract, so the first version and the one with many pools have their own. */
export function ticksOf(net: MochlosNetwork, trade?: string): string | undefined {
  const d = net.d as Record<string, string | undefined>;
  return trade && trade === d.trade_v1 ? d.ticks_v1 : trade && trade === d.trade_pools ? d.ticks_pools : d.ticks;
}

/** A ticker with what is open on it, and the pool that is the other side: its own, or the one of all tickers. */
export interface DeskMarket<P extends PoolMoney = PoolMoney> {
  market: TradeMarket;
  book: TradeBook;
  pool: P;
}
/** Who asked something of a pool. Without a ticker: of the one pool there is. */
export interface Asker {
  lp: string;
  ticker?: string;
}

/** What a trader and a keeper do, the same whether there is one pool or many. */
export abstract class TradeCalls {
  protected constructor(readonly h: ContractHandle) {
    h.bid = tradeBid;
  }
  /** All tickers, each with its pool. */
  abstract desk(): Promise<DeskMarket[]>;
  /** The admin stopped new positions. Closing always works. */
  abstract stopped(): Promise<boolean>;
  abstract askOf(who: Asker): Promise<TradeAsk | undefined>;
  abstract settleOf(who: Asker, tick?: Tick): Promise<Sent<bigint>>;

  // -------- the trader
  /** Takes the stake and asks. It opens at the first tick after the ledger that took it: `firstTick(position.asked)`. */
  open(trader: string, o: TradeOrder): Promise<Sent<bigint>> {
    return this.h.write("open", orderArgs(trader, o), this.whateverNumber);
  }
  openCost(trader: string, o: TradeOrder) {
    return this.h.cost("open", orderArgs(trader, o), this.whateverNumber);
  }
  private whateverNumber = (sim: rpc.Api.SimulateTransactionSuccessResponse) => goodForNextNumbers(this.h.contractId, "Position", scValToNative(sim.result!.retval) as bigint, sim);
  /** Asks to close all of it (10000) or a part. It closes at the first tick after the ledger that took this. */
  close(id: bigint, shareBps = 10_000): Promise<Sent<void>> {
    return this.h.write("close", { id, share_bps: shareBps });
  }
  /** Gives an order's stake back: a limit order at once by its owner, any other after its tick didn't come. */
  async cancel(id: bigint): Promise<Sent<void>> {
    return this.pays("cancel", id, { id });
  }
  add(id: bigint, usdc: bigint): Promise<Sent<void>> {
    return this.h.write("add", { id, usdc });
  }
  /** New take profit and stop loss, 0 for none. */
  exits(id: bigint, take: bigint, stop: bigint): Promise<Sent<void>> {
    return this.h.write("exits", { id, take, stop });
  }

  // -------- anybody; `to` gets the small reward
  /** Opens or closes what was asked for, at its tick. */
  fill(id: bigint, tick: Tick, to: string): Promise<Sent<TradeState>> {
    return this.pays("fill", id, { id, tick: tickArg(tick), to });
  }
  /** Its tick never came: a close is asked for again, a limit order goes back to waiting for its price. */
  askAgain(id: bigint): Promise<Sent<void>> {
    return this.h.write("ask_again", { id });
  }
  /** Take profit, stop loss or the most it can win was reached. */
  trigger(id: bigint, tick: Tick, to: string): Promise<Sent<TradeWhy>> {
    return this.pays("trigger", id, { id, tick: tickArg(tick), to });
  }
  /** Two ticks 10 to 60 s apart, both past the line. */
  liquidate(id: bigint, first: Tick, second: Tick, to: string): Promise<Sent<bigint>> {
    return this.pays("liquidate", id, { id, first: tickArg(first), second: tickArg(second), to });
  }
  /** An owner who can't receive USDC is owed it instead: the transaction has to be good for both. */
  private async pays<T>(name: string, id: bigint, args: object): Promise<Sent<T>> {
    const { owner } = await this.position(id);
    return this.h.write(name, args, (sim) => goodForBothEndings(this.h.net, this.h.contractId, owner, sim));
  }
  /** A close that had no price for 7 days: what was asked to be closed gets its stake back. Resolves to the USDC. */
  refund(id: bigint): Promise<Sent<bigint>> {
    return this.pays("refund", id, { id });
  }
  /** Looks for other keys in the list of reporters and announces them, or drops an announcement. */
  announce(): Promise<Sent<void>> {
    return this.h.write("announce", {});
  }
  /** Lets the announced keys take over, a day later at the earliest. */
  changeKeys(): Promise<Sent<void>> {
    return this.h.write("change_keys", {});
  }
  claim(owner: string): Promise<Sent<bigint>> {
    return this.h.write("claim", { owner });
  }

  /** Who asked something of a pool, from the contract's events: all the network still keeps, or since the last `cursor`. */
  async askedSince(cursor?: string): Promise<{ who: Asker[]; cursor?: string }> {
    const server = rpcServer(this.h.net), word = (s: string) => xdr.ScVal.scvSymbol(s).toXdr("base64");
    const filters = [{ type: "contract" as const, contractIds: [this.h.contractId], topics: [[word("mochlos"), word("trade_pool_ask"), "*"]] }];
    const who = new Map<string, Asker>();
    // the network looks through 10,000 ledgers at a time, and the last answer comes back with the cursor it was asked with
    for (let from = cursor; ; ) {
      const page = await server.getEvents(from ? { cursor: from, filters, limit: 1000 } : { startLedger: (await server.getHealth()).oldestLedger + 50, filters, limit: 1000 });
      for (const e of page.events) {
        if (!e.topic[2]) continue;
        const lp = scValToNative(e.topic[2]) as string, { ticker } = scValToNative(e.value) as { ticker?: string };
        who.set(`${lp} ${ticker ?? ""}`, { lp, ticker });
      }
      const seen = Number(BigInt(page.cursor.split("-")[0]!) >> 32n);
      if (page.cursor === from || (page.events.length < 1000 && seen >= page.latestLedger)) return { who: [...who.values()], cursor: page.cursor };
      from = page.cursor;
    }
  }

  // -------- reads
  keys() {
    return this.h.read<TradeKeys>("keys");
  }
  position(id: bigint) {
    return this.h.read<TradePosition>("position", { id });
  }
  /** Many at once, straight from the ledger and without a simulation. Numbers that don't exist are left out. */
  async positionsAt(ids: bigint[]): Promise<TradePosition[]> {
    const contract = new Address(this.h.contractId).toScAddress(), durability = xdr.ContractDataDurability.persistent;
    const keys = ids.map((id) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract, durability, key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Position"), nativeToScVal(id, { type: "u64" })]) })));
    const out: TradePosition[] = [];
    for (let i = 0; i < keys.length; i += 150) {
      const { entries } = await rpcServer(this.h.net).getLedgerEntries(...keys.slice(i, i + 150));
      for (const e of entries) if (e.val.type === "contractData") out.push(scValToNative(e.val.value.val) as TradePosition);
    }
    return out.sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  /** Orders and open positions of one trader, newest last. */
  positionsOf(owner: string) {
    return this.h.read<TradePosition[]>("positions_of", { owner });
  }
  /** Their newest 20 that ended, newest first. */
  pastOf(owner: string) {
    return this.h.read<TradePosition[]>("past_of", { owner });
  }
  /** What somebody couldn't receive. */
  owed(owner: string) {
    return this.h.read<bigint>("owed", { owner });
  }
  /** One more than the newest position's number. */
  nextId() {
    return this.h.read<bigint>("next_id");
  }
}

/** One pool for all tickers: the contract that is live, and the first one. */
export class Trade extends TradeCalls {
  static async connect(net: MochlosNetwork, signer?: Signer, id: string = (net.d as Record<string, string>).trade) {
    if (!id) throw new Error("Trade isn't deployed yet");
    return new Trade(await ContractHandle.connect(net, id, TRADE_ERRORS, signer));
  }

  /**
   * Asks to put USDC in, for `least` shares or more. It counts at the first tick after the ledger that took it, and our keeper
   * settles it then; so can anybody (`settleAsk`). Resolves to the shares when nothing is open, because then it is done at once,
   * else to 0.
   */
  askDeposit(lp: string, usdc: bigint, least: bigint): Promise<Sent<bigint>> {
    return this.h.write("ask_deposit", { lp, usdc, least });
  }
  /**
   * Asks to take USDC out for shares, an hour after the last deposit at the earliest. The same way.
   *
   * There is always a least amount: `least`, or without one what the shares are worth right now minus 1% (`leastOut`). Zero is
   * refused. If the tick is missed, the owner asks again or takes the lowest value (`settleAsk` with their own key).
   */
  async askWithdraw(lp: string, shares: bigint, least?: bigint): Promise<Sent<bigint>> {
    return this.h.write("ask_withdraw", { lp, shares, least: await this.leastOut(shares, least) });
  }
  /** What `askWithdraw` asks for at least. */
  async leastOut(shares: bigint, least?: bigint, slackBps = 100): Promise<bigint> {
    if (least === undefined) {
      const [pool, markets] = await Promise.all([this.pool(), this.markets()]);
      const url = ticksOf(this.h.net, this.h.contractId);
      if (pool.locked > 0n && !url) throw new Error("No tick server is known, so say the least you accept.");
      const tick = pool.locked > 0n ? await new Ticks(url!).latest() : undefined;
      least = leastOut(shares, pool, markets, tick, Date.now() / 1000, slackBps);
    }
    if (least <= 0n) throw new Error("A withdrawal needs a least amount above zero");
    return least;
  }
  askDepositCost(lp: string, usdc: bigint, least: bigint) {
    return this.h.cost("ask_deposit", { lp, usdc, least });
  }
  async askWithdrawCost(lp: string, shares: bigint, least?: bigint) {
    return this.h.cost("ask_withdraw", { lp, shares, least: await this.leastOut(shares, least) });
  }
  /**
   * Anybody, with the request's tick; without one once it was missed. Resolves to the shares or the USDC, 0 if it went back.
   * Only its owner for a withdrawal in which something open has no price.
   */
  settleAsk(lp: string, tick?: Tick): Promise<Sent<bigint>> {
    return this.h.write("settle_ask", { lp, tick: tick && tickArg(tick) }, (sim) => goodForBothEndings(this.h.net, this.h.contractId, lp, sim));
  }
  /** What they asked of the pool and what isn't settled yet. */
  async ask(lp: string): Promise<TradeAsk | undefined> {
    return (await this.h.read<TradeAsk | null | undefined>("ask", { lp })) ?? undefined;
  }
  async markets(): Promise<{ market: TradeMarket; book: TradeBook }[]> {
    return (await this.h.read<[TradeMarket, TradeBook][]>("markets")).map(([market, book]) => ({ market, book }));
  }
  /** One ticker alone: what it allows, and what is open. The first contract has no such call, so there it comes from the whole list. */
  async market(ticker: string): Promise<{ market: TradeMarket; book: TradeBook }> {
    if (this.h.contractId === (this.h.net.d as Record<string, string>).trade_v1) {
      const one = (await this.markets()).find((m) => m.market.ticker === ticker);
      if (!one) throw new Error(`There is no market for ${ticker}`);
      return one;
    }
    const [market, book] = await this.h.read<[TradeMarket, TradeBook]>("market", { ticker });
    return { market, book };
  }
  pool() {
    return this.h.read<TradePool>("pool");
  }
  /** Shares, and the time of the last deposit. */
  lp(lp: string) {
    return this.h.read<{ shares: bigint; since: bigint }>("lp", { lp });
  }

  async desk() {
    const [pool, markets] = await Promise.all([this.pool(), this.markets()]);
    return markets.map((m) => ({ ...m, pool }));
  }
  async stopped() {
    return (await this.pool()).stopped;
  }
  askOf({ lp }: Asker) {
    return this.ask(lp);
  }
  settleOf({ lp }: Asker, tick?: Tick) {
    return this.settleAsk(lp, tick);
  }
}

/** A pool for each ticker: whoever puts USDC into NVDA's pool is the other side of NVDA's trades and of no others. */
export class TradePools extends TradeCalls {
  static async connect(net: MochlosNetwork, signer?: Signer, id: string | undefined = (net.d as Record<string, string>).trade_pools) {
    if (!id) throw new Error("The pools aren't deployed yet");
    return new TradePools(await ContractHandle.connect(net, id, TRADE_ERRORS, signer));
  }

  /**
   * Asks to put USDC into a ticker's pool, for `least` shares or more. It counts at the first tick after the ledger that took it, and our
   * keeper settles it then; so can anybody (`settleAsk`). Resolves to the shares when nothing is open on this ticker, because then it is
   * done at once, else to 0. One request at a time in each pool.
   */
  askDeposit(lp: string, ticker: string, usdc: bigint, least: bigint): Promise<Sent<bigint>> {
    return this.h.write("ask_deposit", { lp, ticker, usdc, least });
  }
  askDepositCost(lp: string, ticker: string, usdc: bigint, least: bigint) {
    return this.h.cost("ask_deposit", { lp, ticker, usdc, least });
  }
  /**
   * Asks to take USDC out of a ticker's pool for shares, an hour after the last deposit into it at the earliest. There is always a least
   * amount: `least`, or without one what the shares are worth right now minus 1%. Zero is refused.
   */
  async askWithdraw(lp: string, ticker: string, shares: bigint, least?: bigint): Promise<Sent<bigint>> {
    return this.h.write("ask_withdraw", { lp, ticker, shares, least: await this.leastOut(ticker, shares, least) });
  }
  async askWithdrawCost(lp: string, ticker: string, shares: bigint, least?: bigint) {
    return this.h.cost("ask_withdraw", { lp, ticker, shares, least: await this.leastOut(ticker, shares, least) });
  }
  /** What `askWithdraw` asks for at least. */
  async leastOut(ticker: string, shares: bigint, least?: bigint, slackBps = 100): Promise<bigint> {
    if (least === undefined) {
      const m = await this.market(ticker), url = ticksOf(this.h.net, this.h.contractId);
      if (m.pool.locked > 0n && !url) throw new Error("No tick server is known, so say the least you accept.");
      const tick = m.pool.locked > 0n ? await new Ticks(url!).latest() : undefined;
      least = leastOut(shares, m.pool, [m], tick, Date.now() / 1000, slackBps);
    }
    if (least <= 0n) throw new Error("A withdrawal needs a least amount above zero");
    return least;
  }
  /** Anybody, with the request's tick; without one once it was missed. As `Trade.settleAsk`, for one ticker's pool. */
  settleAsk(lp: string, ticker: string, tick?: Tick): Promise<Sent<bigint>> {
    return this.h.write("settle_ask", { lp, ticker, tick: tick && tickArg(tick) }, (sim) => goodForBothEndings(this.h.net, this.h.contractId, lp, sim));
  }
  /** What they asked of this pool and what isn't settled yet. */
  async ask(lp: string, ticker: string): Promise<TradeAsk | undefined> {
    return (await this.h.read<TradeAsk | null | undefined>("ask", { lp, ticker })) ?? undefined;
  }
  /** Every pool in which they have shares or have asked for something. */
  async mine(lp: string): Promise<MyPool[]> {
    const all = await this.h.read<[string, { shares: bigint; since: bigint }, TradeAsk | null | undefined][]>("mine", { lp });
    return all.map(([ticker, l, ask]) => ({ ticker, ...l, ask: ask ?? undefined }));
  }
  /** Shares of this pool, and the time of the last deposit into it. */
  lp(lp: string, ticker: string) {
    return this.h.read<{ shares: bigint; since: bigint }>("lp", { lp, ticker });
  }
  pool(ticker: string) {
    return this.h.read<TickerPool>("pool", { ticker });
  }
  async desk(): Promise<DeskMarket<TickerPool>[]> {
    return (await this.h.read<[TradeMarket, TradeBook, TickerPool][]>("markets")).map(([market, book, pool]) => ({ market, book, pool }));
  }
  /** One ticker alone: what it allows, what is open on it, and its pool. */
  async market(ticker: string): Promise<DeskMarket<TickerPool>> {
    const [market, book, pool] = await this.h.read<[TradeMarket, TradeBook, TickerPool]>("market", { ticker });
    return { market, book, pool };
  }
  stopped() {
    return this.h.read<boolean>("stopped");
  }
  askOf({ lp, ticker }: Asker) {
    return this.ask(lp, ticker!);
  }
  settleOf({ lp, ticker }: Asker, tick?: Tick) {
    return this.settleAsk(lp, ticker!, tick);
  }
}

/** Whichever of the two this contract is: its own interface says it. */
export async function connectTrade(net: MochlosNetwork, signer?: Signer, id: string = (net.d as Record<string, string>).trade): Promise<Trade | TradePools> {
  const one = await Trade.connect(net, signer, id);
  return one.h.has("mine") ? TradePools.connect(net, signer, id) : one;
}
