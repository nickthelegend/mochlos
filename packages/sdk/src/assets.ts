import type { MochlosNetwork } from "./network.js";
import { FEEDS, type FeedKey } from "./network.js";

export type AssetKind = "etf" | "stock" | "crypto" | "fx" | "metal";

/** A price that testnet really serves. `id` is the market id in the notes contract. */
export interface AssetInfo {
  id: string;
  label: string;
  name: string;
  kind: AssetKind;
  feed: FeedKey;
  /** The feed's own symbol for it. */
  ticker: string;
  /** Floor under realised vol when the notes contract prices this market (bps a year). */
  volFloorBps: number;
  /** Reflector re-stamps this feed every 5 minutes but its value moves only a few times a day. */
  slow?: boolean;
}

const share = (kind: "etf" | "stock", id: string, name: string, volFloorBps: number): AssetInfo => ({ id, label: id, name, kind, feed: "stocks", ticker: id, volFloorBps });
const crypto = (id: string, name: string, volFloorBps = 5000): AssetInfo => ({ id, label: id, name, kind: "crypto", feed: "external", ticker: id, volFloorBps });
const fx = (id: string, name: string, volFloorBps: number, slow = false): AssetInfo => ({ id, label: id, name, kind: "fx", feed: "fx", ticker: id, volFloorBps, slow });

/** Every market, stocks and ETFs first. `check-feeds.ts` checks on chain that each has a price that moves. */
export const ASSETS: AssetInfo[] = [
  share("etf", "SPY", "S&P 500 ETF", 1500),
  share("etf", "QQQ", "Nasdaq-100 ETF", 2000),
  share("stock", "NVDA", "Nvidia", 4000),
  share("stock", "AAPL", "Apple", 2500),
  share("stock", "TSLA", "Tesla", 5000),
  share("etf", "GLD", "Gold ETF", 1500),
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
export const UNLISTED_FEEDS: { ticker: string; feed: FeedKey; reason: string }[] = [
  { ticker: "USDC", feed: "external", reason: "Pegged to the dollar every note settles in" },
  { ticker: "USDT", feed: "external", reason: "Pegged to the dollar every note settles in" },
  { ticker: "DAI", feed: "external", reason: "Pegged, and Reflector serves it only now and then" },
  { ticker: "MATIC", feed: "external", reason: "Reflector lists the symbol but serves no price" },
];

export function assetInfo(id: string): AssetInfo {
  const a = ASSETS.find((x) => x.id === id);
  if (!a) throw new Error(`no market called ${id}`);
  return a;
}

export const feedId = (a: Pick<AssetInfo, "feed">) => FEEDS[a.feed];
export const isShare = (id: string) => ["etf", "stock"].includes(assetInfo(id).kind);

/** Whose price it is, in the words we always use for it. */
export function priceSource(a: AssetInfo): string {
  if (a.feed !== "stocks") return `${a.name}: the price Reflector publishes.`;
  return `${a.ticker}x, the tokenized ${a.name}${a.kind === "stock" ? " share" : ""}: median of Kraken, Gate and Raydium. We run the three reporters. On mainnet: Pyth Pro.`;
}

/** Token contract of an asset the funds hold; undefined for note-only markets. */
export function assetToken(net: MochlosNetwork, id: string): string | undefined {
  return (net.d as Record<string, string>)[`token_${id}`];
}
