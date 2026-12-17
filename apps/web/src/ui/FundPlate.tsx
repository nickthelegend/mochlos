/** Fund cards and row glyphs. Numbers come from each fund's own snapshot. */
import type { CSSProperties } from "react";
import type { FundInfo } from "@mochlos/sdk";
import { Link } from "react-router-dom";
import type { FundView } from "../lib/chain";
import { n7 } from "../lib/format";
import { BandGauge, stateLabel } from "./BandGauge";
import { IconArrow } from "./icons";
import { Num, Shimmer, Stamp } from "./primitives";

export const FUND_META: Record<FundInfo["key"], { art: string; stamp: string; tone: "ink" | "down" | "gold"; line: string; group: "Crypto" | "Commodities" }> = {
  XLM3L: { art: "/art/3x.webp", stamp: "3× LONG XLM", tone: "ink", line: "XLM long, Mochlos Blend pool", group: "Crypto" },
  XLM2S: { art: "/art/inverse.webp", stamp: "−2× SHORT XLM", tone: "down", line: "XLM short, Mochlos Blend pool", group: "Crypto" },
  GOLD2L: { art: "/art/gold-2x.webp", stamp: "2× GOLD", tone: "gold", line: "Gold (XAU) long, stand-in token", group: "Commodities" },
};

export const fundPath = (key: string) => `/funds/${key}`;

export function FundGlyph({ info, size = 44 }: { info: FundInfo; size?: number }) {
  return (
    <span className="glyph" style={{ width: size, height: size }} aria-hidden="true">
      <img src={FUND_META[info.key].art} alt="" width={size - 8} height={size - 8} loading="lazy" />
    </span>
  );
}

/** Component 1: the fund card. An ink-free strip (ticker + leverage stamp) welded to a body with NAV and the live band. */
export function FundCard({ view, liq, style }: { view: FundView; liq?: number; style?: CSSProperties }) {
  const { info, snap, cfg, state, error } = view;
  const m = FUND_META[info.key];
  const levAbs = snap ? Math.abs(n7(snap.leverage)) : undefined;
  return (
    <article className="fcard" style={style}>
      <div className="fcard-strip">
        <Stamp tone={m.tone}>{m.stamp}</Stamp>
        <span className={`state-pill s-${state ?? "wait"}`}>{stateLabel(state)}</span>
      </div>
      <div className="fcard-body">
        <img className="fcard-art" src={m.art} alt="" width={120} height={120} loading="lazy" />
        <h3 className="fcard-name">{fundName(info)}</h3>
        <p className="fcard-line">{m.line}</p>
        <div className="fcard-nav">
          <span className="fcard-k">NAV per share</span>
          {snap ? <Num value={n7(snap.nav_per_share)} digits={4} prefix="$" className="fcard-v" /> : error ? <span className="err-text">Can't read the fund</span> : <Shimmer w={140} h={34} />}
        </div>
        <div className="fcard-lev">
          <div className="fcard-lev-row">
            <span className="fcard-k">Leverage now</span>
            <span className="num">{levAbs !== undefined ? `${info.long ? "" : "−"}${levAbs.toFixed(2)}×` : "…"}</span>
          </div>
          {cfg ? <BandGauge size="mini" value={levAbs} target={Math.abs(info.target)} lo={n7(cfg.band_lo)} hi={n7(cfg.band_hi)} ripcord={n7(cfg.ripcord)} liq={liq} state={state} /> : <Shimmer w="100%" h={10} />}
        </div>
        <Link className="fcard-foot" to={fundPath(info.key)} aria-label={`Mint or redeem ${fundName(info)}`}>
          <span>Mint or redeem</span>
          <span className="arrow-disc" aria-hidden="true">
            <IconArrow size={18} />
          </span>
        </Link>
      </div>
    </article>
  );
}

/** The capped-note card that sits beside the funds on the landing. Numbers are the notes contract's own quote. */
export function NoteCard({ premium, maxPayout, style }: { premium?: number; maxPayout?: number; style?: CSSProperties }) {
  return (
    <article className="fcard fcard-note" style={style}>
      <div className="fcard-strip">
        <Stamp tone="teal">CAPPED NOTE</Stamp>
        <span className="state-pill s-note">1 day</span>
      </div>
      <div className="fcard-body">
        <img className="fcard-art" src="/art/cap.webp" alt="" width={120} height={120} loading="lazy" />
        <h3 className="fcard-name">XLM up to +10%</h3>
        <p className="fcard-line">3× on 100 USDC notional, Reflector settles</p>
        <div className="fcard-nav">
          <span className="fcard-k">Premium, contract quote</span>
          {premium !== undefined ? <Num value={premium} digits={4} suffix=" USDC" className="fcard-v" /> : <Shimmer w={140} h={34} />}
        </div>
        <div className="fcard-lev">
          <div className="fcard-lev-row">
            <span className="fcard-k">Max payout, locked first</span>
            <span className="num">{maxPayout !== undefined ? `${maxPayout.toFixed(2)} USDC` : "…"}</span>
          </div>
          <p className="fcard-fine">The most you can lose is the premium.</p>
        </div>
        <Link className="fcard-foot" to="/notes/XLM" aria-label="Open the XLM note market">
          <span>Price a note</span>
          <span className="arrow-disc" aria-hidden="true">
            <IconArrow size={18} />
          </span>
        </Link>
      </div>
    </article>
  );
}

export const fundName = (info: Pick<FundInfo, "name">) => info.name.replace("x", "×").replace("-", "−");
