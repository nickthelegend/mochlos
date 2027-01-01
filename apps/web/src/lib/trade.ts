/**
 * Trading with leverage: the markets, what an order comes to before it is signed, and the hours of the US stock market.
 * The arithmetic is the contract's own, from the SDK.
 */
import { HISTORY_BPS, PAST_TRADES, TRADE, quoteTrade, unitsOf, worthAt, type TickPrice, type TradeQuote } from "@mochlos/sdk";

export interface Market {
  id: string;
  /** The most leverage a new position can have. Only the contract's own setting (`read`) is shown as a ticker's maximum. */
  max: number;
  read?: boolean;
  spreadBps: number;
  toleranceBps: number;
}
/** A ticker before the contract has answered. Which ones there are, and up to what leverage, only the contract says (`useMarkets`). */
export const blankMarket = (id: string): Market => ({ id, max: 10, spreadBps: 0, toleranceBps: HISTORY_BPS });
export const MIN_LEV = 2;
/** The marks under the leverage slider, as far as this market goes. */
export const levMarks = (max: number) => [...[2, 5, 10, 20, 30, 50, 75, 100].filter((x) => x < max), max];
export const tradePath = (id: string) => `/trade/${id}`;

/** A market order takes the next price if it is at most this much worse than the one on screen. */
export const SLIP = 0.005;

/** Dollars in the contract's own units: prices have 14 decimals, USDC 7. */
export const toPrice = (v: number) => BigInt(Math.round(v * 1e6)) * 100_000_000n;
export const toUsdc = (v: number) => BigInt(Math.round(v * 1e7));

export interface Plan {
  size: number;
  /** Price at which the position is closed for the trader, and how far that is from here (0.0445 = 4.45%). */
  liq: number;
  away: number;
  /** Taken when it opens, and the same again when it closes. */
  fee: number;
  hour: number;
  maxWin: number;
  quote: TradeQuote;
  /** A limit that would already fill at this tick, including any spread. */
  marketable?: boolean;
}
const SOME = 1000;
/** Without a price everything but `liq` is still right: only the distance matters. */
export function plan(m: Pick<Market, "spreadBps">, stake: number, lev: number, long: boolean, price = NaN): Plan {
  const at = price > 0 ? price : SOME;
  // the distance doesn't depend on the stake, and with next to nothing at stake rounding would blur it
  const far = quoteTrade({ stake: toUsdc(100), leverage: Math.round(lev * 100), long, price: toPrice(at), spreadBps: m.spreadBps });
  const quote = quoteTrade({ stake: toUsdc(stake), leverage: Math.round(lev * 100), long, price: toPrice(at), spreadBps: m.spreadBps });
  const line = Number(far.line) / 1e14;
  return {
    size: Number(quote.size) / 1e7,
    liq: price > 0 ? line : NaN,
    away: Math.abs(line / at - 1),
    fee: Number(quote.fee) / 1e7,
    hour: Number(quote.perHour) / 1e7,
    maxWin: Number(quote.maxWin) / 1e7,
    quote,
  };
}
/** The contract compares the limit against the actual entry, including the worse side and spread.
 * A resting limit is already an entry price. Don't charge spread a second time on it. */
export function orderPlan(m: Pick<Market, "spreadBps">, stake: number, lev: number, long: boolean, price: number | undefined, limit: number): Plan {
  const current = plan(m, stake, lev, long, price);
  if (!limit) return current;
  const entry = current.quote.entry, bound = toPrice(limit);
  if (price && (long ? entry <= bound : entry >= bound)) return { ...current, marketable: true };
  return plan({ spreadBps: 0 }, stake, lev, long, limit);
}

/** What a new position pays on top of both fees, in dollars. */
export interface Worse {
  /** Only two exchanges have a price: it opens at the worse one and closes at the other. */
  pair: number;
  /** The market's own setting: every position opens that much worse. */
  spread: number;
}
/** Opened and closed at this very tick, step by step as the contract counts it. */
export function worse(m: Pick<Market, "spreadBps">, stake: number, lev: number, long: boolean, said: TickPrice): Worse {
  const put = toUsdc(stake), open = said.toOpen(long);
  const q = quoteTrade({ stake: put, leverage: Math.round(lev * 100), long, price: open, spreadBps: m.spreadBps });
  const held = { long, stake: q.stake, size: q.size, units: unitsOf(q.size, q.entry, long), entry: q.entry, max_win: q.maxWin, opened: 0n };
  const cost = (close: bigint) => put - worthAt(held, close, 0).left - 2n * q.fee;
  const spread = m.spreadBps ? cost(open) : 0n;
  return { pair: said.low === said.high ? 0 : Number(cost(said.toClose(long)) - spread) / 1e7, spread: Number(spread) / 1e7 };
}

