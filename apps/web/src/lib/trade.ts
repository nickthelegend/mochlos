/**
 * Trading with leverage: the markets, what an order comes to before it is signed, and the hours of the US stock market.
 * The arithmetic is the contract's own, from the SDK.
 */
import { PAST_TRADES, quoteTrade, unitsOf, worthAt, type TickPrice, type TradeQuote } from "@mochlos/sdk";

export interface Market {
  id: string;
  /** The most leverage a new position can have. Only the contract's own setting (`read`) is shown as a ticker's maximum. */
  max: number;
  read?: boolean;
  spreadBps: number;
  toleranceBps: number;
}
/** What the page shows until the contract has answered. */
export const TRADE_MARKETS: Market[] = [
  { id: "SPY", max: 20 },
  { id: "QQQ", max: 20 },
  { id: "GLD", max: 20 },
  { id: "NVDA", max: 10 },
  { id: "AAPL", max: 10 },
  { id: "TSLA", max: 10 },
].map((m) => ({ ...m, spreadBps: 0, toleranceBps: 30 }));
export const MIN_LEV = 2;
export const marketOf = (id?: string) => TRADE_MARKETS.find((m) => m.id === id?.toUpperCase());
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

/** What stands in the three price boxes under the order. Undefined when it can be sent. */
export function wrongPrices(o: { long: boolean; limit: number; take: number; stop: number; price?: number; liq: number }): string | undefined {
  const from = o.limit || o.price;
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
  /** The short is past its line: its whole stake is counted as gone, and from there on nothing covers the shares. */
  ended: boolean;
}
/** Shares worth `shares` dollars and the short that matches them, once the price has moved this far (-0.1 = down 10%). */
export function covered(m: Pick<Market, "spreadBps">, shares: number, lev: number, said: TickPrice, move: number): Covered {
  const put = toUsdc(coverStake(shares, lev));
  const q = quoteTrade({ stake: put, leverage: Math.round(lev * 100), long: false, price: said.toOpen(false), spreadBps: m.spreadBps });
  const held = { long: false, stake: q.stake, size: q.size, units: unitsOf(q.size, q.entry, false), entry: q.entry, max_win: q.maxWin, opened: 0n };
  const w = worthAt(held, (said.toClose(false) * BigInt(Math.round((1 + move) * 1e6))) / 1_000_000n, COVER_HELD);
  const own = shares * move, cover = Number((w.past ? 0n : w.left) - put) / 1e7;
  return { shares: own, cover, both: own + cover, ended: w.past };
}

// ---------------------------------------------------------------- the exchange's hours

/** Closed all day, and days that end at 1 pm: https://www.nyse.com/trade/hours-calendars. Nasdaq keeps the same days. */
const HOLIDAYS = ["2026-12-25", "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24"];
const SHORT_DAYS = ["2026-12-24", "2027-11-26"];
const NY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const trades = (day: string) => ![0, 6].includes(new Date(`${day}T12:00Z`).getUTCDay()) && !HOLIDAYS.includes(day);
const after = (day: string) => new Date(Date.parse(`${day}T12:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * `open`: 9:30 to 16:00 in New York. `thin`: before and after that, and since December 6 2026 at night too, from 21:00 to 4:00
 * for the next trading day. `closed`: weekends, holidays with the night before them, and 20:00 to 21:00.
 */
export type Hours = "open" | "thin" | "closed";
/** A note for the page, not a rule: the tokens trade around the clock and so does the contract. */
export function exchangeHours(at = Date.now()): Hours {
  const p = Object.fromEntries(NY.formatToParts(at).map((x) => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`, min = Number(p.hour) * 60 + Number(p.minute);
  if (min >= 1260) return trades(after(day)) ? "thin" : "closed";
  if (!trades(day)) return "closed";
  const [bell, late] = SHORT_DAYS.includes(day) ? [780, 1020] : [960, 1200];
  return min < 570 ? "thin" : min < bell ? "open" : min < late ? "thin" : "closed";
}
/** When the regular hours begin again. */
export function nextBell(at = Date.now()): number {
  let t = Math.ceil(at / 1_800_000) * 1_800_000;
  while (exchangeHours(t) !== "open") t += 1_800_000;
  return t;
}
/** Where the shares are listed. */
export const exchangeOf = (id: string) => (["SPY", "GLD"].includes(id) ? "NYSE Arca" : "Nasdaq");
