/**
 * What a ticker is called, which group it is in and how it is drawn. This is the one table to extend: a market the contract
 * lists works without an entry too, with its letters in a disc.
 */
import { ASSETS, type AssetInfo } from "@mochlos/sdk";

export type Group = "ETF" | "Stock" | "Metals";
export const GROUPS: Group[] = ["ETF", "Stock", "Metals"];
export const GROUP_NAME: Record<Group, string> = { ETF: "ETFs", Stock: "Stocks", Metals: "Gold & metals" };

interface Entry {
  name: string;
  group: Group;
  /** Our file in /logos. Without it the disc below shows the letters. */
  logo?: true;
  /** Colour of the disc: the issuer's. */
  disc?: string;
}
const etf = (name: string, disc: string, logo?: true): Entry => ({ name, group: "ETF", disc, logo });
const metal = (name: string, disc: string, logo?: true): Entry => ({ name, group: "Metals", disc, logo });
const stock = (name: string, logo?: true, disc?: string): Entry => ({ name, group: "Stock", disc, logo });

const SPDR = "#24307a", INVESCO = "#0d6f86", ISHARES = "#3b3b3f", VANGUARD = "#96151d", PROSHARES = "#1f5fa8", DIREXION = "#5a2d82", VANECK = "#1b5e4b";

const TABLE: Record<string, Entry> = {
  SPY: etf("S&P 500", SPDR, true),
  VOO: etf("S&P 500, Vanguard", VANGUARD),
  VTI: etf("All US stocks", VANGUARD),
  QQQ: etf("Nasdaq 100", INVESCO, true),
  TQQQ: etf("Nasdaq 100, 3x", PROSHARES),
  SQQQ: etf("Nasdaq 100, −3x", PROSHARES),
  DIA: etf("Dow Jones 30", SPDR),
  IWM: etf("Russell 2000", ISHARES),
  IJR: etf("US small companies", ISHARES),
  VUG: etf("US growth", VANGUARD),
  SMH: etf("Chip makers", VANECK),
  SOXX: etf("Chip makers, iShares", ISHARES),
  SOXL: etf("Chip makers, 3x", DIREXION),
  XLE: etf("US energy", SPDR),
  XOP: etf("Oil & gas", SPDR),
  XLF: etf("US banks", SPDR),
  XLK: etf("US technology", SPDR),
  ITA: etf("Defence", ISHARES),
  BOTZ: etf("Robots & AI", "#e0531f"),
  TLT: etf("Long US bonds", ISHARES),
  SGOV: etf("US T-bills", ISHARES),
  IBIT: etf("Bitcoin trust", ISHARES),
  ETHA: etf("Ether trust", ISHARES),
  BITX: etf("Bitcoin, 2x", "#d0751c"),
  EEM: etf("Emerging markets", ISHARES),
  IEMG: etf("Emerging markets core", ISHARES),
  VXUS: etf("World without the US", VANGUARD),
  VGK: etf("Europe", VANGUARD),
  FEZ: etf("Euro zone 50", SPDR),
  EWY: etf("South Korea", ISHARES),
  EWG: etf("Germany", ISHARES),
  EWJ: etf("Japan", ISHARES),
  KWEB: etf("China internet", "#8a1c2b"),
  URA: etf("Uranium", "#e0531f"),
  GDX: etf("Gold miners", VANECK),
  COPX: etf("Copper miners", "#e0531f"),

  GLD: metal("Gold", "#b08a26", true),
  IAU: metal("Gold, iShares", "#b08a26"),
  SLV: metal("Silver", "#7c8592"),
  PPLT: metal("Platinum", "#56707a"),
  PALL: metal("Palladium", "#7a6a56"),

  NVDA: stock("Nvidia", true),
  AAPL: stock("Apple", true),
  TSLA: stock("Tesla", true),
  MSFT: stock("Microsoft", true),
  GOOGL: stock("Alphabet", true),
  AMZN: stock("Amazon", true),
  META: stock("Meta", true),
  MSTR: stock("Strategy", true),
  COIN: stock("Coinbase", true),
  HOOD: stock("Robinhood", true),
  CRCL: stock("Circle", true),
  AMD: stock("AMD", true),
  INTC: stock("Intel", true),
  NFLX: stock("Netflix", true),
  PLTR: stock("Palantir", true),
  AVGO: stock("Broadcom", true),
  ORCL: stock("Oracle", true),
  TSM: stock("TSMC", undefined, "#c4161c"),
  ASML: stock("ASML", undefined, "#0f238c"),
  ARM: stock("Arm", true),
  MU: stock("Micron", undefined, "#0071b9"),
  SNDK: stock("SanDisk", undefined, "#e21f26"),
  MRVL: stock("Marvell", undefined, "#3a3a3e"),
  QCOM: stock("Qualcomm", true),
  IBM: stock("IBM", true),
  ADBE: stock("Adobe", true),
  CRM: stock("Salesforce", true),
  CSCO: stock("Cisco", true),
  DELL: stock("Dell", true),
  UBER: stock("Uber", true),
  PYPL: stock("PayPal", true),
  V: stock("Visa", true),
  JPM: stock("JPMorgan Chase", true),
  BAC: stock("Bank of America", true),
  GS: stock("Goldman Sachs", true),
  KO: stock("Coca-Cola", true),
  MCD: stock("McDonald's", true),
  WMT: stock("Walmart", true),
  RBLX: stock("Roblox", true),
  LLY: stock("Eli Lilly", undefined, "#d52b1e"),
  UNH: stock("UnitedHealth", undefined, "#00477b"),
  XOM: stock("Exxon Mobil", undefined, "#c8102e"),
  CVX: stock("Chevron", undefined, "#0b5ca8"),
  GME: stock("GameStop", undefined, "#b3131b"),
  MARA: stock("MARA", undefined, "#3a3a3e"),
  RIOT: stock("Riot", undefined, "#d9541e"),
  IREN: stock("IREN", undefined, "#1c6b4a"),
  CRWV: stock("CoreWeave", undefined, "#2741e7"),
  CRWD: stock("CrowdStrike", undefined, "#c5171c"),
  SMCI: stock("Supermicro", undefined, "#1d5fa6"),
  BABA: stock("Alibaba", undefined, "#d9541e"),
  APP: stock("AppLovin", undefined, "#2a5f9e"),
  BMNR: stock("BitMine", undefined, "#33415c"),
  "BRK.B": stock("Berkshire Hathaway", undefined, "#33266e"),
};

export interface Listing extends Entry {
  id: string;
  /** What the token that tracks it is called on Kraken and on Gate. */
  kraken: string;
  gate: string;
}
const KIND: Partial<Record<AssetInfo["kind"], Group>> = { etf: "ETF", stock: "Stock", metal: "Metals" };
const made = new Map<string, Listing>();
export function listing(id: string): Listing {
  let l = made.get(id);
  if (!l) {
    const known = ASSETS.find((a) => a.id === id);
    const e = TABLE[id] ?? { name: known?.name ?? id, group: (known && KIND[known.kind]) ?? "Stock" };
    l = { ...e, id, kraken: `${id}x/USD`, gate: `${id.replace(".", "")}X_USDT` };
    made.set(id, l);
  }
  return l;
}

/** The SDK's entry for a market, or one made from this table for a ticker the SDK doesn't know yet. */
export const assetOf = (id: string): AssetInfo =>
  ASSETS.find((a) => a.id === id) ?? { id, label: id, name: listing(id).name, kind: listing(id).group === "Stock" ? "stock" : "etf", feed: "stocks", ticker: id, volFloorBps: 0 };
