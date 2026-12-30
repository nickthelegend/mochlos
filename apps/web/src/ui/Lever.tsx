/**
 * Leverage, by hand. Your stake lies on the long arm, the position on the short one: pull your end down and the lever
 * lifts more, one weight for every time your stake is at work. At 20x it is level and carries twenty.
 *
 * The box is `width` x `height`; everything is placed from the pivot. Your end's height IS the leverage, in even steps.
 */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useSpring, useTransform } from "motion/react";
import { AnimatePresence, EASE, motion, useReducedMotion } from "../motion/kit";

/** Art px, as in Rig.tsx. */
const TIP = 146;
const HUB = 176;
const TOP = 156;
const WEIGHT = 262;
export const STAND = { w: 760, h: 777, x: 380, y: 110, foot: 773 };
const GROUND = { w: 1100, x: 170, foot: 150 };
const PLATE = 58 / 303;
/** Height of a washer, in weights. */
const FIVE = 0.62;

/** It moves the sine of an angle, so its end is a small number too. */
const FOLLOW = { stiffness: 210, damping: 19, mass: 1, restDelta: 0.0005, restSpeed: 0.0005 };

export interface LeverProps {
  value: number;
  min?: number;
  max: number;
  /** Without it the lever stands still and has no knob to pull. */
  onChange?: (v: number) => void;
  width: number;
  height: number;
  /** Size of the machine's parts: css px per art px. */
  scale: number;
  /** Pivot, from the left and the top of the box. */
  x: number;
  y: number;
  /** For a lever nobody pulls: how high your end stands, in degrees. */
  angle?: number;
  /** Your end, highest (min) and lowest (max), in degrees. */
  tilt: [up: number, down: number];
  /** Length of the short arm, px. */
  short: number;
  /** Length of the long arm, px. */
  long: number;
  /** Tray to the knob, px. */
  cord: number;
  knob: number;
  /** How much leverage one weight stands for: 1, or 2 where the tower is very low. */
  per?: number;
  /** Most room a full tower may take, px. */
  tower: number;
  mine?: ReactNode;
  held?: ReactNode;
  say: string;
  ruler?: boolean;
  hint?: ReactNode;
  /** Stands on the long arm and tips with it. */
  children?: ReactNode;
  className?: string;
}

const rad = Math.PI / 180;