/** Rounded so that it never sounds safer than it is: 4.45% is "4.4%", and so is 4.3999%, which is 4.4% with a price rounded to the cent. */
export const awayStr = (away: number) => `${(Math.floor(away * 1000 + 0.02) / 10).toFixed(1)}%`;

/** Both ticks must leave at most 0.5% of size after fees. Settlement can be zero on a gap.
 * Round the upper bound up to a cent so it never excludes a possible payment. */
export function liquidationWords(p: Plan, long: boolean) {
  const perCent = 100_000n * 10_000n; // stroops per cent × basis points
  const cents = (p.quote.size * TRADE.lineBps + perCent - 1n) / perCent;
  const top = (Number(cents) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `Liquidation ≈${awayStr(p.away)} ${long ? "down" : "up"} · $0–$${top} back`;
}

/** What stands in the three price boxes under the order. Undefined when it can be sent. */
export function wrongPrices(o: { long: boolean; take: number; stop: number; price?: number; liq: number }): string | undefined {
  const from = o.price;
  if (!from) return undefined;
  const above = o.long ? "above" : "below";
  const below = o.long ? "below" : "above";
  const better = (a: number, b: number) => (o.long ? a > b : a < b);
  if (o.take && !better(o.take, from)) return `Take profit goes ${above} ${from.toFixed(2)}`;
  if (o.stop && !better(from, o.stop)) return `Stop loss goes ${below} ${from.toFixed(2)}`;
  if (o.stop && !better(o.stop, o.liq)) return "It is liquidated before that stop loss";
  return undefined;
}

/** Of the 365 days to Dec 24 2026: how many would have liquidated a position from midnight before the next midnight (`pnpm year:trade`). */
export const daysGone = (id: string, long: boolean, lev: number): number | undefined => PAST_TRADES[id]?.[long ? "long" : "short"][lev - MIN_LEV];

// ---------------------------------------------------------------- shares you hold, and a short against them

/** The table before the press counts this long, because holding costs by the hour. */
export const COVER_HELD = 86_400;
/** What the short needs behind it so that it is as large as the shares, to the cent. */
export const coverStake = (shares: number, lev: number) => Math.ceil((shares / lev) * 100 - 1e-6) / 100;

export interface Covered {
  /** What the shares, the short, and both together have won or lost, in dollars. The short with both fees and a day's holding. */
  shares: number;
  cover: number;
  both: number;
  /** Past the line, the short returns its remaining value and no longer covers the shares. */
  ended: boolean;
}
/** Shares worth `shares` dollars and the short that matches them, once the price has moved this far (-0.1 = down 10%). */
export function covered(m: Pick<Market, "spreadBps">, shares: number, lev: number, said: TickPrice, move: number): Covered {
  const put = toUsdc(coverStake(shares, lev));
  const q = quoteTrade({ stake: put, leverage: Math.round(lev * 100), long: false, price: said.toOpen(false), spreadBps: m.spreadBps });
  const held = { long: false, stake: q.stake, size: q.size, units: unitsOf(q.size, q.entry, false), entry: q.entry, max_win: q.maxWin, opened: 0n };
  const after = (price: bigint) => worthAt(held, (price * BigInt(Math.round((1 + move) * 1e6))) / 1_000_000n, COVER_HELD);
  // At a sustained move, liquidation uses the better price. A voluntary close uses the worse.
  const better = after(said.toOpen(false));
  const paid = better.past ? better : after(said.toClose(false));
  const own = shares * move, cover = Number(paid.left - put) / 1e7;
  return { shares: own, cover, both: own + cover, ended: better.past };
}

export { exchangeHours, exchangeOf, nextBell, type Hours } from "@mochlos/sdk";
