/**
 * The lever, true to scale. One weight of yours on the long arm balances L weights of the asset
 * on the short arm, so where the fulcrum stands IS the leverage: at three quarters of the beam it
 * is 3x, at two thirds 2x. A short fund is the same machine turned round.
 *
 * Two things can be moved. Slide the fulcrum and it settles on the next fund that exists (`stops`).
 * Pull the cord under the asset's weights and its price moves against the fund (`sim`): the thin
 * line is a plain loan and goes with your hand, the beam is the fund, levelled at every
 * crank, by the fund contract's own math.
 *
 * Read it like a chart: right end down means the price is falling, long or short.
 */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useSpring, useTransform, type MotionStyle, type MotionValue } from "motion/react";
import { AnimatePresence, EASE, motion, useReducedMotion } from "../motion/kit";
import { MAX_MOVE, type Sim, type WhatIf } from "../lib/whatif";

/** Sizes in the art's own pixels: tray centre to beam tip, tray centre to where the arm is bare, hub half-width. */
const TIP = 146;
const HUB = 176;
const TOP = 156;
const WEIGHT = 262;
/** The stand art: pivot at (380, 110), foot at 773, in a 760 x 777 file. */
const STAND = { w: 760, h: 777, x: 380, y: 110, foot: 773 };
/** Its shadow and reflection, baked from the same file: where the stand's left edge and foot line sit in it. */
const GROUND = { w: 1100, x: 170, foot: 150 };

/** Where the fulcrum stands between the two trays, 0 = left tray, 1 = right tray. */
export const balance = (lev: number) => {
  const a = Math.abs(lev);
  return lev > 0 ? a / (a + 1) : 1 / (a + 1);
};

/** Degrees for a drift in leverage: about half a degree per 1%, easing off so the beam never stands on end. */
const REACH = 11;
export const tiltFor = (drift: number) => REACH * Math.tanh((drift * 50) / REACH);

export interface Stop {
  key: string;
  lev: number;
}

export interface RigProps {
  /** Signed target of the fund on the bench: 3, -2, 2. */
  lev: number;
  /** Leverage now over target, minus 1. */
  drift?: number;
  /** Beam length in px, tip to tip. */
  width: number;
  /** Size of the machine's parts: css px per art px. */
  scale: number;
  /** Fulcrum to the foot of the stand, px. */
  leg: number;
  label: string;
  /** What to write over the weights for a price move. */
  tags?: (x: WhatIf | undefined, lev: number) => { mine: ReactNode; held: ReactNode };
  /** Enables the cord. */
  sim?: Sim;
  /** Length of the cord at rest, px. */
  cord?: number;
  /** How far the hand travels for a 100% price move, px. */
  travel?: number;
  onPull?: (x: WhatIf | undefined) => void;
  /** Named in the handle's reading. */
  asset?: string;
  /** What pulling does, under the handle. */
  hint?: string;
  /** Says under the hint that this is not the live price. */
  whatIf?: boolean;
  /** Stands on open floor: contact shadow and reflection. Without it the foot rests on a rail. */
  floor?: boolean;
  /** Enables sliding the fulcrum. */
  stops?: Stop[];
  onStop?: (key: string) => void;
  /** Reports the fund under the fulcrum while it is being moved. */
  onPreview?: (lev: number) => void;
  /** Stands on the long arm and tips with it. */
  children?: ReactNode;
  className?: string;
}

const TILT = { stiffness: 170, damping: 13, mass: 1 };
const SLIDE = { stiffness: 190, damping: 21, mass: 1 };
const LOAN = { stiffness: 900, damping: 60, mass: 1 };
const HAND = { stiffness: 230, damping: 11, mass: 1 };

