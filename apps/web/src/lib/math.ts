import type { FundInfo, FundSnapshot } from "@mochlos/sdk";
import { n7 } from "./format";

/**
 * Price move of the exposure asset that takes the current position to leverage `target`
 * (magnitude), holding collateral and debt amounts fixed and ignoring interest.
 * Long: L = C / (C - D), C scales with price. Short: |L| = D / (C - D), D scales with price.
 */
export function moveTo(info: FundInfo, s: FundSnapshot, target: number): number | null {
  const C = n7(s.collateral_value);
  const D = n7(s.debt_value);
  if (!(C > 0) || !(D > 0) || !(target > 0)) return null;
  const k = info.long ? (target * D) / (C * (target - 1)) : (target * C) / (D * (1 + target));
  return Number.isFinite(k) && k > 0 ? k - 1 : null;
}

/** Leverage history points from fund events + the live snapshot (real points only). */
export function navSeries(events: { at: Date; navPerShare?: number; leverage?: number }[], s?: FundSnapshot) {
  const pts = events
    .filter((e) => e.navPerShare !== undefined)
    .map((e) => ({ t: e.at.getTime(), nav: e.navPerShare!, lev: e.leverage ?? NaN }));
  if (s) pts.push({ t: Number(s.price_time) * 1000, nav: n7(s.nav_per_share), lev: n7(s.leverage) });
  return pts.sort((a, b) => a.t - b.t);
}

/**
 * NAV/share and leverage of the position as it stands now, marked to each Reflector record
 * taken after `since` (the last mint, redeem or rebalance: before that the position differed).
 */
export function markSeries(info: FundInfo, s: FundSnapshot, history: { price: bigint; timestamp: bigint }[], since: number) {
  const coll = n7(s.collateral);
  const debt = n7(s.debt);
  const supply = n7(s.supply);
  const cp = Number(s.collateral_price) / 1e14;
  const dp = Number(s.debt_price) / 1e14;
  if (!(supply > 0)) return [];
  return history
    .filter((p) => Number(p.timestamp) * 1000 >= since)
    .map((p) => {
      const price = Number(p.price) / 1e14;
      const cv = info.long ? coll * price : coll * cp;
      const dv = info.long ? debt * dp : debt * price;
      const nav = cv - dv;
      return { t: Number(p.timestamp) * 1000, nav: nav / supply, lev: info.long ? cv / nav : -dv / nav };
    })
    .sort((a, b) => a.t - b.t);
}
