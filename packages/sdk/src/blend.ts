/**
 * Blend v2's own rules for what a loan costs, evaluated on a pool's live settings: the interest it charges and pays, and
 * what a liquidation auction takes. From blend-contracts-v2: pool/interest.rs, pool/reserve.rs,
 * auctions/user_liquidation_auction.rs and auctions/auction.rs. The pools here run that code unmodified.
 */
import { ContractHandle } from "./chain.js";
import { assetToken } from "./assets.js";
import { poolOf, type FundInfo } from "./fund.js";
import type { MochlosNetwork } from "./network.js";

const S7 = 10_000_000n;
const S12 = 1_000_000_000_000n;
const YEAR = 31_536_000n;

export interface Reserve {
  config: { c_factor: number; l_factor: number; util: number; max_util: number; r_base: number; r_one: number; r_two: number; r_three: number };
  data: { b_rate: bigint; b_supply: bigint; d_rate: bigint; d_supply: bigint; ir_mod: bigint };
}

/** a × b / c rounded up; nothing here is negative. */
const ceil = (a: bigint, b: bigint, c: bigint) => (a * b + c - 1n) / c;
const min = (a: bigint, b: bigint) => (a < b ? a : b);

export const supplied = (r: Reserve) => (r.data.b_supply * r.data.b_rate) / S12;
export const borrowed = (r: Reserve) => ceil(r.data.d_supply, r.data.d_rate, S12);
/** Share of the supply that is lent out, 7 decimals. */
export function utilization(r: Reserve): bigint {
  const have = supplied(r);
  return have > 0n ? min(ceil(borrowed(r), S7, have), S7) : 0n;
}

/** Interest a borrower owes per year at this moment, 7 decimals. */
export function borrowApr(r: Reserve): bigint {
  const c = r.config;
  const util = utilization(r);
  const target = BigInt(c.util);
  const mod = BigInt(r.data.ir_mod);
  const [base, one, two, three] = [c.r_base, c.r_one, c.r_two, c.r_three].map(BigInt);
  const knee = 9_500_000n;
  if (util <= target) return ceil(ceil(ceil(util, S7, target), one, S7) + base, mod, S7);
  if (util <= knee) return ceil(ceil(ceil(util - target, S7, knee - target), two, S7) + one + base, mod, S7);
  return ceil(ceil(util - knee, S7, S7 - knee), three, S7) + ceil(mod, two + one + base, S7);
}

/** Interest a lender earns per year at this moment: what borrowers pay on the share lent out, less the backstop's part. */
export const supplyApr = (r: Reserve, backstopRate: number) => (borrowApr(r) * utilization(r) * (S7 - BigInt(backstopRate))) / S7 / S7;

/** `amount` after `seconds` at `apr` (7 decimals): linear between two touches of the pool, as Blend accrues it. */
export const accrue = (amount: bigint, apr: bigint, seconds: bigint) => amount + (amount * apr * seconds) / S7 / YEAR;

/** What a loan on this pair of reserves pays and risks. Rates and factors with 7 decimals. */
export interface LoanCosts {
  /** Interest a year on the debt. */
  borrow: bigint;
  /** Interest a year on the collateral. */
  supply: bigint;
  /** Collateral factor times liability factor: debt may be this much of the collateral. */
  healthFactor: bigint;
}

/** Collateral the auction offers per unit of debt once it is fully open: half of what the factors leave, on top of 1. */
export const incentive = (healthFactor: bigint) => S7 + ceil(S7 - healthFactor, S7, 2n * S7);

/** Blend refuses a liquidation that leaves the loan healthier than this. */
const HEALTHIEST = 11_500_000n;
/** Ledgers until the whole lot is on offer; after them the price of the lot falls instead. */
export const FULL_LOT = 200n;

export interface Auctioned {
  collateral: bigint;
  debt: bigint;
  /** Share of the debt sold, whole percent, as Blend takes it. */
  percent: number;
  /** What it cost the borrower: collateral given minus debt paid off, in value. */
  penalty: bigint;
}

/** The largest liquidation Blend accepts for this loan, in whole percent of its debt. Values in one currency. */
export function largestPercent(collateral: bigint, debt: bigint, healthFactor: bigint): number {
  const room = debt * (HEALTHIEST - (incentive(healthFactor) * healthFactor) / S7);
  const p = Number(((debt * HEALTHIEST - collateral * healthFactor) * 100n) / room);
  // Blend checks a full liquidation as if it were 95%
  return p >= 95 ? 100 : Math.max(1, p);
}

/**
 * The loan after Blend's auction sold `percent` of its debt, bought `ledgers` after it opened. The lot grows by 0.5% a
 * ledger to the full one at 200; from there the buyer pays 0.5% less of the debt with every ledger.
 */
export function auction(collateral: bigint, debt: bigint, healthFactor: bigint, percent = largestPercent(collateral, debt, healthFactor), ledgers: bigint = FULL_LOT): Auctioned {
  const bid = ceil(debt, BigInt(percent), 100n);
  const lot = min(collateral, (bid * incentive(healthFactor)) / S7);
  const paid = ledgers <= FULL_LOT ? bid : ledgers < 400n ? ceil(bid, 400n - ledgers, 200n) : 0n;
  const taken = ledgers < FULL_LOT ? (lot * ledgers) / FULL_LOT : lot;
  return { collateral: collateral - taken, debt: debt - paid, percent, penalty: taken - paid };
}

/** Today's costs of a loan like the one inside `info`, read from its Blend pool. */
export async function loanCosts(net: MochlosNetwork, info: FundInfo): Promise<LoanCosts> {
  const pool = await ContractHandle.connect(net, poolOf(net, info), {});
  const reserve = (symbol: string) => pool.read<Reserve>("get_reserve", { asset: assetToken(net, symbol)! });
  const [coll, debt, config] = await Promise.all([reserve(info.long ? info.assetId : "USDC"), reserve(info.long ? "USDC" : info.assetId), pool.read<{ bstop_rate: number }>("get_config")]);
  return { borrow: borrowApr(debt), supply: supplyApr(coll, config.bstop_rate), healthFactor: (BigInt(coll.config.c_factor) * BigInt(debt.config.l_factor)) / S7 };
}
