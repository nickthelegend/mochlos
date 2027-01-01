/**
 * The 40 markets of Mochlos Trade: what they are, which exchanges each price comes from, and the settings we give the contract.
 * What counts is what the contract says (`Trade.markets()`): this list is where its settings come from (scripts/perps-markets.sh),
 * and what a page needs besides: names, order books and candles. How the numbers were chosen: docs/MARKETS.md.
 */
export type PerpExchange = "KRAKEN" | "GATE" | "HYPERLIQUID" | "ASTER" | "RAYDIUM";
export type PerpGroup = "ETF" | "Metals" | "Stock";

/** Where one exchange shows a market. Kraken: a token of the share. Gate, Hyperliquid (trade.xyz) and Aster: a perpetual future. */
export interface PerpSource {
  exchange: PerpExchange;
  /** Its name there. */
  symbol: string;
  /** Gate's GLD and Raydium's are tokens on a spot market. */
  spot?: boolean;
}

/** Limits of a market with a pool of its own, as shares of that pool, and the USDC up to which the pool counts for them. */
export interface OwnPool {
  largestBps: number;
  totalBps: number;
  netBps: number;
  /** Whole USDC. Times `netBps` it is never more than the one pool of 300,000 USDC allows in this market today. */
  counted: number;
  /** What we put in on testnet, in whole USDC. */
  seed: number;
}

export interface PerpMarket {
  id: string;
  name: string;
  group: PerpGroup;
  /** Whole numbers: 50 is 50x. */
  maxLeverage: number;
  /** Two or three, never one. */
  sources: PerpSource[];
  /** Hundredths of a percent, as in the contract. */
  toleranceBps: number;
  spreadBps: number;
  largestBps: number;
  totalBps: number;
  netBps: number;
  /** The same where every market has its own pool, which is much smaller than the one of all. */
  own: OwnPool;
  /** A public order book of one of its sources. */
  book: { exchange: "Kraken" | "Hyperliquid" | "Gate"; symbol: string; ws: string };
  /** Candles from Gate, in USDT: `${api}?${param}=${symbol}&interval=1h`. Rows are objects {t,o,h,l,c}; on the spot market they are lists. */
  candles: { api: string; param: "contract" | "currency_pair"; symbol: string };
  priceDecimals: number;
}

/** How far the exchanges may lie apart: the same for all, so the charts' medians are the contract's. */
const TOLERANCE = 25;
/** Shares of the pool: the largest position, all of a market, longs minus shorts. */
const LIMITS = { wide: [2_000, 6_000, 3_000], usual: [600, 2_000, 1_000], small: [300, 1_000, 500] } as const;
/**
 * With a pool for each market the shares are larger, because the pool is smaller: a stake of 100 USDC at the market's most still fits
 * into what we put in, on both sides and twice. `counted` keeps the sum in USDC where it was with the one pool, however much comes in.
 */
const OWN = {
  wide: { largestBps: 5_000, totalBps: 20_000, netBps: 10_000, counted: 90_000, seed: 10_000 },
  usual: { largestBps: 5_000, totalBps: 20_000, netBps: 10_000, counted: 30_000, seed: 5_000 },
  small: { largestBps: 3_000, totalBps: 20_000, netBps: 10_000, counted: 15_000, seed: 5_000 },
} as const satisfies Record<keyof typeof LIMITS, OwnPool>;
const GATE: Record<string, string> = { TQQQ: "TQQQX", GOLD: "XAU", SILVER: "XAG" };
const ASTER: Record<string, string> = { GOLD: "XAU", SILVER: "XAG" };

/** K: Kraken. G: Gate. S: Gate's spot market. H: Hyperliquid. A: Aster. R: Raydium. */
const source = (from: string, id: string): PerpSource =>
  from === "K" ? { exchange: "KRAKEN", symbol: `${id}x/USD`, spot: true }
  : from === "G" ? { exchange: "GATE", symbol: `${GATE[id] ?? id}_USDT` }
  : from === "S" ? { exchange: "GATE", symbol: `${id}X_USDT`, spot: true }
  : from === "H" ? { exchange: "HYPERLIQUID", symbol: `xyz:${id}` }
  : from === "A" ? { exchange: "ASTER", symbol: `${ASTER[id] ?? id}USDT` }
  : { exchange: "RAYDIUM", symbol: `${id}x/USDC`, spot: true };

