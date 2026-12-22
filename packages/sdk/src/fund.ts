import { ContractHandle, type Sent, type Signer } from "./chain.js";
import { assetInfo } from "./assets.js";
import { FUND_ERRORS } from "./errors.js";
import type { MochlosNetwork } from "./network.js";

export interface FundInfo {
  /** URL key: the token symbol, with "-V1" on the first set of contracts. */
  key: string;
  /** Token symbol on chain. */
  symbol: string;
  id: string;
  /** 2: cranks earn a bounty and drift can be re-centred. 1: the first set, still live. */
  version: 1 | 2;
  name: string;
  /** Exposure asset: an `AssetInfo` id. */
  assetId: "XLM" | "BTC" | "ETH" | "GOLD";
  /** Exposure asset label. */
  asset: string;
  target: number;
  band: [number, number];
  ripcord: number;
  long: boolean;
  /** The collateral or debt asset is a token we issue on testnet, priced by the real Reflector feed. */
  standIn: boolean;
}

type Shape = Pick<FundInfo, "target" | "band" | "ripcord" | "long">;
const LONG3: Shape = { target: 3, band: [2.85, 3.15], ripcord: 3.6, long: true };
const LONG2: Shape = { target: 2, band: [1.9, 2.1], ripcord: 2.4, long: true };
const SHORT2: Shape = { target: -2, band: [-2.1, -1.9], ripcord: -2.4, long: false };

/** Every fund, the current set first. */
export function funds(net: MochlosNetwork): FundInfo[] {
  const d = net.d;
  const f = (symbol: string, id: string, version: 1 | 2, assetId: FundInfo["assetId"], shape: Shape): FundInfo => {
    const asset = assetInfo(assetId).label;
    return {
      key: version === 1 ? `${symbol}-V1` : symbol,
      symbol,
      id,
      version,
      name: `${shape.target}x ${asset}`,
      assetId,
      asset,
      ...shape,
      standIn: assetId !== "XLM",
    };
  };
  return [
    f("XLM3L", d.v2_fund_XLM3L, 2, "XLM", LONG3),
    f("BTC3L", d.v2_fund_BTC3L, 2, "BTC", LONG3),
    f("ETH3L", d.v2_fund_ETH3L, 2, "ETH", LONG3),
    f("XLM2S", d.v2_fund_XLM2S, 2, "XLM", SHORT2),
    f("BTC2S", d.v2_fund_BTC2S, 2, "BTC", SHORT2),
    f("GOLD2L", d.v2_fund_GOLD2L, 2, "GOLD", LONG2),
    f("XLM3L", d.fund_XLM3L, 1, "XLM", LONG3),
    f("XLM2S", d.fund_XLM2S, 1, "XLM", SHORT2),
    f("GOLD2L", d.fund_GOLD2L, 1, "GOLD", LONG2),
  ];
}

export const poolOf = (net: MochlosNetwork, f: Pick<FundInfo, "version">) => (f.version === 1 ? net.d.pool : net.d.v2_pool);
export const deskOf = (net: MochlosNetwork, f: Pick<FundInfo, "version">) => (f.version === 1 ? net.d.desk : net.d.v2_desk);
export const adapterOf = (net: MochlosNetwork, f: Pick<FundInfo, "version">) => (f.version === 1 ? net.d.oracleAdapter : net.d.v2_adapter);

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
  /** Version 2 only. */
  crank_bps?: number;
  period?: bigint;
  min_drift_bps?: number;
  max_age: bigint;
  name: string;
  symbol: string;
}

/** What a crank would do right now (version 2 funds). */
export interface CrankView {
  due: "none" | "schedule" | "band" | "ripcord";
  grow: boolean;
  trade: bigint;
  bounty: bigint;
  drift_bps: number;
  last: bigint;
  next: bigint;
  fresh: boolean;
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
  /** What is open to crank and what it pays. The first funds pay only past the ripcord. */
  async crank(): Promise<CrankView> {
    if (this.info.version === 2) return this.h.read<CrankView>("crank");
    const [s, c] = await Promise.all([this.snapshot(), this.config()]);
    const st = s.wind_down ? "in-band" : bandState(s, c);
    const due = st === "ripcord" ? "ripcord" : st === "relever" || st === "delever" ? "band" : "none";
    const lev = s.leverage < 0n ? -s.leverage : s.leverage;
    const want = (s.nav * c.target) / 10_000_000n;
    const have = c.long ? s.collateral_value : s.debt_value;
    return {
      due,
      grow: have < want,
      trade: have < want ? want - have : have - want,
      bounty: due === "ripcord" ? (s.nav * BigInt(c.bounty_bps)) / 10_000n : 0n,
      drift_bps: s.nav > 0n ? Number(((lev > c.target ? lev - c.target : c.target - lev) * 10_000n) / c.target) : 0,
      last: 0n,
      next: 0n,
      fresh: s.fresh,
    };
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
