/** Where a market's price comes from, and so whose trades, candles and order book the page shows. The list is the SDK's. */
import { perpMarket } from "@mochlos/sdk";

export type Venue = "Kraken" | "Hyperliquid" | "Gate";
export interface Sources {
  /** A token of the share, e.g. SPYx/USD. */
  kraken?: string;
  /** A perpetual future of trade.xyz. */
  hyper?: string;
  /** A perpetual future, or a token on the spot market. */
  gate: { symbol: string; spot: boolean };
  book: Venue;
  /** In the order of the price: "Kraken, Gate and Hyperliquid". */
  names: string;
}
const SAY: Record<string, string> = { KRAKEN: "Kraken", GATE: "Gate", HYPERLIQUID: "Hyperliquid", ASTER: "Aster", RAYDIUM: "Raydium" };
const made = new Map<string, Sources>();
export function sourcesOf(id: string): Sources {
  let s = made.get(id);
  if (!s) {
    const m = perpMarket(id), at = (e: string) => m?.sources.find((x) => x.exchange === e);
    const names = m?.sources.map((x) => SAY[x.exchange] ?? x.exchange) ?? ["Kraken", "Gate"];
    s = m
      ? { kraken: at("KRAKEN")?.symbol, hyper: at("HYPERLIQUID")?.symbol, gate: { symbol: m.candles.symbol, spot: m.candles.param === "currency_pair" }, book: m.book.exchange, names: "" }
      : { kraken: `${id}x/USD`, gate: { symbol: `${id.replace(".", "")}X_USDT`, spot: true }, book: "Kraken", names: "" };
    s.names = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
    made.set(id, s);
  }
  return s;
}
/** "SPYx on Kraken", "XLE perp on Gate": what is traded there, and where. */
export const tradedOn = (id: string, venue: Venue) => `${id}${venue === "Kraken" || (venue === "Gate" && sourcesOf(id).gate.spot) ? "x" : " perp"} on ${venue}`;

const GATE = "https://api.gateio.ws/api/v4";
/** Gate's public API has one address for tokens and another for perpetuals. */
export const gateUrl = (id: string, what: "tickers" | "candlesticks" | "order_book", more: Record<string, string | number> = {}) => {
  const { symbol, spot } = sourcesOf(id).gate;
  const q = new URLSearchParams({ [spot ? "currency_pair" : "contract"]: symbol, ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, String(v)])) });
  return `${GATE}/${spot ? "spot" : "futures/usdt"}/${what}?${q}`;
};
