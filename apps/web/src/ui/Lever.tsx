/**
 * The lever: a fund's live leverage as a machine. The short arm carries the holders'
 * equity, the long arm the exposure it holds up. Off target, the beam tips by the size
 * of the drift; a crank brings it level again, on a spring.
 */
import type { CSSProperties } from "react";
import { AnimatePresence, EASE, motion } from "../motion/kit";

/** Beam length, stand and trays in one unit system: 1,300 units wide, pivot at (650, 430). */
const W = 1300;
const H = 1290;
const PX = 650;
const PY = 430;
/** Degrees of tilt per 1% away from target. */
const DEG = 0.7;
const MAX = 15;

export const tiltOf = (value: number | undefined, target: number) => (value === undefined ? 0 : Math.max(-MAX, Math.min(MAX, (value / target - 1) * 100 * DEG)));

const SPRING = { type: "spring", stiffness: 120, damping: 10, mass: 1 } as const;
const u = (n: number) => `${(n / W) * 100}cqw`;
const at = (x: number, y: number, w: number): CSSProperties => ({ left: u(x), top: u(y), width: u(w) });
/** A point on the scale at the beam's right tip, for a tilt in degrees. */
const arc = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return [PX + Math.cos(a) * r, PY + Math.sin(a) * r] as const;
};

export interface LeverProps {
  /** Live leverage, magnitude. Undefined while reading. */
  value?: number;
  /** Target leverage, magnitude. */
  target: number;
  long: boolean;
  /** Draws the scale at the tip of the beam. */
  marks?: { lo: number; hi: number; ripcord: number };
  className?: string;
  label: string;
}

export function Lever({ value, target, long, marks, className = "", label }: LeverProps) {
  const tilt = tiltOf(value, target);
  const count = Math.round(target);
  const ticks = marks
    ? [
        { v: marks.lo, text: marks.lo.toFixed(2), cls: "is-lo" },
        { v: target, text: `${target.toFixed(2)}×`, cls: "is-target" },
        { v: marks.hi, text: marks.hi.toFixed(2), cls: "is-hi" },
        { v: marks.ripcord, text: marks.ripcord.toFixed(2), cls: "is-ripcord" },
      ]
    : [];
  const zone = marks && [tiltOf(marks.lo, target), tiltOf(marks.hi, target)].map((d) => arc(d, 603));
  return (
    <div className={`lever ${className}`} role="img" aria-label={label} style={{ aspectRatio: `${W} / ${H}` }}>
      <div className="lv-in">
        {marks && zone && (
          <svg className="lv-scale" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
            <path className="lv-band" d={`M${zone[0].join(" ")} A603 603 0 0 1 ${zone[1].join(" ")}`} />
            {ticks.map(({ v, cls }) => {
              const [x1, y1] = arc(tiltOf(v, target), 590);
              const [x2, y2] = arc(tiltOf(v, target), 616);
              return <line key={cls} className={`lv-tick ${cls}`} x1={x1} y1={y1} x2={x2} y2={y2} />;
            })}
          </svg>
        )}
        {ticks.map(({ v, text, cls }) => {
          const [x, y] = arc(tiltOf(v, target), 628);
          return (
            <span key={cls} className={`lv-num ${cls}`} style={{ left: u(x), top: u(y) }}>
              {text}
            </span>
          );
        })}
        <img className="lv-stand" src="/art/rig/stand.webp" alt="" style={at(PX - 484, PY - 140, 968)} draggable={false} />
        <motion.div className="lv-arm" style={{ transformOrigin: `${u(PX)} ${u(PY)}` }} initial={false} animate={{ rotate: tilt }} transition={SPRING}>
          <AnimatePresence initial={false}>
            {Array.from({ length: count }, (_, i) => (
              <motion.img
                key={i}
                className="lv-weight"
                src={`/art/rig/weight-${long && i === 0 ? "steel" : "blue"}.webp`}
                alt=""
                style={at(PX + 470 - 100, PY - 63 - 88 - i * 62, 200)}
                draggable={false}
                initial={{ y: -36, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -36, opacity: 0 }}
                transition={{ duration: 0.24, ease: EASE }}
              />
            ))}
          </AnimatePresence>
          <img className="lv-weight" src="/art/rig/weight-steel.webp" alt="" style={at(PX - 470 - 100, PY - 63 - 88, 200)} draggable={false} />
          <img className="lv-beam" src="/art/rig/beam.webp" alt="" style={at(PX - 564, PY - 115.5, 1128)} draggable={false} />
        </motion.div>
      </div>
    </div>
  );
}
