/** How a fund or an asset is named and drawn, everywhere in the app. */
import { assetInfo, type FundInfo } from "@mochlos/sdk";
import { liquidationLeverage, type FundView, type Pools } from "../lib/chain";
import { n7 } from "../lib/format";
import { TapLink } from "../motion/kit";
import { fundState } from "./BandGauge";
import { Lever } from "./Lever";
import { Chip, Num, Shimmer } from "./primitives";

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

/** A fund's lever at its live tilt. */
export function FundLever({ view, pools, marks, className }: { view: FundView; pools?: Pools; marks?: boolean; className?: string }) {
  const { info, snap, cfg } = view;
  const liq = liquidationLeverage(info, pools);
  return (
    <Lever
      className={className}
      label={`${leverLabel(view)}${liq ? `, Blend would liquidate at ${liq.toFixed(1)}` : ""}`}
      value={snap && snap.supply > 0n ? Math.abs(n7(snap.leverage)) : undefined}
      target={Math.abs(info.target)}
      long={info.long}
      marks={marks && cfg ? { lo: n7(cfg.band_lo), hi: n7(cfg.band_hi), ripcord: n7(cfg.ripcord) } : undefined}
    />
  );
}

/** Fund card: the lever at its live tilt is the face of the card. */
export function FundCard({ view, i = 0 }: { view: FundView; i?: number }) {
  const { info, snap, error } = view;
  const st = fundState(view);
  return (
    <TapLink i={i} press={0.985} className="fcard" to={fundPath(info.key)} aria-label={`${fundName(info)}: open the fund`}>
      <div className="fcard-stage">
        <FundLever view={view} />
      </div>
      <div className="fcard-body">
        <div className="fcard-head">
          <FundGlyph info={info} size={44} />
          <h3>{fundName(info)}</h3>
          <Chip tone={st.tone} dot>
            {st.text}
          </Chip>
        </div>
        <p>{fundPlain(info)}</p>
        <dl className="fcard-nums">
          <div>
            <dt>Price per share</dt>
            <dd>{snap ? <Num value={n7(snap.nav_per_share)} digits={4} prefix="$" /> : error ? <span className="err-text">can't read</span> : <Shimmer w={110} h={26} />}</dd>
          </div>
          <div>
            <dt>Leverage now</dt>
            <dd>{snap ? <Num value={Math.abs(n7(snap.leverage))} digits={2} prefix={info.long ? "" : "−"} suffix="×" /> : <Shimmer w={70} h={26} />}</dd>
          </div>
        </dl>
      </div>
    </TapLink>
  );
}
