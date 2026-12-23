import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Reveal as KitReveal } from "../motion/kit";

export function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Ticks every `ms` (for countdowns and "42 s ago"). */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

/** Rolls to every new value (400 ms from zero the first time, 320 ms after that). */
export function useTicker(value: number | undefined) {
  const [shown, setShown] = useState<number | undefined>(undefined);
  const at = useRef(0);
  const started = useRef(false);
  useEffect(() => {
    if (value === undefined || !Number.isFinite(value)) return;
    const from = at.current;
    const ms = started.current ? 320 : 400;
    started.current = true;
    if (reducedMotion() || from === value) {
      at.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      at.current = k === 1 ? value : from + (value - from) * (1 - Math.pow(1 - k, 3));
      setShown(at.current);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown;
}

/** True once the element has been 15% in view (stays true). */
export function useInView<T extends Element>(threshold = 0.15) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (reducedMotion() || !("IntersectionObserver" in window)) {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen, threshold]);
  return [ref, seen] as const;
}

/**
 * Fade-rise 8 px over 220 ms the first time it scrolls into view (motion kit). `delay` is in ms,
 * in 60-70 ms steps, and maps onto the kit's 40 ms stagger (capped at 8).
 */
export function Reveal({ as = "div", className = "", children, delay = 0, ...rest }: { as?: "div" | "section" | "li" | "article"; className?: string; children: ReactNode; delay?: number; id?: string; "aria-labelledby"?: string }) {
  return (
    <KitReveal as={as} i={Math.round(delay / 70)} className={className} {...rest}>
      {children}
    </KitReveal>
  );
}

/** Width of an element via a callback ref (works when the element mounts late). */
export function useWidth<T extends HTMLElement>(fallback = 712) {
  const [w, setW] = useState(fallback);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    ro.current?.disconnect();
    if (!el) return;
    setW(Math.max(260, Math.round(el.getBoundingClientRect().width)));
    ro.current = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.current.observe(el);
  }, []);
  return [ref, w] as const;
}

/** Size of an element, measured before the first paint. */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [box, setBox] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setBox((b) => (b.w === w && b.h === h ? b : { w, h }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box] as const;
}

/** Whether a media query holds right now, and again when it changes. */
export function useMedia(query: string) {
  const [on, set] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const go = () => set(m.matches);
    go();
    m.addEventListener("change", go);
    return () => m.removeEventListener("change", go);
  }, [query]);
  return on;
}
