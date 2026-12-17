/** Component 1: the fund plate (card + row glyph). Numbers come from the fund's own snapshot. */
import type { CSSProperties } from "react";
import type { FundInfo } from "@mochlos/sdk";
import { Link } from "react-router-dom";
import type { FundView } from "../lib/chain";
import { n7 } from "../lib/format";
import { BandGauge, stateLabel } from "./BandGauge";
import { IconArrow } from "./icons";
import { Num, Shimmer, Stamp } from "./primitives";

export const FUND_META: Record<FundInfo["key"], { art: string; stamp: string; tone: "ink" | "down" | "gold"; line: string; group: "Crypto" | "Commodities" }> = {
  XLM3L: { art: "/art/3x.webp", stamp: "3× LONG XLM", tone: "ink", line: "XLM · Long 3× · Mochlos Blend pool", group: "Crypto" },
  XLM2S: { art: "/art/inverse.webp", stamp: "−2× SHORT XLM", tone: "down", line: "XLM · Short 2× · Mochlos Blend pool", group: "Crypto" },
  GOLD2L: { art: "/art/gold-2x.webp", stamp: "2× GOLD", tone: "gold", line: "Gold (XAU) · Long 2× · stand-in token", group: "Commodities" },
};

export const fundPath = (key: string) => `/funds/${key}`;

export function FundGlyph({ info, size = 44 }: { info: FundInfo; size?: number }) {
  return (
    <span className="glyph" style={{ width: size, height: size }} aria-hidden="true">
      <img src={FUND_META[info.key].art} alt="" width={size - 8} height={size - 8} loading="lazy" />
    </span>
  );
}

export function FundPlate({ view, liq, style }: { view: FundView; liq?: number; style?: CSSProperties }) {
  const { info, snap, cfg, state, error } = view;
  const m = FUND_META[info.key];
  const levAbs = snap ? Math.abs(n7(snap.leverage)) : undefined;
  return (
    <article className="plate" style={style}>
      <img className="plate-art" src={m.art} alt="" width={168} height={168} loading="lazy" />
      <Stamp tone={m.tone}>{m.stamp}</Stamp>
      <h3 className="plate-name">{fundName(info)}</h3>
      <p className="plate-line">{m.line}</p>
      <div className="plate-nav">
        <span className="plate-k">NAV / share</span>
        {snap ? <Num value={n7(snap.nav_per_share)} digits={4} prefix="$" className="plate-v" /> : error ? <span className="err-text">Can't read fund</span> : <Shimmer w={120} h={28} />}
      </div>
      <div className="plate-lev">
        <span className="mono">
          {levAbs !== undefined ? `${info.long ? "" : "−"}${levAbs.toFixed(2)}×` : "…"} · {stateLabel(state)}
        </span>
        {cfg && <BandGauge size="mini" value={levAbs} target={Math.abs(info.target)} lo={n7(cfg.band_lo)} hi={n7(cfg.band_hi)} ripcord={n7(cfg.ripcord)} liq={liq} state={state} />}
      </div>
      <Link className="plate-foot" to={fundPath(info.key)} aria-label={`Open ${info.name}`}>
        <span className="arrow-disc" aria-hidden="true">
          <IconArrow size={18} />
        </span>
        <span>Mint or redeem</span>
      </Link>
    </article>
  );
}

/** The capped-note plate that joins the fund fan on the landing. */
export function NotePlate({ premium, maxPayout, style }: { premium?: number; maxPayout?: number; style?: CSSProperties }) {
  return (
    <article className="plate plate-note" style={style}>
      <img className="plate-art" src="/art/cap.webp" alt="" width={168} height={168} loading="lazy" />
      <Stamp tone="teal">CAPPED NOTE</Stamp>
      <h3 className="plate-name">XLM up to +10%</h3>
      <p className="plate-line">1 day · 3× · 100 USDC notional</p>
      <div className="plate-nav">
        <span className="plate-k">Premium (contract quote)</span>
        {premium !== undefined ? <Num value={premium} digits={2} suffix=" USDC" className="plate-v" /> : <Shimmer w={120} h={28} />}
      </div>
      <div className="plate-lev">
        <span className="mono">{maxPayout !== undefined ? `max payout ${maxPayout.toFixed(2)} USDC, locked` : "…"}</span>
      </div>
      <Link className="plate-foot" to="/notes/XLM" aria-label="Open the XLM note market">
        <span className="arrow-disc" aria-hidden="true">
          <IconArrow size={18} />
        </span>
        <span>Price a note</span>
      </Link>
    </article>
  );
}

export const fundName = (info: Pick<FundInfo, "name">) => info.name.replace("x", "×").replace("-", "−");
