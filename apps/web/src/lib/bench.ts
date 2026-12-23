/** Which fund the lever shows, and what its number means while nobody can level it. */
import type { FundView } from "./chain";

/** Somebody can level it right now. */
export const isDue = (v: FundView) => !!v.crank && v.crank.due !== "none";
const rank = (v: FundView) => (isDue(v) ? (v.crank!.bounty > 0n ? 2 : 1) : 0);

/** The fund on the lever: one that is due and pays, then one that is due, then the one furthest from its target. */
export function onLever(views: FundView[]): FundView | undefined {
  return views.filter((v) => v.snap && v.crank && (v.info.version === 2 || isDue(v))).sort((a, b) => rank(b) - rank(a) || b.crank!.drift_bps - a.crank!.drift_bps)[0];
}

/** Why a fund off its target can't be levelled yet. Nothing while it can. */
export function whenDue(v: FundView, now: number): string | undefined {
  if (!v.crank || !v.cfg || isDue(v)) return undefined;
  if (v.crank.drift_bps < (v.cfg.min_drift_bps ?? 0)) return `Close enough to ${v.info.long ? "" : "−"}${Math.abs(v.info.target)}×`;
  const min = Math.ceil((Number(v.crank.next) - now / 1000) / 60);
  if (min <= 0) return undefined;
  return `Resets in ${min <= 60 ? `${min} min` : `${Math.round(min / 60)} h`}`;
}
