/** Two pictures of a fund's inside: one bar of who owns what it holds, one ruler of the price moves that make it act. */
import { Link } from "react-router-dom";
import { assetInfo, isShare, type FundInfo, type FundSnapshot } from "@mochlos/sdk";
import { collateralSymbol } from "../lib/chain";
import { n7, num, signedPct, usd } from "../lib/format";
import { moveTo } from "../lib/math";
import { AssetLogo } from "./FundPlate";
import { Shimmer } from "./primitives";

export function Inside({ info, snap, unpriced }: { info: FundInfo; snap?: FundSnapshot; unpriced?: boolean }) {
  if (unpriced) return <p className="muted">Shown again with the next price.</p>;
  if (!snap) return <Shimmer w="100%" h={96} />;
  const coll = n7(snap.collateral_value);
  const debt = n7(snap.debt_value);
  const nav = n7(snap.nav);
  const own = coll > 0 ? Math.max(0.12, Math.min(1, nav / coll)) : 1;
  const amt = n7(snap.collateral);
  const owed = n7(snap.debt);
  return (
    <div className="inside">
      <div className="inside-bar">
        <span className="inside-own" style={{ flexGrow: own }}>
          <b className="num">{usd(nav)}</b> Holders
        </span>
        {debt > 0 && (
          <span className="inside-debt" style={{ flexGrow: 1 - own }}>
            <b className="num">{usd(debt)}</b> Borrowed
          </span>
        )}
      </div>
      <p className="inside-of num">
        Holds {num(amt, amt < 10 ? 5 : 2)} {collateralSymbol(info)}
        {!info.long && debt > 0 ? `, owes ${num(owed, owed < 10 ? 5 : 2)} ${info.assetId}` : ""}
      </p>
      {info.standIn && <p className="inside-note">Our test token, with no claim on {isShare(info.assetId) ? "a real share" : `real ${assetInfo(info.assetId).name}`}.</p>}
    </div>
  );
}

/** `pnpm year` on Dec 23 2026: $1,000 held 30 days, how far the fund ended behind a loan nobody touches. The median of 336 holds. */
const BEHIND: Record<string, number> = { SPY3L: 4.5, QQQ3L: 8.5, NVDA3L: 25.2, QQQ2S: 10.9 };

export function DailyReset({ info }: { info: FundInfo }) {
  const usdBehind = BEHIND[info.key];
  if (!usdBehind) return null;
  return (
    <p className="reset-line">
      <strong>Resets once a day, like the leveraged ETFs you know.</strong> That costs: last year about{" "}
      <b className="num">{usd(usdBehind)}</b> per $1,000 a month next to a plain {Math.abs(info.target)}× loan. <Link to="/docs#year">How we measured</Link>
    </p>
  );
}

export function Ruler({ info, snap, unpriced, lo, hi, rip, liq }: { info: FundInfo; snap?: FundSnapshot; unpriced?: boolean; lo: number; hi: number; rip: number; liq?: number }) {
  if (unpriced) return <p className="muted">Shown again with the next price.</p>;
  if (!snap) return <Shimmer w="100%" h={96} />;
  const at = (to: number) => moveTo(info, snap, to);
  const marks = [
    { k: "Levels", m: at(lo), c: "is-lo" },
    { k: "Levels", m: at(hi), c: "is-hi" },
    { k: "Emergency", m: at(rip), c: "is-rip" },
    { k: "Liquidation", m: liq ? at(liq) : null, c: "is-liq" },
  ].filter((x): x is { k: string; m: number; c: string } => x.m !== null);
  if (marks.length < 2) return <p className="muted">No position to measure.</p>;
  const min = Math.min(0, ...marks.map((x) => x.m));
  const max = Math.max(0, ...marks.map((x) => x.m));
  const pad = (max - min) * 0.13;
  const pos = (m: number) => ((m - min + pad) / (max - min + 2 * pad)) * 100;
  const zone = (a: number | undefined, b: number | undefined, c: string) => (a === undefined || b === undefined ? null : <i className={c} style={{ left: `${pos(Math.min(a, b))}%`, width: `${Math.abs(pos(a) - pos(b))}%` }} />);
  const m = (c: string) => marks.find((x) => x.c === c)?.m;
  return (
    <div className="ruler" role="img" aria-label={marks.map((x) => `${x.k} at ${assetInfo(info.assetId).label} ${signedPct(x.m, 1)}`).join(", ")}>
      <div className="ruler-bar">
        {zone(m("is-lo"), m("is-hi"), "z-calm")}
        {zone(m("is-hi"), m("is-rip"), "z-warn")}
        {zone(m("is-rip"), m("is-liq"), "z-hot")}
        <span className="ruler-now" style={{ left: `${pos(0)}%` }}>
          <AssetLogo id={info.assetId} size={36} />
        </span>
      </div>
      {marks.map((x) => (
        <span className={`ruler-mark ${x.c}`} key={x.c} style={{ left: `${pos(x.m)}%` }}>
          <b className="num">{signedPct(x.m, 1)}</b>
          {x.k}
        </span>
      ))}
    </div>
  );
}
