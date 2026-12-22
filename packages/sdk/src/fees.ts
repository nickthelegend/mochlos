/**
 * What a call costs in network fees, and who can pay it. A Soroban call pays rent for the storage it writes or extends,
 * and the network raises the price of rent as its storage fills up: the same call can cost 0.1 XLM one day and 700 the next.
 * So there is no fixed cap here. The limit is what the paying account can hold after its top-ups.
 */
import type { rpc } from "@stellar/stellar-sdk";
import { MochlosError } from "./errors.js";
import { spendable } from "./fee-bump.js";
import { topUpsFor, topUpsUsed } from "./top-up.js";

export const INCLUSION = 100n;

export interface Offer {
  /** What the simulation says the call costs, in stroops. */
  fee: bigint;
  /** The most the signed transaction lets the network take. */
  max: bigint;
}
export interface NetworkCost extends Offer {
  /** Extra test XLM the paying account needs first, in top-ups of 10,000. Undefined: more than it may have. */
  topUps?: number;
}

/**
 * The fee to show and the fee to sign for a simulated resource fee: 5% more, because the price moves with every ledger.
 * The simulation already leaves room of its own, and the network gives back what a call does not use. `times` widens
 * the margin for a second try.
 */
export function networkCost(resourceFee: bigint, times: bigint = 1n): Offer {
  const fee = resourceFee + INCLUSION;
  return { fee, max: fee + (resourceFee / 20n) * times };
}

export const xlm = (stroops: bigint) => {
  // a call right after somebody else's pays no rent: 0.0049, not 0.00
  const digits = stroops >= 1_000n * 10_000_000n ? 0 : stroops < 100_000n ? 4 : 2;
  return (Number(stroops) / 1e7).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
};

/** The network fee is more than this account can pay, even after every top-up it may have. Nothing was sent. */
export class FeeError extends MochlosError {
  constructor(readonly fee: bigint) {
    super(`Too dear today: ${xlm(fee)} XLM in fees.`);
    this.name = "FeeError";
  }
}

/** How many top-ups `account` needs before it can offer `max` stroops. Undefined: more than it may have. */
export async function topUpsNeeded(server: rpc.Server, account: string, max: bigint): Promise<number | undefined> {
  const short = max - (await spendable(server, account));
  return short > 0n ? topUpsFor(short, await topUpsUsed(account)) : 0;
}

/** True when a transaction failed only because rent rose past the refundable part of its fee, inside a fee bump or not. */
export function refundableTooLow(resultXdr: unknown): boolean {
  type Result = { results?: { tr?: { invokeHostFunctionResult?: { type?: string } } }[]; innerResultPair?: { result?: { result?: Result } } };
  const r = (resultXdr as { result?: Result } | undefined)?.result;
  const own = r?.innerResultPair?.result?.result ?? r;
  return own?.results?.[0]?.tr?.invokeHostFunctionResult?.type === "invokeHostFunctionInsufficientRefundableFee";
}
