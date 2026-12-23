/**
 * A capped note as one bent lever: it rests on the price now, lies flat where the price goes against
 * you, and rises with it up to the cap. The knob is the cap. Drag it along the price; past the pivot
 * the note turns round and pays on the way down. Everything is drawn to one scale in dollars.
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useSpring, useTransform } from "motion/react";
import { priceStr, signedUsd, usd } from "../lib/format";
import { useSize } from "../lib/motion";
import { motion, useReducedMotion } from "../motion/kit";
import { Num, Shimmer } from "./primitives";

export interface Bend {
  up: boolean;
  lev: number;
  /** Percent. */
  cap: number;
  notional: number;
}

const SOFT = { stiffness: 420, damping: 38, mass: 0.7 };

export function PayoffStage({
  asset,
  bend,
  caps,
  strike,
  premium,
  old,
  error,
  onBend,
  ended,
  live,
}: {
  asset: string;
  bend: Bend;
  /** Caps the knob can stand on, in percent. Without `onBend` the note is written and nothing moves. */
  caps: number[];
  strike?: number;
  premium?: number;
  /** The premium is still the one for the last terms. */
  old?: boolean;
  error?: string;
  onBend?: (b: { up: boolean; cap: number }) => void;
  ended?: { price: number; payout: number };
  /** The price now, on a note that still runs. */
  live?: number;
}) {
  const still = useReducedMotion();
  const [ref, box] = useSize<HTMLDivElement>();
  const { w, h } = box;
  const phone = w < 640;
  const reach = Math.max(...caps) * (onBend ? 1.3 : 1.7);
  // the flat end rests on the axis; the bigger the win, the higher the knob, and never off the top
  const base = h - (phone ? 46 : 58);
  const top = phone ? 128 : 160;
  const most = (bend.notional * bend.lev * bend.cap) / 100;
  const paid = premium ?? 0;
  const unit = ((base - top) * (0.4 + 0.6 * Math.min(1, most / Math.max(bend.notional, 0.01)) ** 0.6)) / Math.max(most, 0.01);
  const X = (move: number) => ((move + reach) / (2 * reach)) * w;
  const Y = (usd: number) => base - (usd + paid) * unit;
  const at = bend.up ? bend.cap : -bend.cap;
  const gain = most - paid;
  const value = (move: number) => (bend.notional * bend.lev * Math.min(bend.cap, Math.max(0, bend.up ? move : -move))) / 100 - paid;

  // the knob glides between the caps, and the line follows it
  const [free, setFree] = useState<number>();
  const kx = useSpring(X(at), SOFT);
  const ky = useSpring(Y(gain), SOFT);
  const flat = useSpring(Y(-paid), SOFT);
  const seen = useRef("");
  const size = useRef("");
  const goal = `${free ?? X(at)}:${Y(gain)}:${Y(-paid)}`;
  if (seen.current !== goal) {
    // nothing glides in from a place that was never true: before the first quote the line has no height,
    // and when the picture gets another size the line has always stood where it stands
    const jump = still || !seen.current || size.current !== `${w}:${h}`;
    seen.current = premium === undefined ? "" : goal;
    size.current = `${w}:${h}`;
    (jump ? kx.jump : kx.set).call(kx, free ?? X(at));
    (jump ? ky.jump : ky.set).call(ky, Y(gain));
    (jump ? flat.jump : flat.set).call(flat, Y(-paid));
  }
  const x0 = X(0);
  const zero = Y(0);
  const line = useTransform(() => {
    const [k, y, f] = [kx.get(), ky.get(), flat.get()];
    return k >= x0 ? `M-6 ${f}L${x0} ${f}L${k} ${y}L${w + 6} ${y}` : `M${w + 6} ${f}L${x0} ${f}L${k} ${y}L-6 ${y}`;
  });
  const win = useTransform(() => {
    const [k, y, f] = [kx.get(), ky.get(), flat.get()];
    const even = f === y ? k : x0 + ((k - x0) * (f - zero)) / (f - y);
    const end = k >= x0 ? w + 6 : -6;
    return `M${even} ${zero}L${k} ${y}L${end} ${y}L${end} ${zero}Z`;
  });
  const lose = useTransform(() => {
    const [k, y, f] = [kx.get(), ky.get(), flat.get()];
    const even = f === y ? k : x0 + ((k - x0) * (f - zero)) / (f - y);
    const end = k >= x0 ? -6 : w + 6;
    return `M${end} ${zero}L${even} ${zero}L${x0} ${f}L${end} ${f}Z`;
  });

  // a label gives way to the price in the middle and to the cap that is picked
  const crowded = (c: number) => c !== at && (Math.abs(X(c) - x0) < (phone ? 66 : 92) || Math.abs(X(c) - X(at)) < (phone ? 52 : 40));

  // ---- the knob
  const [touched, setTouched] = useState(false);
  const stops = [...caps.map((c) => -c).reverse(), ...caps];
  const near = (move: number) => stops.reduce((a, b) => (Math.abs(b - move) < Math.abs(a - move) ? b : a));
  const local = (e: PointerEvent) => e.clientX - ref.current!.getBoundingClientRect().left;
  const pick = (c: number) => {
    if (c !== at) onBend?.({ up: c > 0, cap: Math.abs(c) });
  };
  const knob = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setTouched(true);
      setFree(local(e));
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (free === undefined) return;
      const px = Math.max(0, Math.min(w, local(e)));
      setFree(px);
      pick(near((px / w) * 2 * reach - reach));
    },
    onPointerUp: () => setFree(undefined),
    onPointerCancel: () => setFree(undefined),
    onKeyDown: (e: KeyboardEvent) => {
      const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      setTouched(true);
      pick(stops[Math.max(0, Math.min(stops.length - 1, stops.indexOf(at) + d))]);
    },
  };

  // ---- what if it ends here
  const [probe, setProbe] = useState<number>();
  const seek = (e: PointerEvent<HTMLElement>) => {
    if (free !== undefined || !strike || premium === undefined) return;
    if (e.pointerType !== "mouse" && e.type === "pointermove" && !e.buttons) return;
    setProbe(Math.max(-reach, Math.min(reach, (local(e) / w) * 2 * reach - reach)));
  };
  const stands = ended?.price ?? live;
  const standMove = stands && strike ? Math.max(-reach * 0.98, Math.min(reach * 0.98, (stands / strike - 1) * 100)) : undefined;
  const look = ended ? standMove : (probe ?? standMove);
  const out = look !== undefined ? (ended ? ended.payout - paid : value(look)) : 0;
  const lookPrice = probe !== undefined && !ended && strike ? strike * (1 + probe / 100) : stands;

  return (
    <div className={`pstage ${onBend ? "" : "is-written"} ${probe !== undefined && !ended ? "is-probing" : ""}`} ref={ref} onPointerMove={ended ? undefined : seek} onPointerDown={ended ? undefined : seek} onPointerLeave={() => setProbe(undefined)}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={premium !== undefined && strike ? `${asset} ${bend.up ? "up" : "down"}: lose at most ${usd(paid)}, make at most ${usd(gain)}, starting from ${priceStr(strike)}` : `${asset} note, reading the quote`}>
        <motion.path className="ps-win" d={win} />
        <motion.path className="ps-lose" d={lose} />
        <line className="ps-zero" x1={0} x2={w} y1={zero} y2={zero} />
        {caps.length > 1 &&
          stops.map((c) => <line key={c} className={`ps-tick ${c === at ? "on" : ""}`} x1={X(c)} x2={X(c)} y1={base + 9} y2={base + 17} />)}
        <motion.path className="ps-line" d={line} />
        {look !== undefined && <line className="ps-look" x1={X(look)} x2={X(look)} y1={Y(out)} y2={zero} />}
      </svg>

      {/* both ends of the bet, on the ends of the line */}
      <motion.p className={`ps-most ${bend.up ? "at-r" : "at-l"}`} style={{ y: ky }}>
        <span>Most you make</span>
        <b>{premium !== undefined ? <Num value={gain} prefix="$" tick={free === undefined} /> : <Shimmer w="3em" h={phone ? 40 : 60} />}</b>
      </motion.p>
      <p className={`ps-least ${bend.up ? "at-l" : "at-r"} ${old ? "is-old" : ""}`} style={{ bottom: h - zero }}>
        <span>Most you lose</span>
        <b>{premium !== undefined ? <Num value={paid} prefix="$" tick={free === undefined} /> : error ? "–" : <Shimmer w="2.4em" h={phone ? 34 : 48} />}</b>
      </p>

      <img className="ps-pivot" src="/art/rig/disc.webp" alt="" style={{ left: x0, top: Y(-paid) }} draggable={false} />
      <span className={`ps-now num ${Math.abs(X(at) - x0) < (phone ? 66 : 92) ? "is-high" : ""}`} style={{ left: x0, top: base }}>
        {/* a phone has room for the dollars only; the cents are in the page's heading */}
        {!strike ? "" : phone && strike >= 1000 ? `$${Math.round(strike).toLocaleString("en-US")}` : priceStr(strike)}
      </span>
      {stops.map((c) =>
        (caps.length === 1 && c !== at) || crowded(c) ? null : (
          <button key={c} type="button" className={`ps-cap num ${c === at ? "on" : ""}`} style={{ left: X(c), top: base }} disabled={!onBend} tabIndex={-1} aria-hidden="true" onPointerDown={(e) => e.stopPropagation()} onClick={() => pick(c)}>
            {c > 0 ? "+" : "−"}
            {Math.abs(c)}%
          </button>
        ),
      )}
      {onBend && (
        <motion.div className="ps-knob" style={{ x: kx, y: ky }} role="slider" tabIndex={0} aria-label="Cap" aria-orientation="horizontal" aria-valuemin={stops[0]} aria-valuemax={stops.at(-1)} aria-valuenow={at} aria-valuetext={`${bend.up ? "Up" : "Down"} to ${bend.cap} percent`} {...knob}>
          <img src="/art/rig/knob.webp" alt="" draggable={false} />
          {!touched && <span className={bend.up ? "" : "is-l"}>Drag</span>}
        </motion.div>
      )}
      {/* on a phone it would stand on what you can lose: there the card under the picture says it */}
      {look !== undefined && lookPrice !== undefined && !(phone && probe === undefined) && (
        <p className={`ps-tag num ${out > 0 ? "is-win" : ""}`} style={{ left: Math.max(84, Math.min(w - 84, X(look))), top: Math.max(8, Y(out) - (phone ? 72 : 82)) }} aria-live="polite">
          <b>
            {signedUsd(out)}
          </b>
          {ended ? "ended " : probe === undefined ? "now " : "at "}
          {priceStr(lookPrice)}
        </p>
      )}
    </div>
  );
}
