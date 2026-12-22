import { ContractHandle, type Sent, type Signer } from "./chain.js";
import { ASSETS, type AssetKind } from "./assets.js";
import { NOTES_ERRORS } from "./errors.js";
import type { MochlosNetwork } from "./network.js";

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
  settle_price: bigint;
  payout: bigint;
}

export interface VaultState {
  assets: bigint;
  locked: bigint;
  free: bigint;
  shares: bigint;
  share_price: bigint;
  open_notes: number;
  premiums: bigint;
  payouts: bigint;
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

export interface NoteMarketInfo {
  id: string;
  label: string;
  name: string;
  kind: AssetKind | "stock";
  feed: string;
  live: boolean;
  slow?: boolean;
}

const FEED_NAME = { external: "Reflector crypto", fx: "Reflector FX" } as const;

/** Markets the app lists: every moving Reflector feed, plus stocks, which need a Pyth Pro key and are not on chain. */
export const NOTE_MARKETS: NoteMarketInfo[] = [
  ...ASSETS.map((a) => ({ id: a.id, label: a.label, name: a.name, kind: a.kind, feed: `${FEED_NAME[a.feed]} · ${a.ticker}`, live: true, slow: a.slow })),
  { id: "NDX", label: "Nasdaq-100", name: "Index", kind: "stock", feed: "Pyth Lazer · QQQ", live: false },
  { id: "AAPL", label: "Apple", name: "Stock", kind: "stock", feed: "Pyth Lazer · AAPL", live: false },
  { id: "NVDA", label: "Nvidia", name: "Stock", kind: "stock", feed: "Pyth Lazer · NVDA", live: false },
];

export const BLOCKED_REASON = "Setup required: Pyth Pro key";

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

  static async connect(net: MochlosNetwork, signer?: Signer) {
    return new Notes(await ContractHandle.connect(net, net.d.notes, NOTES_ERRORS, signer));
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
    return this.h.write("buy", await this.order(buyer, t, maxPremium));
  }
  /** What `buy` would cost in network fees right now. */
  async buyCost(buyer: string, t: NoteTerms, maxPremium?: bigint) {
    return this.h.cost("buy", await this.order(buyer, t, maxPremium));
  }
  settle(id: bigint): Promise<Sent<bigint>> {
    return this.h.write("settle", { id });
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
