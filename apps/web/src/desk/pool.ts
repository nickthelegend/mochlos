/** The pools' own numbers, each read from the contract. */
import { useMemo } from "react";
import { TRADE, type TickerPool } from "@mochlos/sdk";
import { behind, ONE, poolAt, putFor, useDesk, useLp, useMyPools, usePut, type Desk, type Place } from "../lib/desk";
import { useEarned } from "../lib/fills";
import { n7 } from "../lib/format";
import { FRESH, now, POOLS, useTick } from "../lib/ticks";
import { useWallet } from "../lib/wallet";

/** What a trade pays into it, of the position's size. */
export const FEES = { trade: `${Number(TRADE.feeBps) / 100}%`, hour: `${Number(TRADE.hourPpm) / 10_000}%` };
/** A line needs a few trades and some time to be one. */
const drawn = (line?: [number, number][]) => (line && line.length >= 3 && line.at(-1)![0] - line[0][0] >= 600 ? line : undefined);
const fresh = (tick: ReturnType<typeof useTick>) => (tick && now() - tick.at <= FRESH ? tick : undefined);
/** What a pool is worth, and one share of it. Undefined while something open has no price: nobody knows it then. */
function value(d: Desk | undefined, ticker: string | undefined, tick: ReturnType<typeof useTick>) {
  const b = behind(d, ticker), sure = b && poolAt(b, tick, true) !== undefined;
  const worth = sure ? n7(poolAt(b, tick, false)!) : undefined;
  return { b, worth, price: b && worth !== undefined ? (b.pool.shares > 0n ? worth / n7(b.pool.shares) : 1) : undefined };
}

/** One pool. Without a place: the one behind all markets. */
export function usePool(place: Place = ONE) {
  const { address } = useWallet();
  const desk = useDesk(place.id);
  const lp = useLp(place, address).data;
  const earned = useEarned(place.id, place.ticker);
  const put = putFor(usePut(place, address).data, lp?.shares);
  const { b, worth, price } = value(desk.data, place.ticker, fresh(useTick(place.line)));
  const sum = (side: "long" | "short") => b && b.markets.reduce((t, m) => t + n7(m.book[side].size), 0);
  return {
    desk: desk.data,
    error: desk.error,
    reload: desk.reload,
    worth,
    price,
    locked: b && n7(b.pool.locked),
    longs: sum("long"),
    shorts: sum("short"),
    earned,
    /** What traders paid, less what went to whoever filled their orders. A pool of one market counts it itself. */
    fees: place.ticker ? b && n7((b.pool as TickerPool).fees) : earned?.fees,
    line: drawn(earned?.line),
    shares: lp && n7(lp.shares),
    /** Of all shares, 0 to 1. */
    part: lp && b && (b.pool.shares > 0n ? n7(lp.shares) / n7(b.pool.shares) : 0),
    mine: lp && price !== undefined ? n7(lp.shares) * price : undefined,
    /** In less out. Null when it can't be known any more. */
    put,
  };
}

export interface PoolRow {
  id: string;
  worth?: number;
  fees: number;
  long: number;
  short: number;
  /** Dollars, and the part of the pool. */
  mine?: number;
  part: number;
}
/** Every market's pool, and all of them together. */
export function usePools() {
  const { address } = useWallet();
  const desk = useDesk();
  const my = useMyPools(address).data;
  const earned = useEarned();
  const d = desk.data, tick = fresh(useTick());
  const rows = useMemo(
    () =>
      Object.values(d?.markets ?? {}).map((m): PoolRow => {
        const id = m.market.ticker, { worth, price } = value(d, id, tick), shares = my?.find((x) => x.ticker === id)?.shares ?? 0n;
        return {
          id,
          worth,
          fees: n7((m.pool as TickerPool).fees),
          long: n7(m.book.long.size),
          short: n7(m.book.short.size),
          mine: !shares ? 0 : price === undefined ? undefined : n7(shares) * price,
          part: shares ? n7(shares) / n7(m.pool.shares) : 0,
        };
      }),
    [d, my, tick],
  );
  /** Undefined while one of them is. */
  const all = (of: (r: PoolRow) => number | undefined) => (d ? rows.reduce<number | undefined>((a, r) => (a === undefined || of(r) === undefined ? undefined : a + of(r)!), 0) : undefined);
  return {
    desk: d,
    error: desk.error,
    reload: desk.reload,
    rows,
    worth: all((r) => r.worth),
    fees: all((r) => r.fees),
    earned,
    line: drawn(earned?.line),
    /** Whether they are in any. */
    shares: my && (my.some((x) => x.shares > 0n) ? 1 : 0),
    mine: my && all((r) => r.mine),
  };
}
/** What all pools of this page are worth, and what is theirs in them. */
export const useLiquidity: () => Pick<ReturnType<typeof usePools>, "desk" | "error" | "reload" | "worth" | "earned" | "line" | "shares" | "mine"> = POOLS ? usePools : usePool;
