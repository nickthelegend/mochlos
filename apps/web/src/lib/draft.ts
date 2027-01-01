import { coverStake, MIN_LEV } from "./trade";

/** An order that is being written. */
export interface Draft {
  long: boolean;
  stake: string;
  lev: number;
  limit: string;
  take: string;
  stop: string;
  /** Shares held somewhere else, in dollars, and the leverage of the short against them. */
  cover: boolean;
  shares: string;
  coverLev: number;
}
export const EMPTY: Draft = { long: true, stake: "100", lev: 20, limit: "", take: "", stop: "", cover: false, shares: "1000", coverLev: 2 };
/** The order a draft stands for: covering is a short as large as the shares. */
export const orderOf = (d: Draft, max: number): Draft => {
  const lev = Math.max(MIN_LEV, Math.min(d.cover ? d.coverLev : d.lev, max));
  return d.cover ? { ...d, long: false, lev, stake: String(coverStake(Number(d.shares) || 0, lev)), limit: "", take: "", stop: "" } : { ...d, lev };
};
