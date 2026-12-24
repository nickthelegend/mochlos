import { type rpc, scValToNative } from "@stellar/stellar-sdk";
import { goodForBothEndings } from "./both-endings.js";
import { ContractHandle, type Sent, type Signer } from "./chain.js";
import { NOTES_ERRORS } from "./errors.js";
import type { MochlosNetwork } from "./network.js";
import { goodForNextNumbers } from "./next-numbers.js";

export interface NoteQuote {
  market: string;
  up: boolean;
  leverage: bigint;
  cap_bps: number;
  notional: bigint;
  spot: bigint;
  spot_time: bigint;
  realised_vol_bps: number;
  vol_bps: number;
  fair: bigint;
  premium: bigint;
  max_payout: bigint;
  expiry: bigint;
  history_points: number;
}

export interface Note {
  id: bigint;
  owner: string;
  market: string;
  up: boolean;
  leverage: bigint;
  cap_bps: number;
  notional: bigint;
  strike: bigint;
  premium: bigint;
  max_payout: bigint;
  vol_bps: number;
  opened: bigint;
  expiry: bigint;
  settled: boolean;
  /** 0 for a refunded note. */
  settle_price: bigint;
  /** What the owner got, or is owed: the payout, or the refunded premium. */
  payout: bigint;
  /** No price came, and the premium went back. Such a note is `settled` too. Undefined on the old contract. */
  refunded?: boolean;
}

export interface VaultState {
  assets: bigint;
  locked: bigint;
  free: bigint;
  shares: bigint;
  /** USDC per share, without the premiums that aren't earned yet (the old contract counts those too). */
  share_price: bigint;
  open_notes: number;
  premiums: bigint;
  payouts: bigint;
  /** The part of the open notes' premiums that the writers haven't earned yet. Undefined on the old contract. */
  unearned?: bigint;
}

/** How many of `have` shares the vault can pay out now. Rounded down, so that notes that lock the rest never refuse it. */
export function sharesOut(v: Pick<VaultState, "assets" | "free" | "shares" | "unearned">, have: bigint): bigint {
  const backing = v.assets - (v.unearned ?? 0n);
  if (backing <= 0n || v.free <= 0n) return 0n;
  const most = (v.free * v.shares) / backing;
  return have < most ? have : most;
}

export interface NoteTerms {
  /** Market id in the notes contract, e.g. "XLM" or "EUR". */
  market: string;
  up: boolean;
  /** 7 decimals, e.g. 30_000_000n for 3x */
  leverage: bigint;
  capBps: number;
  notional: bigint;
  tenorSeconds: number;
}

/** Payout of a note at a settlement price (mirrors the contract, 7-decimal USDC). */
export function payoutAt(n: Pick<Note, "up" | "strike" | "cap_bps" | "notional" | "leverage" | "max_payout">, settle: bigint): bigint {
  const mv = n.up ? settle - n.strike : n.strike - settle;
  if (mv <= 0n) return 0n;
  let ppb = (mv * 1_000_000_000n) / n.strike;
  const cap = BigInt(n.cap_bps) * 100_000n;
  if (ppb > cap) ppb = cap;
  const exposure = (n.notional * n.leverage) / 10_000_000n;
  const p = (exposure * ppb) / 1_000_000_000n;
  return p > n.max_payout ? n.max_payout : p;
}

export class Notes {
  private constructor(readonly h: ContractHandle) {}

  /** `id`: the notes contract to talk to, e.g. `notes_old`, the one before it. */
  static async connect(net: MochlosNetwork, signer?: Signer, id: string = net.d.notes) {
    return new Notes(await ContractHandle.connect(net, id, NOTES_ERRORS, signer));
  }

  /** The first contract sends every payout or doesn't settle at all: it has no `owed`, no `claim` and no `refund`. */
  private get old() {
    return this.h.contractId === (this.h.net.d as Record<string, string>).notes_old;
  }

  vault() {
    return this.h.read<VaultState>("vault");
  }
  quote(t: NoteTerms) {
    return this.h.read<NoteQuote>("quote", {
      market: t.market,
      up: t.up,
      leverage: t.leverage,
      cap_bps: t.capBps,
      notional: t.notional,
      tenor: BigInt(t.tenorSeconds),
    });
  }
  private async order(buyer: string, t: NoteTerms, maxPremium?: bigint) {
    return {
      buyer,
      market: t.market,
      up: t.up,
      leverage: t.leverage,
      cap_bps: t.capBps,
      notional: t.notional,
      tenor: BigInt(t.tenorSeconds),
      max_premium: maxPremium ?? ((await this.quote(t)).premium * 102n) / 100n,
    };
  }
  /** Buys at most `maxPremium` (default: quote + 2% for price moves between quote and inclusion). */
  async buy(buyer: string, t: NoteTerms, maxPremium?: bigint): Promise<Sent<bigint>> {
    return this.h.write("buy", await this.order(buyer, t, maxPremium), this.whateverNumber);
  }
  /** What `buy` would cost in network fees right now. */
  async buyCost(buyer: string, t: NoteTerms, maxPremium?: bigint) {
    return this.h.cost("buy", await this.order(buyer, t, maxPremium), this.whateverNumber);
  }
  private whateverNumber = (sim: rpc.Api.SimulateTransactionSuccessResponse) => goodForNextNumbers(this.h.contractId, "Note", scValToNative(sim.result!.retval) as bigint, sim);
  /** Resolves to the payout. If the owner couldn't receive it, it is in `owed` instead of their account. */
  async settle(id: bigint): Promise<Sent<bigint>> {
    return this.old ? this.h.write("settle", { id }) : this.end("settle", id);
  }
  /** Gives the premium back when no price came within 7 days of the note's end. Anyone may call it. */
  refund(id: bigint): Promise<Sent<bigint>> {
    return this.end("refund", id);
  }
  private async end(how: "settle" | "refund", id: bigint): Promise<Sent<bigint>> {
    const { owner } = await this.note(id);
    return this.h.write(how, { id }, (sim) => goodForBothEndings(this.h.net, this.h.contractId, owner, sim));
  }
  /** Sends an owner everything they are owed. Anyone may call it. */
  claim(owner: string): Promise<Sent<bigint>> {
    return this.h.write("claim", { owner });
  }
  /** USDC of settled notes that this owner couldn't receive yet. */
  async owed(owner: string): Promise<bigint> {
    return this.old ? 0n : this.h.read<bigint>("owed", { owner });
  }
  /** The same for all owners. It is in the contract, but not in `vault().assets`. */
  async owedTotal(): Promise<bigint> {
    return this.old ? 0n : this.h.read<bigint>("owed_total");
  }
  note(id: bigint) {
    return this.h.read<Note>("note", { id });
  }
  notesOf(owner: string) {
    return this.h.read<bigint[]>("notes_of", { owner });
  }
  openNotes() {
    return this.h.read<bigint[]>("open_notes");
  }
  nextId() {
    return this.h.read<bigint>("next_id");
  }
  lpShares(lp: string) {
    return this.h.read<bigint>("lp_shares", { lp });
  }
  deposit(lp: string, usdc: bigint): Promise<Sent<bigint>> {
    return this.h.write("deposit", { lp, usdc });
  }
  withdraw(lp: string, shares: bigint): Promise<Sent<bigint>> {
    return this.h.write("withdraw", { lp, shares });
  }
}