export function Lever(p: LeverProps) {
  const { value, min = 2, max, onChange, scale: s, long: L, short: R, tilt } = p;
  const still = useReducedMotion();
  const hi = -L * Math.sin(tilt[0] * rad);
  const lo = -L * Math.sin(tilt[1] * rad);
  const yFor = (v: number) => hi + ((lo - hi) * (v - min)) / (max - min);
  const vFor = (y: number) => Math.round(min + ((y - hi) / (lo - hi)) * (max - min));

  // the spring turns the beam and knows no pixels: a new size is right in the same frame
  const target = p.angle === undefined ? yFor(value) / L : -Math.sin(p.angle * rad);
  const lean = useSpring(target, FOLLOW);
  const y = useTransform(lean, (v) => v * L);
  const [held, setHeld] = useState(false);
  const grab = useRef<number>(undefined);
  const was = useRef(value + (p.angle ?? 0));
  const is = value + (p.angle ?? 0);
  useEffect(() => {
    if (grab.current !== undefined) return;
    // it swings to a new leverage; when only the window changed, it is there at once
    if (still || was.current === is) lean.jump(target);
    else lean.set(target);
    was.current = is;
  }, [target, is, still, lean]);

  const turn = useTransform(y, (v) => -Math.asin(Math.max(-1, Math.min(1, v / L))) / rad);
  const kx = useTransform(y, (v) => -Math.sqrt(Math.max(0, L * L - v * v)));
  const ky = useTransform(y, (v) => v + p.cord);

  const pull = (at: number) => {
    // past either end it gives a little and no more
    const v = at < hi ? hi - Math.min(14, (hi - at) * 0.25) : at > lo ? lo + Math.min(14, (at - lo) * 0.25) : at;
    lean.jump(v / L);
    const next = Math.max(min, Math.min(max, vFor(v)));
    if (next !== value) {
      navigator.vibrate?.(4);
      onChange?.(next);
    }
  };
  const drag = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.focus({ preventScroll: true });
      grab.current = e.clientY - y.get();
      setHeld(true);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => grab.current !== undefined && pull(e.clientY - grab.current),
    onPointerUp: () => {
      grab.current = undefined;
      setHeld(false);
      if (still) lean.jump(yFor(value) / L);
      else lean.set(yFor(value) / L);
    },
  };
  const keys = (e: KeyboardEvent) => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5, Home: -99, End: 99 }[e.key];
    if (!d) return;
    e.preventDefault();
    const next = Math.max(min, Math.min(max, value + d));
    if (next !== value) onChange?.(next);
  };

  const px = (n: number) => n * s;
  const img = (x0: number, w: number): CSSProperties => ({ left: x0, top: -px(TOP), width: w, height: px(312) });
  const w = px(WEIGHT);
  // twenty weights and the washers between them share the room there is
  const per = p.per ?? 1;
  const pitch = Math.min(px(34), (p.tower - w * PLATE) / (per > 1 ? Math.ceil(max / per) - 1 : max - 1 + FIVE * (Math.ceil(max / 5) - 1)));
  const bare = (a: number) => Math.max(0, a - px(146 + 166));
  const leg = p.height - p.y;
  const foot = leg / (STAND.foot - STAND.y);
  const stops = Array.from({ length: max - min + 1 }, (_, i) => min + i);

  return (
    <div className={`lev ${held ? "is-held" : ""} ${p.className ?? ""}`} style={{ width: p.width, height: p.height }}>
      <div className="lev-at" style={{ left: p.x, top: p.y }}>
        <div className="lev-stand">
          <img src="/art/rig/ground.webp" alt="" draggable={false} style={{ left: -(STAND.x + GROUND.x) * foot, top: leg - GROUND.foot * foot, width: GROUND.w * foot }} />
          <img src="/art/rig/stand.webp" alt="" draggable={false} style={{ left: -STAND.x * foot, top: -STAND.y * foot, width: STAND.w * foot }} />
          <img src="/art/rig/disc.webp" alt="" draggable={false} style={{ left: -px(100), top: -px(100), width: px(200) }} />
        </div>
        {p.ruler !== false && onChange && (
          <ol className="lev-ruler" style={{ left: -L - px(TIP) - 10 }} aria-hidden="true">
            {stops.map((v) => {
              // a small ruler has no room for 2 and 5
              const major = v === min || v === max || (v % 5 === 0 && Math.abs(yFor(v) - yFor(min)) > 14);
              return (
                <li key={v} className={`${major ? "is-major" : ""} ${v <= value ? "on" : ""}`} style={{ top: yFor(v) + p.cord }}>
                  {major && <span className="num">{v}</span>}
                </li>
              );
            })}
          </ol>
        )}

        <motion.div className="lev-beam" style={{ rotate: turn }}>
          {p.children && <div className="lev-on" style={{ left: -L, width: L }}>{p.children}</div>}
          <Stack at={-L} n={1} kind="steel" w={w} base={px(64)} pitch={pitch} tag={p.mine} />
          <Stack at={R} n={Math.ceil(value / per)} washers={per === 1} kind="blue" w={w} base={px(64)} pitch={pitch} tag={p.held} />
          <img src="/art/rig/arm-l.webp" alt="" draggable={false} style={img(-L + px(146), bare(L))} />
          <img src="/art/rig/cap-l.webp" alt="" draggable={false} style={img(-L - px(148), px(304))} />
          <img src="/art/rig/arm-r.webp" alt="" draggable={false} style={img(px(166), bare(R))} />
          <img src="/art/rig/cap-r.webp" alt="" draggable={false} style={img(R - px(156), px(304))} />
          <img src="/art/rig/hub.webp" alt="" draggable={false} style={img(-px(HUB), px(352))} />
        </motion.div>

{onChange && (
          <>
        <motion.i className="lev-cord" style={{ x: kx, y, top: px(26), height: p.cord - px(26) }} aria-hidden="true" />
        <motion.div
          className="lev-knob"
          style={{ x: kx, y: ky, width: p.knob, height: p.knob, left: -p.knob / 2, top: -p.knob / 2 }}
          role="slider"
          tabIndex={0}
          aria-label="Leverage"
          aria-orientation="vertical"
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={p.say}
          onKeyDown={keys}
          {...drag}
          onPointerCancel={drag.onPointerUp}
        >
          <img src="/art/rig/knob.webp" alt="" draggable={false} />
          {p.hint && <span className="lev-hint">{p.hint}</span>}
        </motion.div>
          </>
        )}
      </div>
    </div>
  );
}

/** Weights on one tray, and what they are worth. */
function Stack({ at, n, kind, w, base, pitch, tag, washers = true }: { washers?: boolean; at: number; n: number; kind: "steel" | "blue"; w: number; base: number; pitch: number; tag?: ReactNode }) {
  const up = (i: number) => base + (washers ? i + FIVE * Math.floor(i / 5) : i) * pitch;
  return (
    <div className="lev-load" style={{ left: at }}>
      <AnimatePresence initial={false}>
        {Array.from({ length: n }, (_, i) => (
          <motion.img
            key={i}
            src={`/art/rig/plate-${kind}.webp`}
            alt=""
            draggable={false}
            style={{ left: -w / 2, width: w, bottom: up(i), zIndex: i }}
            initial={{ y: -22, opacity: 0 }}
            animate={{ y: 0, opacity: 1, transition: { type: "spring", stiffness: 520, damping: 30 } }}
            exit={{ y: -16, opacity: 0, transition: { duration: 0.1, ease: EASE } }}
          />
        ))}
      </AnimatePresence>
      {Array.from({ length: washers ? Math.floor((n - 1) / 5) : 0 }, (_, k) => (
        <i key={k} className="lev-five" style={{ left: -w * 0.515, width: w * 1.03, bottom: up(5 * k + 5) - FIVE * pitch - 1, height: FIVE * pitch + 1, zIndex: 5 * k + 5 }} />
      ))}
      {tag && (
        <p className={`lev-tag is-${kind}`} style={{ transform: `translateY(${-(up(n - 1) + w * PLATE + 8)}px)` }}>
          {tag}
        </p>
      )}
    </div>
  );
}
