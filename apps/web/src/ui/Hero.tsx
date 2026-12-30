/**
 * Landing: one beam from edge to edge, the claim standing on it, level under twenty times the stake. Pull your end up or
 * down and it carries less or more; the button takes that leverage along.
 */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSize } from "../lib/motion";
import { awayStr, MIN_LEV, plan, tradePath, type Market } from "../lib/trade";
import { IconArrow } from "./icons";
import { Lever } from "./Lever";
import { Tape } from "./Market";
import { Btn } from "./primitives";
import { money } from "./Readings";

const STAKE = 100;
/** On the first screen: two funds and the share most people know. */
const FRONT = ["SPY", "QQQ", "NVDA"];

export function Hero({ markets }: { markets: Market[] }) {
  const first = markets[0];
  const tape = <Tape markets={markets.filter((m) => FRONT.includes(m.id))} />;
  const [ref, box] = useSize<HTMLElement>();
  const nav = useNavigate();
  const [set, setLev] = useState(20);
  const lev = Math.min(set, first.max);
  const p = plan(first, STAKE, lev, true);

  const phone = box.w < 768;
  const gap = phone ? 8 : 16;
  const width = box.w - 2 * gap;
  const s = phone ? box.w * 0.00056 : Math.min(0.82, Math.max(0.36, (box.w / 1440) * 0.6));
  const y = Math.round(box.h * (phone ? 0.62 : 0.525));
  // the foot stands on open floor, with room for its shadow
  const floor = box.h - (phone ? 158 : Math.max(44, box.h * 0.09));
  const span = width - 292 * s;
  const long = span * 0.75;
  // the first line runs from your weight to the asset's; the rest fills the long arm up to the fulcrum
  const room = width - 2 * 316 * s;
  const arm = long - (170 + 176) * s;
  // three lines across the phone, or as tall as the space above the prices and the weights
  const wide = Math.min(box.w - 32, (y - 64 - 320 * s - 48) / 0.665);
  const big = phone ? wide / 4.55 : Math.min(room / 4.55, y - 172 * s - 14);
  const small = phone ? wide / 9 : Math.min(arm / 13.3, big * 0.36);
  // the letters stand above the ring of the fulcrum, clear of the line below them
  // (a line box of no height sits 0.35 em above its baseline)
  const sill = 144 * s + (0.31 + 0.35) * big;

  // the words stand under the knob. In a low window its cord gets shorter, and in a very low one they stand beside it
  const under = box.h - 159 - y - 46;
  const beside = !phone && under < 72;
  const cord = phone ? 52 : beside ? 100 : Math.min(118, under);

  const claim = (
    <h1 id="hero-title" tabIndex={-1}>
      <span className="line" style={phone ? { fontSize: big } : { fontSize: big, bottom: sill }}>
        Up to {Math.max(...markets.map((m) => m.max))}×
      </span>{" "}
      <span className="line" style={phone ? { fontSize: small } : { fontSize: small, bottom: 25 * s + 1.04 * small }}>
        on ETFs and stocks, {phone && <br />}
        on Stellar.
      </span>
    </h1>
  );
  return (
    <section className="poster" aria-labelledby="hero-title" ref={ref}>
      {phone && (
        <>
          {claim}
          <div className="poster-live">
            {tape}
          </div>
        </>
      )}
      <Lever
        className="poster-lev"
        value={lev}
        min={MIN_LEV}
        max={first.max}
        onChange={setLev}
        width={box.w}
        height={floor}
        scale={s}
        x={gap + 146 * s + long}
        y={y}
        long={long}
        short={span * 0.25}
        tilt={phone ? [24, 0] : [6.6, 0]}
        cord={cord}
        knob={phone ? 54 : 72}
        tower={y - 64 * s - (phone ? 300 : 56)}
        ruler={false}
        mine={
          <>
            <b className="num">${STAKE}</b> yours
          </>
        }
        held={
          <>
            <b className="num">{money(p.size)}</b> {first.id}
          </>
        }
        hint={
          <b className="num">
            {lev}
            <i>×</i>
          </b>
        }
        say={`${lev} times, ${money(p.size)} of ${first.id} for $${STAKE}`}
      >
        {!phone && (
          <div className="poster-claim" style={{ left: 170 * s }}>
            {claim}
          </div>
        )}
      </Lever>
      <div className={`poster-foot ${beside ? "is-beside" : ""}`}>
        <p className="poster-line">
          <strong>
            {awayStr(p.away)} down takes your ${STAKE}.
          </strong>
        </p>
        <div className="poster-act">
          <Btn size="lg" onClick={() => nav(tradePath(first.id), { state: { lev } })}>
            Trade {first.id} at {lev}×
            <IconArrow size={20} />
          </Btn>
          <Link to="/play" className="text-link">
            Try it: 2 minutes, test money
          </Link>
        </div>
      </div>
      {!phone && !beside && tape}
    </section>
  );
}
