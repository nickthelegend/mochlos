import { ContractHandle, type Sent, type Signer } from "./chain.js";
import { FUND_ERRORS } from "./errors.js";
import type { MochlosNetwork } from "./network.js";

export interface FundInfo {
  key: "XLM3L" | "XLM2S" | "GOLD2L";
  id: string;
  name: string;
  /** Exposure asset label. */
  asset: "XLM" | "Gold";
  target: number;
  band: [number, number];
  ripcord: number;
  long: boolean;
  /** The gold fund's collateral is a token we issue, priced by Reflector XAU. */
  standIn: boolean;
}

export function funds(net: MochlosNetwork): FundInfo[] {
  return [
    { key: "XLM3L", id: net.d.fund_XLM3L, name: "3x XLM", asset: "XLM", target: 3, band: [2.85, 3.15], ripcord: 3.6, long: true, standIn: false },
    { key: "XLM2S", id: net.d.fund_XLM2S, name: "-2x XLM", asset: "XLM", target: -2, band: [-2.1, -1.9], ripcord: -2.4, long: false, standIn: false },
    { key: "GOLD2L", id: net.d.fund_GOLD2L, name: "2x Gold", asset: "Gold", target: 2, band: [1.9, 2.1], ripcord: 2.4, long: true, standIn: true },
  ];
}

export interface FundSnapshot {
  collateral: bigint;
  debt: bigint;
  idle_collateral: bigint;
  idle_debt: bigint;
  collateral_price: bigint;
  debt_price: bigint;
  collateral_value: bigint;
  debt_value: bigint;
  nav: bigint;
  supply: bigint;
  nav_per_share: bigint;
  leverage: bigint;
  price_time: bigint;
  fresh: boolean;
  wind_down: boolean;
}

export interface FundConfig {
  admin: string;
  pool: string;
  desk: string;
  oracle: string;
  usdc: string;
  collateral: string;
  debt: string;
  long: boolean;
  target: bigint;
  band_lo: bigint;
  band_hi: bigint;
  ripcord: bigint;
  bounty_bps: number;
  max_age: bigint;
  name: string;
  symbol: string;
}

export type BandState = "in-band" | "relever" | "delever" | "ripcord" | "empty" | "stale";

/** What a keeper should do with this snapshot. */
export function bandState(s: FundSnapshot, c: Pick<FundConfig, "band_lo" | "band_hi" | "ripcord">): BandState {
  if (s.supply === 0n) return "empty";
  if (!s.fresh) return "stale";
  const l = s.leverage < 0n ? -s.leverage : s.leverage;
  if (l >= c.ripcord) return "ripcord";
  if (l > c.band_hi) return "delever";
  if (l < c.band_lo) return "relever";
  return "in-band";
}

export class Fund {
  private constructor(
    readonly h: ContractHandle,
    readonly info: FundInfo,
  ) {}

  static async connect(net: MochlosNetwork, info: FundInfo, signer?: Signer) {
    return new Fund(await ContractHandle.connect(net, info.id, FUND_ERRORS, signer), info);
  }

  snapshot() {
    return this.h.read<FundSnapshot>("snapshot");
  }
  config() {
    return this.h.read<FundConfig>("config");
  }
  balance(id: string) {
    return this.h.read<bigint>("balance", { id });
  }
  mint(to: string, usdcIn: bigint, minShares = 0n): Promise<Sent<bigint>> {
    return this.h.write("mint", { to, usdc_in: usdcIn, min_shares: minShares });
  }
  redeem(from: string, shares: bigint, minUsdc = 0n): Promise<Sent<bigint>> {
    return this.h.write("redeem", { from, shares, min_usdc: minUsdc });
  }
  rebalance(caller: string): Promise<Sent<bigint>> {
    return this.h.write("rebalance", { caller });
  }
  ripcord(caller: string): Promise<Sent<bigint>> {
    return this.h.write("ripcord", { caller });
  }
  unwind(caller: string): Promise<Sent<bigint>> {
    return this.h.write("unwind", { caller });
  }
  setWindDown(on: boolean): Promise<Sent<void>> {
    return this.h.write("set_wind_down", { on });
  }
}
