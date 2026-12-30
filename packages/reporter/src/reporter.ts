/**
 * One round for one five-minute slot: ask the three exchanges, let each reporter sign what its exchange showed, send the
 * reports in one transaction. The contract decides what is stored. With fewer than two that agree there is no price for
 * this slot, and the log and /health say why. An old price is never sent again.
 */
import type { Keypair } from "@stellar/stellar-sdk";
import { Feed, sign, slotOf, type Prices, type Report } from "./feed.js";
import { PAUSED, SplitGuard } from "./splits.js";
import { agree, jumps } from "./rule.js";
import { EXCHANGES, look, TICKERS, type Exchange, type Shown, type Ticker } from "./sources.js";

export type Looked = Record<Exchange, Shown | string>;
export interface Keys { reporters: Record<Exchange, Keypair>; payer: Keypair }

/** Asks all three at once. An exchange that fails is its reason instead. */
export async function lookAround(ask: (e: Exchange) => Promise<Shown> = (e) => look(e)): Promise<Looked> {
  const all = await Promise.allSettled(EXCHANGES.map(ask));
  return Object.fromEntries(all.map((r, i) => [EXCHANGES[i], r.status === "fulfilled" ? r.value : ((r.reason as Error)?.message ?? String(r.reason))])) as Looked;
}

/** Only what was shown inside this slot can be its price. */
export const inSlot = (slot: number, looked: Looked): [Exchange, Shown][] =>
  EXCHANGES.flatMap((e) => (typeof looked[e] !== "string" && slotOf(looked[e].at) === slot ? [[e, looked[e]] as [Exchange, Shown]] : []));

const usd = (p: bigint) => (Number(p) / 1e14).toFixed(2);

/** Why this ticker gets no price from these reports; null when it gets one. */
export function missing(t: Ticker, slot: number, looked: Looked, last: bigint | undefined): string | null {
  const shown = inSlot(slot, looked).filter(([, s]) => s.prices[t] !== undefined);
  const prices = shown.map(([, s]) => s.prices[t]!);
  const got = agree(prices);
  if (got && last && jumps(last, got.price) && !got.all) return `${usd(got.price)} is more than 15% from the last price ${usd(last)}, and that needs all three`;
  if (got) return null;
  const who = shown.map(([e], i) => `${e} ${usd(prices[i]!)}`).join(", ");
  return prices.length > 1 ? `no two within 1%: ${who}` : `${who ? `only ${who}` : "nobody"} had a price`;
}

export interface Round {
  slot: number;
  /** What each exchange showed, or why it had nothing. */
  looked: Looked;
  shares: ReturnType<SplitGuard["apply"]>;
  stored: Prices;
  /** Tickers without a price after this attempt, and why. */
  without: Partial<Record<Ticker, string>>;
  tx?: string;
  xlm: number;
}

/** One attempt. `last` holds the last stored prices and is brought up to date. */
export async function attempt(feed: Feed, keys: Keys, slot: number, last: Prices, mostXlm: number, guard = new SplitGuard(undefined, last)): Promise<Round> {
  const [before, looked] = await Promise.all([feed.stored(slot), lookAround()]);
  const shares = guard.apply(Math.floor(Date.now() / 1000), inSlot(slot, looked).map(([, s]) => s));
  const open = TICKERS.filter((t) => before[t] === undefined);
  const why = Object.fromEntries(open.map((t) => [t, shares[t]?.pausedSince !== undefined ? PAUSED : missing(t, slot, looked, last[t])]));
  const round: Round = { slot, looked, shares, stored: before, without: Object.fromEntries(Object.entries(why).filter(([, w]) => w)), xlm: 0 };
  if (open.some((t) => why[t] === null)) {
    const reports: Report[] = inSlot(slot, looked).map(([e, s]) => sign(feed.id, keys.reporters[e], e, s.at, s.prices));
    const sent = await feed.submit(keys.payer, reports, mostXlm);
    Object.assign(round, { stored: { ...before, ...sent.stored }, tx: sent.hash, xlm: sent.xlm });
    for (const t of open) if (why[t] === null && sent.stored[t] === undefined) round.without[t] = "the contract left it out";
  }
  Object.assign(last, round.stored);
  return round;
}
