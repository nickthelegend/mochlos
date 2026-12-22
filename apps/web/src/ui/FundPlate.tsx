/** How a fund or an asset is named and drawn, everywhere in the app. */
import { assetInfo, type FundInfo } from "@mochlos/sdk";
import type { FundView } from "../lib/chain";
import { n7 } from "../lib/format";

export const fundPath = (key: string) => `/funds/${key}`;
export const fundName = (info: Pick<FundInfo, "name">) => info.name.replace("x", "×").replace("-", "−");
/** Same, and says so when it is one of the first contracts. */
export const fundTitle = (info: FundInfo) => (info.version === 1 ? `${fundName(info)} (first version)` : fundName(info));
/** "Goes up 3% when Bitcoin goes up 1%". */
export const fundPlain = (info: FundInfo) => {
  const n = Math.abs(info.target);
  const what = info.assetId === "GOLD" ? "gold" : assetInfo(info.assetId).name;
  return info.long ? `Moves ${n}% for every 1% ${what} moves` : `Gains ${n}% for every 1% ${what} falls`;
};

const STOCKS = new Set(["NDX", "AAPL", "NVDA"]);

export function AssetLogo({ id, size = 40 }: { id: string; size?: number }) {
  return <img className="logo" src={`/logos/${STOCKS.has(id) ? "stock" : id.toLowerCase()}.svg`} alt="" width={size} height={size} decoding="async" />;
}

/** The asset's logo with the fund's multiplier on it. */
export function FundGlyph({ info, size = 44 }: { info: FundInfo; size?: number }) {
  return (
    <span className={`fglyph ${info.long ? "" : "is-short"}`} aria-hidden="true">
      <AssetLogo id={info.assetId} size={size} />
      <b>{`${info.long ? "" : "−"}${Math.abs(info.target)}×`}</b>
    </span>
  );
}

export function leverLabel(v: FundView) {
  const now = v.snap ? `${Math.abs(n7(v.snap.leverage)).toFixed(2)} times now` : "reading";
  return `${fundName(v.info)}: ${now}, target ${Math.abs(v.info.target)} times`;
}
