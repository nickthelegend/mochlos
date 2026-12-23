/**
 * A capped note in one line you can drag: flat at the premium, up with the price, flat at the cap.
 * The two amounts in the heading are the notes contract's live quote for the market you pick.
 */
import { useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ASSETS, payoutAt } from "@mochlos/sdk";
import { n7, signedPct, signedUsd, usd } from "../lib/format";
import { useWidth } from "../lib/motion";
import { STANDARD, standardTerms, useQuote } from "../lib/quotes";
import { Indicator, TapButton, useGroupId } from "../motion/kit";
import { AssetLogo } from "./FundPlate";
import { IconArrow } from "./icons";
import { Btn, Num, Shimmer } from "./primitives";

const clamp = (v: number) => Math.max(0.03, Math.min(0.97, v));

export function NoteLine() {
  const [market, setMarket] = useState("SPY");
  const [at, setAt] = useState(0.62);
  const [ref, w] = useWidth<HTMLDivElement>(1320);
  const group = useGroupId("note-market");
  const asset = ASSETS.find((a) => a.id === market)!;
  const terms = useMemo(() => standardTerms(market), [market]);
  const q = useQuote(terms);
  const cap = STANDARD.cap[asset.kind] / 100;
  const premium = q.data ? n7(q.data.premium) : undefined;
  const most = q.data ? n7(q.data.max_payout) - premium! : undefined;
  const h = w < 600 ? 280 : 340;
  // the window runs from 0.7 caps down to 1.7 caps up
  const lo = -0.7 * cap;
  const span = 2.4 * cap;
  const move = lo + at * span;
  const pnl = (m: number) => {
    const spot = q.data!.spot;
    const price = (spot * BigInt(Math.round((1 + m) * 1e6))) / 1_000_000n;
    return n7(payoutAt({ up: true, leverage: terms.leverage, cap_bps: terms.capBps, notional: terms.notional, strike: spot, max_payout: q.data!.max_payout }, price)) - premium!;
  };
  const top = w < 600 ? 104 : 78;
  const base = h - 64;
  const Y = (v: number) => base - ((v + (premium ?? 0)) / ((most ?? 1) + (premium ?? 0))) * (base - top);
  const X = (m: number) => ((m - lo) / span) * w;
  const now = q.data ? pnl(move) : 0;
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === "pointermove" && !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    if (e.type === "pointerdown") e.currentTarget.setPointerCapture(e.pointerId);
    const b = e.currentTarget.getBoundingClientRect();
    setAt(clamp((e.clientX - b.left) / b.width));
  };
  const keys = (e: KeyboardEvent) => {
    const d = { ArrowRight: 0.02, ArrowUp: 0.02, ArrowLeft: -0.02, ArrowDown: -0.02 }[e.key];
    if (!d) return;
    e.preventDefault();
    setAt((v) => clamp(v + d));
  };
  const read = `${market} ${signedPct(move, 1)}`;
  const win = signedUsd(now);
  return (
    <section className="note-line" aria-labelledby="note-title">
      <div className="wrap note-top">
        <h2 id="note-title">
          Risk {premium !== undefined ? <Num value={premium} prefix="$" /> : <Shimmer w="2.6em" h={44} />}. <br />
          Make up to {most !== undefined ? <Num value={most} prefix="$" className="is-most" /> : <Shimmer w="2.6em" h={44} />}.
          <small>
            {asset.label} flat or down by tomorrow: {premium !== undefined ? <>the {usd(premium)} is gone</> : "you lose what you paid"}.
          </small>
        </h2>
        <Btn to={`/notes/${market}`} variant="ghost" size="lg">
          Open {asset.label} note <IconArrow size={18} />
        </Btn>
      </div>
      {q.error && (
        <p className="wrap error-line">
          Can't quote {asset.label}: {q.error.message}
        </p>
      )}
      <div
        className="note-plot"
        ref={ref}
        style={{ height: h }}
        role="slider"
        tabIndex={0}
        aria-label={`${asset.label} price when the note ends`}
        aria-valuemin={-Math.round(70 * cap)}
        aria-valuemax={Math.round(170 * cap)}
        aria-valuenow={Math.round(move * 100)}
        aria-valuetext={q.data ? `${read}: ${win}` : "Reading"}
        onPointerDown={drag}
        onPointerMove={drag}
        onKeyDown={keys}
      >
        {q.data && (
          <>
            <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
              <path className="nl-win" d={`M${X(premium! / (100 * STANDARD.lev))},${Y(0)}L${X(cap)},${Y(most!)}L${w},${Y(most!)}L${w},${Y(0)}Z`} />
              <line className="nl-zero" x1={0} x2={w} y1={Y(0)} y2={Y(0)} />
              <path className="nl-path" d={`M-4,${Y(-premium!)}L${X(0)},${Y(-premium!)}L${X(cap)},${Y(most!)}L${w + 4},${Y(most!)}`} />
            </svg>
            <span className="nl-knob" style={{ left: X(move), top: Y(now) }} aria-hidden="true" />
            <span className={`nl-tag ${at > 0.8 || (move > 0 && move < cap) ? "is-left" : at < 0.16 ? "is-right" : ""}`} style={{ left: X(move), top: Y(now) }} aria-hidden="true">
              <b className={`num ${now > 0 ? "is-win" : ""}`}>{win}</b>
              <span className="num">{read}</span>
            </span>
          </>
        )}
      </div>
      <div className="wrap note-foot">
        <div className="coins" role="radiogroup" aria-label="Market">
          {ASSETS.map((a) => (
            <TapButton key={a.id} type="button" role="radio" aria-checked={a.id === market} aria-label={a.name} title={a.label} className={`coin ${a.id === market ? "on" : ""}`} onClick={() => setMarket(a.id)}>
              {a.id === market && <Indicator group={group} />}
              <AssetLogo id={a.id} size={40} />
            </TapButton>
          ))}
        </div>
        <p className="note-terms num">$100 · 3× · 1 day · +{STANDARD.cap[asset.kind]}% cap</p>
      </div>
    </section>
  );
}
