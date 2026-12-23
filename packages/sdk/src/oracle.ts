import { assetInfo } from "./assets.js";
import { ContractHandle } from "./chain.js";
import type { MochlosNetwork } from "./network.js";
import { FEEDS } from "./network.js";

export interface PricePoint {
  price: bigint;
  timestamp: bigint;
}

/** Reads a price feed directly (simulation only): Reflector, or our stock feed, which speaks the same interface. */
export class PriceFeed {
  private constructor(
    readonly h: ContractHandle,
    readonly ticker: string,
  ) {}

  static async connect(net: MochlosNetwork, feed: string, ticker: string) {
    return new PriceFeed(await ContractHandle.connect(net, feed, {}), ticker);
  }

  /** The feed behind an `AssetInfo` id (SPY, NVDA, XLM, GOLD…). */
  static of(net: MochlosNetwork, id: string) {
    const a = assetInfo(id);
    return PriceFeed.connect(net, FEEDS[a.feed], a.ticker);
  }

  private get asset() {
    return { tag: "Other", values: [this.ticker] };
  }

  async last(): Promise<PricePoint | null> {
    const r = await this.h.read<PricePoint | undefined>("lastprice", { asset: this.asset });
    return r ? { price: BigInt(r.price), timestamp: BigInt(r.timestamp) } : null;
  }

  /** Newest first. Reflector's testnet feeds return nothing above ~20 records; the stock feed starts with none. */
  async history(records = 20): Promise<PricePoint[]> {
    const r = await this.h.read<PricePoint[] | undefined>("prices", { asset: this.asset, records: Math.min(20, records) });
    return (r ?? []).map((p) => ({ price: BigInt(p.price), timestamp: BigInt(p.timestamp) }));
  }
}

/** Annualised realised vol from newest-first points (same formula as the notes contract). */
export function realisedVol(points: PricePoint[]): number | null {
  if (points.length < 3) return null;
  let sumSq = 0;
  let sumDt = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a.timestamp <= b.timestamp || a.price <= 0n || b.price <= 0n) continue;
    const r = Math.log(Number(a.price) / Number(b.price));
    sumSq += r * r;
    sumDt += Number(a.timestamp - b.timestamp);
  }
  if (sumDt === 0) return null;
  return Math.sqrt((sumSq / sumDt) * 31_536_000);
}
