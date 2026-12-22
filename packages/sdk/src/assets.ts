import type { MochlosNetwork } from "./network.js";
import { REFLECTOR } from "./network.js";

export type AssetKind = "crypto" | "fx" | "metal";

/** A price Reflector testnet really serves. `id` is the market id in the notes contract. */
export interface AssetInfo {
  id: string;
  label: string;
  name: string;
  kind: AssetKind;
  feed: keyof typeof REFLECTOR;
  /** Reflector's own symbol for it. */
  ticker: string;
  /** Floor under realised vol when the notes contract prices this market (bps a year). */
  volFloorBps: number;
  /** Reflector re-stamps this feed every 5 minutes but its value moves only a few times a day. */
  slow?: boolean;
}

const crypto = (id: string, name: string, volFloorBps = 5000): AssetInfo => ({ id, label: id, name, kind: "crypto", feed: "external", ticker: id, volFloorBps });
const fx = (id: string, name: string, volFloorBps: number, slow = false): AssetInfo => ({ id, label: id, name, kind: "fx", feed: "fx", ticker: id, volFloorBps, slow });

/** Every Reflector testnet feed that serves a moving price. `scripts/check-feeds.ts` checks the list on chain. */
export const ASSETS: AssetInfo[] = [
  crypto("XLM", "Stellar"),
  crypto("BTC", "Bitcoin", 4000),
  crypto("ETH", "Ethereum"),
  crypto("SOL", "Solana", 6000),
  crypto("XRP", "XRP"),
  crypto("ADA", "Cardano", 6000),
  crypto("AVAX", "Avalanche", 6000),
  crypto("LINK", "Chainlink", 6000),
  crypto("DOT", "Polkadot", 6000),
  crypto("ATOM", "Cosmos", 6000),
  crypto("UNI", "Uniswap", 6000),
  { id: "EURC", label: "EURC", name: "Euro Coin", kind: "crypto", feed: "external", ticker: "EURC", volFloorBps: 900 },
  { id: "GOLD", label: "Gold", name: "Gold, one ounce", kind: "metal", feed: "fx", ticker: "XAU", volFloorBps: 1200, slow: true },
  fx("EUR", "Euro", 900),
  fx("GBP", "British pound", 1000),
  fx("CHF", "Swiss franc", 900),
  fx("CAD", "Canadian dollar", 800, true),
  fx("MXN", "Mexican peso", 1400, true),
  fx("BRL", "Brazilian real", 1600, true),
  fx("THB", "Thai baht", 900),
  fx("ARS", "Argentine peso", 2500),
];

/** Feeds Reflector lists that Mochlos does not, with the reason. */
export const UNLISTED_FEEDS: { ticker: string; feed: keyof typeof REFLECTOR; reason: string }[] = [
  { ticker: "USDC", feed: "external", reason: "Pegged to the dollar every note settles in" },
  { ticker: "USDT", feed: "external", reason: "Pegged to the dollar every note settles in" },
  { ticker: "DAI", feed: "external", reason: "Pegged, and Reflector serves it only now and then" },
  { ticker: "MATIC", feed: "external", reason: "Reflector lists the symbol but serves no price" },
];

export function assetInfo(id: string): AssetInfo {
  const a = ASSETS.find((x) => x.id === id);
  if (!a) throw new Error(`no Reflector asset called ${id}`);
  return a;
}

export const feedId = (a: Pick<AssetInfo, "feed">) => REFLECTOR[a.feed];

/** Token contract of an asset the funds hold; undefined for note-only markets. */
export function assetToken(net: MochlosNetwork, id: string): string | undefined {
  return (net.d as Record<string, string>)[`token_${id}`];
}
