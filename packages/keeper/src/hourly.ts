/** Shared by the one-day Trade replay and the thirty-day Cover replay. */
import { entryAt, maxWin, sizeOf, tradeFee, unitsOf, worthAt } from "@mochlos/sdk";

export const HOUR = 3600;
export interface Hour { open: bigint; high: bigint; low: bigint }
export const price = (v: string) => BigInt(Math.round(Number(v) * 1e6)) * 100_000_000n;

export function position(put: bigint, long: boolean, leverage: number, open: bigint, at: number) {
  const size = sizeOf(put, leverage * 100);
  const entry = entryAt(open, long, 0);
  return { long, stake: put - tradeFee(size), size, units: unitsOf(size, entry, long), entry, max_win: maxWin(put, size), opened: BigInt(at) };
}

/** As in year:trade, charge through hour end and assume the adverse extreme lasted for two ticks. */
export function adverse(p: ReturnType<typeof position>, hour: Hour, end: number) {
  return worthAt(p, p.long ? hour.low : hour.high, end);
}
