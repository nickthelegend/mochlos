/** The pool's own numbers, each read from the contract. */
import { TRADE } from "@mochlos/sdk";
import { useDesk, poolAt, useLp, usePut } from "../lib/desk";
import { useEarned } from "../lib/fills";
import { n7 } from "../lib/format";
import { FRESH, now, useTick } from "../lib/ticks";
import { useWallet } from "../lib/wallet";

/** What a trade pays into it, of the position's size. */
export const FEES = { trade: `${Number(TRADE.feeBps) / 100}%`, hour: `${Number(TRADE.hourPpm) / 10_000}%` };
/** A line needs a few trades and some time to be one. */
const drawn = (line?: [number, number][]) => (line && line.length >= 3 && line.at(-1)![0] - line[0][0] >= 600 ? line : undefined);

export function usePool() {
  const { address } = useWallet();
  const desk = useDesk();
  const d = desk.data;
  const tick = useTick();
  const lp = useLp(address).data;
  const earned = useEarned().data;
  const put = usePut(address).data;
  const fresh = tick && now() - tick.at <= FRESH ? tick : undefined;
  // while something open has no price, nobody knows what the pool is worth
  const worth = d && poolAt(d, fresh, true) !== undefined ? n7(poolAt(d, fresh, false)!) : undefined;
  const price = d && worth !== undefined ? (d.pool.shares > 0n ? worth / n7(d.pool.shares) : 1) : undefined;
  const sum = (side: "long" | "short") => d && Object.values(d.markets).reduce((t, m) => t + n7(m.book[side].size), 0);
  return {
    desk: d,
    error: desk.error,
    reload: desk.reload,
    worth,
    price,
    locked: d && n7(d.pool.locked),
    longs: sum("long"),
    shorts: sum("short"),
    earned,
    line: drawn(earned?.line),
    shares: lp && n7(lp.shares),
    mine: lp && price !== undefined ? n7(lp.shares) * price : undefined,
    /** In less out. Null when it can't be known any more. */
    put,
  };
}