export function Rig({ lev, drift = 0, width, scale: s, leg, label, tags, sim, cord = 84, travel = 760, onPull, asset, hint, whatIf = true, floor, stops, onStop, onPreview, children, className = "" }: RigProps) {
  const still = useReducedMotion();
  const span = width - 2 * TIP * s;
  const foot = leg / (STAND.foot - STAND.y);

  // ---- where the fulcrum is
  const at = useSpring(balance(lev), SLIDE);
  const [preview, setPreview] = useState<number>();
  const shown = preview ?? lev;
  useEffect(() => {
    if (still) at.jump(balance(lev));
    else at.set(balance(lev));
  }, [lev, at, still]);

  // ---- how far it tips
  const fund = useSpring(tiltFor(drift), TILT);
  const loan = useSpring(0, LOAN);
  const [pull, setPull] = useState<WhatIf>();
  const [slip, setSlip] = useState(0);
  const fundTilt = slip || tiltFor(pull ? pull.fundDrift : drift) * (shown > 0 ? 1 : -1);
  const loanTilt = pull ? tiltFor(pull.loanDrift) * (shown > 0 ? 1 : -1) : 0;
  useEffect(() => {
    if (still) fund.jump(fundTilt);
    else fund.set(fundTilt);
  }, [fundTilt, fund, still]);
  useEffect(() => {
    if (still) loan.jump(loanTilt);
    else loan.set(loanTilt);
  }, [loanTilt, loan, still]);
  useEffect(() => onPull?.(pull), [pull]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onPreview?.(shown), [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- everything on the beam is placed from the fulcrum, so the arms stretch as it slides
  const L = useTransform(at, (p) => p * span);
  const R = useTransform(at, (p) => (1 - p) * span);
  const x = useTransform(at, (p) => p * span + TIP * s);
  const capL = useTransform(L, (a) => -a - 148 * s);
  const armL = useTransform(L, (a) => -a + 146 * s);
  // a sliver of arm shows only as a smudge, so it goes
  const sliver = (a: number) => (a < 40 * s ? 0 : a);
  const armLw = useTransform(L, (a) => sliver(a - (146 + 166) * s));
  const capR = useTransform(R, (a) => a - 156 * s);
  const armRw = useTransform(R, (a) => sliver(a - (146 + 166) * s));
  const trayL = useTransform(L, (a) => -a);
  const lineX = useTransform(L, (a) => -a - TIP * s);
  const right = shown < 0;
  const px = (n: number) => n * s;
  const img = (x0: number, w: number): CSSProperties => ({ left: x0, top: -px(TOP), width: w, height: px(312) });

  const long = shown > 0;
  const n = Math.round(Math.abs(shown));
  const t = tags?.(pull, shown);

  // ---- sliding the fulcrum
  const box = useRef<HTMLDivElement>(null);
  const slide = useRef<{ dx: number; p: number }>(undefined);
  const nearest = (p: number) => [...stops!].sort((a, b) => Math.abs(balance(a.lev) - p) - Math.abs(balance(b.lev) - p))[0];
  const local = (e: PointerEvent) => (e.clientX - box.current!.getBoundingClientRect().left - TIP * s) / span;
  const movable = !!stops && stops.length > 0;
  const onSlide = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (!movable || e.button) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      slide.current = { dx: at.get() - local(e), p: at.get() };
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (!slide.current) return;
      const lo = Math.min(...stops!.map((x) => balance(x.lev)));
      const hi = Math.max(...stops!.map((x) => balance(x.lev)));
      const raw = local(e) + slide.current.dx;
      // past the last fund that exists the rail pushes back
      const p = raw < lo ? lo - (lo - raw) * 0.25 : raw > hi ? hi + (raw - hi) * 0.25 : raw;
      slide.current.p = p;
      at.jump(p);
      const stop = nearest(p);
      setPreview(stop.lev);
      // off its balance point the heavier side drops
      setSlip(Math.max(-6, Math.min(6, (balance(stop.lev) - p) * 38)) || 0.001);
    },
    onPointerUp: () => {
      if (!slide.current) return;
      const stop = nearest(slide.current.p);
      slide.current = undefined;
      at.set(balance(stop.lev));
      setSlip(0);
      setPreview(undefined);
      if (stop.lev !== lev) onStop?.(stop.key);
    },
  };
  const step = (d: number) => {
    const list = [...(stops ?? [])].sort((a, b) => a.lev - b.lev);
    const i = list.findIndex((x) => x.lev === lev);
    const next = list[Math.max(0, Math.min(list.length - 1, i + d))];
    if (next && next.lev !== lev) onStop?.(next.key);
  };

  // ---- pulling the cord: down is always against the fund, so a long's price falls and a short's rises
  const hold = useRef<number>(undefined);
  const hand = useSpring(0, HAND);
  const load = right ? trayL : R;
  // the cord hangs from the beam
  const drop = (deg: number, x: number) => Math.sin((deg * Math.PI) / 180) * x;
  // the thin line's name: between the hub and the cord, or over the free end where the beam is short. It shows once the line is clear of the beam
  const narrow = width < 860;
  const clear = Math.max(300 * s, tags ? 108 : 0);
  const nameX = useTransform(() => (!narrow ? load.get() : right ? R.get() + TIP * s - clear : clear - L.get() - TIP * s));
  const nameOn = useTransform(() => Math.max(0, Math.min(1, ((loan.get() - fund.get()) * Math.sign(shown) - 3) / 2)));
  const loadY = useTransform(() => drop(fund.get(), load.get()) + 20 * s);
  const cordH = useTransform(() => Math.max(0, cord + hand.get() - loadY.get()));
  const pulled = (dy: number) => {
    const move = Math.max(-MAX_MOVE, Math.min(MAX_MOVE, (-dy / travel) * Math.sign(shown)));
    hand.jump(-move * Math.sign(shown) * travel);
    setPull(sim!.at(move));
  };
  const letGo = () => {
    hold.current = undefined;
    if (still) hand.jump(0);
    else hand.set(0);
    setPull(undefined);
  };
  const onHold = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (!sim || e.button) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      hold.current = e.clientY - hand.get();
      pulled(hand.get());
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (hold.current !== undefined) pulled(e.clientY - hold.current);
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
  };
  const onKeys = (e: KeyboardEvent) => {
    if (!sim) return;
    const d = { ArrowUp: 0.01, ArrowRight: 0.01, ArrowDown: -0.01, ArrowLeft: -0.01, PageUp: 0.05, PageDown: -0.05 }[e.key];
    if (e.key === "Escape") return letGo();
    if (!d) return;
    e.preventDefault();
    pulled(-((pull?.move ?? 0) + d) * Math.sign(shown) * travel);
  };
  const say = pull ? `${asset} ${pull.move < 0 ? "down" : "up"} ${Math.abs(pull.move * 100).toFixed(0)}%. Fund ${(pull.fund * 100).toFixed(0)}, loan ${pull.loanDead ? "liquidated" : (pull.loan * 100).toFixed(0)}, of 100` : "Level";

  return (
    <div className={`rig ${pull ? "is-pulled" : ""} ${slip ? "is-sliding" : ""} ${narrow ? "is-narrow" : ""} ${className}`} ref={box} style={{ width, "--tip": `${TIP * s}px` } as CSSProperties}>
      <span className="sr-only" role="img" aria-label={label} />
      {sim && (
        <motion.div className={`rig-loan ${pull?.loanDead ? "is-dead" : ""}`} style={{ x, rotate: loan }} aria-hidden="true">
          <motion.i className="rig-line" style={{ x: lineX, width, "--clear": `${clear}px` } as MotionStyle} data-long={lev > 0 ? "l" : "r"} />
          <motion.span className="rig-name" style={{ x: nameX, opacity: nameOn }}>
            <i className={right !== narrow ? "at-r" : "at-l"}>Plain loan</i>
          </motion.span>
        </motion.div>
      )}
      <motion.div className={`rig-stand ${movable ? "can-slide" : ""}`} style={{ x }}>
        {floor ? (
          <img src="/art/rig/ground.webp" alt="" draggable={false} style={{ left: -(STAND.x + GROUND.x) * foot, top: leg - GROUND.foot * foot, width: GROUND.w * foot }} />
        ) : (
          <i className="rig-touch" style={{ left: -(STAND.x - 4) * foot, top: leg - 9 * foot, width: 748 * foot }} />
        )}
        <img src="/art/rig/stand.webp" alt="" draggable={false} style={{ left: -STAND.x * foot, top: -STAND.y * foot, width: STAND.w * foot }} />
        <div
          className="rig-grip"
          style={{ left: -STAND.x * foot, width: STAND.w * foot, height: leg }}
          {...(movable ? { ...onSlide, onPointerCancel: onSlide.onPointerUp } : {})}
          {...(stops && stops.length > 1
            ? {
                role: "slider",
                tabIndex: 0,
                "aria-label": "Leverage",
                "aria-orientation": "horizontal" as const,
                "aria-valuemin": Math.min(...stops.map((x) => x.lev)),
                "aria-valuemax": Math.max(...stops.map((x) => x.lev)),
                "aria-valuenow": shown,
                "aria-valuetext": `${shown < 0 ? "minus " : ""}${n} times`,
                onKeyDown: (e: KeyboardEvent) => {
                  const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, Home: -9, End: 9 }[e.key];
                  if (!d) return;
                  e.preventDefault();
                  step(d);
                },
              }
            : {})}
        />
      </motion.div>
      <motion.img className="rig-disc" src="/art/rig/disc.webp" alt="" draggable={false} style={{ x, left: -px(100), top: -px(100), width: px(200) }} />

      <motion.div className="rig-beam" style={{ x, rotate: fund }}>
        {children && (
          <motion.div className="rig-on" style={right ? { left: px(HUB), width: R } : { x: trayL, width: L }}>
            {children}
          </motion.div>
        )}
        <Weights at="l" side={trayL} n={long ? 1 : n} mine={long} s={s} tag={long ? t?.mine : t?.held} />
        <Weights at="r" side={R} n={long ? n : 1} mine={!long} s={s} tag={long ? t?.held : t?.mine} />
        <motion.img src="/art/rig/arm-l.webp" alt="" draggable={false} style={{ ...img(0, 0), x: armL, width: armLw }} />
        <motion.img src="/art/rig/cap-l.webp" alt="" draggable={false} style={{ ...img(0, px(304)), x: capL }} />
        <motion.img src="/art/rig/arm-r.webp" alt="" draggable={false} style={{ ...img(px(166), 0), width: armRw }} />
        <motion.img src="/art/rig/cap-r.webp" alt="" draggable={false} style={{ ...img(0, px(304)), x: capR }} />
        <img src="/art/rig/hub.webp" alt="" draggable={false} style={img(-px(HUB), px(352))} />
        <Pulse n={pull?.cranks ?? 0} s={s} />
      </motion.div>

      {sim && (
        <motion.div className="rig-pull" style={{ x }}>
          <motion.div className={`rig-pull ${right ? "at-l" : "at-r"}`} style={{ x: load }}>
              <motion.i className="rig-cord" style={{ y: loadY, height: cordH }} aria-hidden="true" />
              <motion.div
                className="rig-hand"
                style={{ y: hand, top: cord }}
                role="slider"
                tabIndex={0}
                aria-label={`Pull to move the ${asset} price`}
                aria-orientation="vertical"
                aria-valuemin={-40}
                aria-valuemax={40}
                aria-valuenow={Math.round((pull?.move ?? 0) * 100)}
                aria-valuetext={say}
                onKeyDown={onKeys}
                onBlur={() => hold.current === undefined && pull && letGo()}
                {...onHold}
              >
                <img src="/art/rig/knob.webp" alt="" draggable={false} />
                {hint && (
                  <span className="rig-hint">
                    {hint}
                    {whatIf && <small>What-if</small>}
                  </span>
                )}
              </motion.div>
            </motion.div>
          </motion.div>
      )}
    </div>
  );
}

