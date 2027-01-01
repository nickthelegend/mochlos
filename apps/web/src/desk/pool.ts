/** The pool's own numbers, each read from the contract. */
import { useDesk, poolAt, useLp } from "../lib/desk";
import { useEarned } from "../lib/fills";
import { n7 } from "../lib/format";
import { FRESH, now, useTick } from "../lib/ticks";
import { useWallet } from "../lib/wallet";

export function usePool() {
  const { address } = useWallet();
  const desk = useDesk();
  const d = desk.data;
  const tick = useTick();
  const lp = useLp(address).data;
  const earned = useEarned().data;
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
    shares: lp && n7(lp.shares),
    mine: lp && price !== undefined ? n7(lp.shares) * price : undefined,
  };
}