type Row = [id: string, name: string, group: PerpGroup, leverage: number, from: string, limits: keyof typeof LIMITS, spreadBps?: number];
const ROWS: Row[] = [
  ["SPY", "S&P 500 (SPDR)", "ETF", 50, "KGA", "wide"],
  ["QQQ", "Nasdaq 100 (Invesco)", "ETF", 50, "KGA", "wide"],
  ["IWM", "Russell 2000 (iShares)", "ETF", 25, "GA", "usual"],
  ["EWJ", "Japan (iShares)", "ETF", 25, "GHA", "usual"],
  ["XLE", "Energy (SPDR)", "ETF", 20, "GHA", "usual", 7],
  ["EWY", "South Korea (iShares)", "ETF", 20, "GHA", "usual"],
  ["EWZ", "Brazil (iShares)", "ETF", 20, "GHA", "usual"],
  ["EWT", "Taiwan (iShares)", "ETF", 15, "GHA", "usual"],
  ["SMH", "Semiconductors (VanEck)", "ETF", 15, "GH", "usual"],
  ["TLT", "20+ year Treasuries (iShares)", "ETF", 10, "GH", "usual"],
  ["URNM", "Uranium miners (Sprott)", "ETF", 10, "GHA", "small", 16],
  ["DRAM", "Memory chips (Roundhill)", "ETF", 10, "GHA", "small"],
  ["TQQQ", "Nasdaq 100, 3x (ProShares)", "ETF", 10, "GHA", "small", 1],
  ["SOXL", "Semiconductors, 3x (Direxion)", "ETF", 5, "GHA", "small"],
  ["SOXS", "Semiconductors, 3x short (Direxion)", "ETF", 5, "GHA", "small"],
  ["KORU", "South Korea, 3x (Direxion)", "ETF", 5, "GHA", "small"],
  ["GOLD", "Gold, one ounce", "Metals", 50, "GHA", "wide"],
  ["SILVER", "Silver, one ounce", "Metals", 25, "GHA", "usual"],
  ["GLD", "Gold shares (SPDR)", "Metals", 10, "KSR", "usual", 5],
  ["NVDA", "Nvidia", "Stock", 25, "KGH", "usual"],
  ["AAPL", "Apple", "Stock", 25, "KGH", "usual"],
  ["MSFT", "Microsoft", "Stock", 25, "GHA", "usual"],
  ["AMZN", "Amazon", "Stock", 25, "KGH", "usual"],
  ["GOOGL", "Alphabet", "Stock", 25, "KGH", "usual"],
  ["META", "Meta", "Stock", 25, "KGH", "usual"],
  ["TSLA", "Tesla", "Stock", 20, "KGH", "usual"],
  ["AVGO", "Broadcom", "Stock", 20, "GHA", "usual"],
  ["TSM", "TSMC", "Stock", 20, "GHA", "usual"],
  ["NFLX", "Netflix", "Stock", 20, "GHA", "usual"],
  ["ORCL", "Oracle", "Stock", 15, "GHA", "small"],
  ["AMD", "AMD", "Stock", 15, "KGH", "small"],
  ["MU", "Micron", "Stock", 10, "GHA", "small"],
  ["INTC", "Intel", "Stock", 10, "GHA", "small"],
  ["PLTR", "Palantir", "Stock", 10, "GHA", "small"],
  ["SPCX", "SpaceX", "Stock", 10, "KGH", "small"],
  ["MSTR", "Strategy", "Stock", 10, "KGH", "small"],
  ["COIN", "Coinbase", "Stock", 10, "KGH", "small"],
  ["HOOD", "Robinhood", "Stock", 10, "KGH", "small"],
  ["CRCL", "Circle", "Stock", 10, "KGH", "small"],
  ["SNDK", "Sandisk", "Stock", 10, "KGH", "small"],
];

const GATE_API = "https://api.gateio.ws/api/v4";
export const PERP_MARKETS: readonly PerpMarket[] = ROWS.map(([id, name, group, maxLeverage, from, limits, spreadBps = 0]) => {
  const sources = [...from].map((f) => source(f, id)), at = (e: PerpExchange) => sources.find((s) => s.exchange === e)?.symbol;
  const [largestBps, totalBps, netBps] = LIMITS[limits], kraken = at("KRAKEN"), hyperliquid = at("HYPERLIQUID"), gate = at("GATE")!;
  return {
    id, name, group, maxLeverage, sources, toleranceBps: TOLERANCE, spreadBps, largestBps, totalBps, netBps, own: OWN[limits],
    book: kraken ? { exchange: "Kraken", symbol: kraken, ws: "wss://ws.kraken.com/v2" } : hyperliquid ? { exchange: "Hyperliquid", symbol: hyperliquid, ws: "wss://api.hyperliquid.xyz/ws" } : { exchange: "Gate", symbol: gate, ws: "wss://fx-ws.gateio.ws/v4/ws/usdt" },
    candles: from.includes("S") ? { api: `${GATE_API}/spot/candlesticks`, param: "currency_pair", symbol: gate } : { api: `${GATE_API}/futures/usdt/candlesticks`, param: "contract", symbol: gate },
    priceDecimals: id === "KORU" ? 3 : 2,
  };
});
export const perpMarket = (id: string) => PERP_MARKETS.find((m) => m.id === id);
