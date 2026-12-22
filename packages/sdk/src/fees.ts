/**
 * What a call costs in network fees. A Soroban call pays rent for the storage it writes or extends, and the
 * network raises the price of rent as its storage fills up, so the same call can cost 0.1 XLM one day and 15 the next.
 */
import { Horizon } from "@stellar/stellar-sdk";
import { MochlosError } from "./errors.js";
import type { MochlosNetwork } from "./network.js";

const XLM = 10_000_000n;
/** The fee field of a transaction is an unsigned 32-bit number of stroops: 429.4967295 XLM. */
export const MAX_FEE = 4_294_967_295n;
/** Added to every simulated fee on top of 25%. The network returns what a call does not use. */
export const FLAT_MARGIN = 2n * XLM;
const INCLUSION = 100n;

export interface NetworkCost {
  /** What the simulation says the call costs, in stroops. */
  fee: bigint;
  /** The most the signed transaction lets the network take. */
  max: bigint;
  /** Dearer than any transaction can pay. */
  tooHigh: boolean;
}

/** The fee to show and the fee to sign for a simulated resource fee. `times` widens the margin for a second try. */
export function networkCost(resourceFee: bigint, times: bigint = 1n): NetworkCost {
  const fee = resourceFee + INCLUSION;
  const want = fee + (resourceFee / 4n + FLAT_MARGIN) * times;
  return { fee, max: want > MAX_FEE ? MAX_FEE : want, tooHigh: fee > MAX_FEE };
}

export const xlm = (stroops: bigint) => (Number(stroops) / 1e7).toFixed(2);

/** The network fee cannot be paid: the call is dearer than a transaction can carry, or the account holds too little XLM. */
export class FeeError extends MochlosError {
  constructor(
    message: string,
    readonly why: "limit" | "balance",
  ) {
    super(message);
    this.name = "FeeError";
  }
}

export const feeLimitText = (fee: bigint) => `Testnet storage is too dear right now: this needs ${xlm(fee)} XLM and a transaction can carry ${xlm(MAX_FEE)}.`;

/** True when a transaction failed only because rent rose past the refundable part of its fee. */
export function refundableTooLow(resultXdr: unknown): boolean {
  const r = resultXdr as { result?: { results?: { tr?: { invokeHostFunctionResult?: { type?: string } } }[] } } | undefined;
  return r?.result?.results?.[0]?.tr?.invokeHostFunctionResult?.type === "invokeHostFunctionInsufficientRefundableFee";
}

/** XLM an account can spend on fees, in stroops: its balance less the reserve and open offers. Undefined if Horizon does not answer. */
export async function spendableXlm(net: MochlosNetwork, account: string): Promise<bigint | undefined> {
  try {
    const a = await new Horizon.Server(net.horizonUrl).loadAccount(account);
    const b = a.balances.find((x) => x.asset_type === "native");
    if (!b) return undefined;
    const units = (s: string) => BigInt(s.replace(".", ""));
    const more = a as unknown as { num_sponsoring?: number; num_sponsored?: number };
    const entries = BigInt(2 + a.subentry_count + (more.num_sponsoring ?? 0) - (more.num_sponsored ?? 0));
    const left = units(b.balance) - (entries * XLM) / 2n - units((b as { selling_liabilities?: string }).selling_liabilities ?? "0.0000000");
    return left > 0n ? left : 0n;
  } catch {
    return undefined;
  }
}
