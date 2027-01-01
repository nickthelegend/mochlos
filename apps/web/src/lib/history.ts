/**
 * The line in the price charts: Gate's public candles, read by the visitor's own browser. The contracts never see them.
 * Our stock feed only began on Dec 23 2026 and Reflector's testnet keeps a day, too little for a week or a year.
 */
import type { AssetInfo } from "@mochlos/sdk";
import { listing } from "./listing";
import type { Pt } from "../ui/LineChart";
import { useLive } from "./store";

export type Range = "1D" | "1W" | "1M" | "1Y";
export const RANGES: Range[] = ["1D", "1W", "1M", "1Y"];
const STEP: Record<Range, [interval: string, limit: number]> = { "1D": ["5m", 288], "1W": ["1h", 168], "1M": ["4h", 180], "1Y": ["1d", 365] };

/** What it is called on Gate. Currencies and gold by the ounce are not there. */
export const gatePair = (a: AssetInfo) => (a.kind === "etf" || a.kind === "stock" ? listing(a.id).gate : a.kind === "crypto" && a.id !== "EURC" ? `${a.id}_USDT` : undefined);

async function candles(pair: string, range: Range): Promise<Pt[]> {
  const [interval, limit] = STEP[range];
  const r = await fetch(`https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${pair}&interval=${interval}&limit=${limit}`);
  if (!r.ok) throw new Error(`Gate answered ${r.status}`);
  const rows = (await r.json()) as string[][];
  const points = rows.map((x) => ({ t: Number(x[0]) * 1000, v: Number(x[2]) })).filter((p) => p.v > 0);
  if (points.length < 2) throw new Error("Gate has no history for it");
  return points;
}

export function useHistory(a: AssetInfo | null, range: Range) {
  const pair = a ? gatePair(a) : undefined;
  return useLive(pair ? `gate:${pair}:${range}` : null, () => candles(pair!, range), range === "1D" ? 60_000 : 300_000);
}

const DAYS = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const MONTHS = new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
export const dateOn = (range: Range) => (t: number) => (range === "1D" ? new Date(t).toISOString().slice(11, 16) : (range === "1Y" ? MONTHS : DAYS).format(t));