/** A stack of weights over one tray: steel is your money, blue is what it holds. */
function Weights({ at, side, n, mine, s, tag }: { at: "l" | "r"; side: MotionValue<number>; n: number; mine: boolean; s: number; tag?: ReactNode }) {
  const w = WEIGHT * s;
  const pitch = 81 * s;
  return (
    <motion.div className="rig-load" style={{ x: side }}>
      <AnimatePresence initial={false}>
        {Array.from({ length: n }, (_, i) => (
          <motion.img
            key={`${mine}-${i}`}
            src={`/art/rig/weight-${mine ? "steel" : "blue"}.webp`}
            alt=""
            draggable={false}
            style={{ left: -w / 2, width: w, bottom: 64 * s + i * pitch, zIndex: i }}
            initial={{ y: -46, opacity: 0 }}
            animate={{ y: 0, opacity: 1, transition: { type: "spring", stiffness: 420, damping: 24, delay: i * 0.05 } }}
            exit={{ y: -46, opacity: 0, transition: { duration: 0.14, ease: EASE } }}
          />
        ))}
      </AnimatePresence>
      {tag && (
        // it glides when a weight is added; when the machine changes size (the key) it is there at once
        <motion.p key={s} className={`rig-tag at-${at}`} initial={false} animate={{ bottom: 64 * s + (n - 1) * pitch + w * 0.48 + 10 }} transition={{ type: "spring", stiffness: 260, damping: 26 }}>
          {tag}
        </motion.p>
      )}
    </motion.div>
  );
}

/** One ring per crank, from the fulcrum. */
function Pulse({ n, s }: { n: number; s: number }) {
  const still = useReducedMotion();
  const last = useRef(0);
  useEffect(() => {
    if (n > last.current) navigator.vibrate?.(6);
    last.current = n;
  }, [n]);
  if (!n || still) return null;
  const d = 300 * s;
  return <motion.i key={n} className="rig-pulse" style={{ left: -d / 2, top: -d / 2, width: d, height: d }} initial={{ scale: 0.95, opacity: 0.9 }} animate={{ scale: 1.7, opacity: 0 }} transition={{ duration: 0.5, ease: EASE }} />;
}
