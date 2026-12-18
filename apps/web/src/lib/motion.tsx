import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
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

/** Counts up to the first real value over 400 ms, then follows it without animation. */
export function useTicker(value: number | undefined) {
  const [shown, setShown] = useState<number | undefined>(undefined);
  const started = useRef(false);
  useEffect(() => {
    if (value === undefined || !Number.isFinite(value)) return;
    if (started.current || reducedMotion()) {
      setShown(value);
      return;
    }
    started.current = true;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 400);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(value * e);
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
