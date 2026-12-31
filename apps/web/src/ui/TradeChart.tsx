/**
 * The price, as big as the page allows. Candles are green and red, as on every exchange. The trader's own floor, where the
 * position would be closed, is a dashed line over a red field, and comes nearer as the lever is pulled. The dotted line tracks the current quote, even on longer Gate candles.
 */
import { useEffect, useRef, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { CandlestickSeries, createChart, CrosshairMode, LineStyle, type AutoscaleInfo, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import type { Candles, Step } from "../lib/candles";
import { priceStr } from "../lib/format";
import { awayStr } from "../lib/trade";

const INK = "#565d78";
const UP = "#12936a";
const DOWN = "#d6404f";

/** A price that matters to the trader, drawn over the candles. */
export interface Level {
  key: "liq" | "entry" | "take" | "stop" | "limit";
  price: number;
  /** How far the liquidation is, as the contract measures it. With two prices that isn't from the middle on screen. */
  away?: number;
  label: string;
  /** What stands behind the price. */
  more?: ReactNode;
  long: boolean;
  /** Called while it is dragged. Without it the line stays where it is. */
  move?: (price: number) => void;
}
/** The candles keep this much of the height. A level that would take more waits at the edge, with its distance. */
const CANDLES = 0.62;
/** A liquidation price too far to be drawn waits in a strip outside the chart, px: no candle and no price of the scale is in it. */
const STRIP = 32;
/** Above the chart of a wide window the choice of candles stands in the same strip. */
const STRIP_UP = 60;
/** Labels this high stand beside the choice of candles, not under it. */
const CORNER = 74;
/** Least distance between two labels, px. */
const APART = 24;

/** The price tag is about this high. A price of the scale nearer to it than that, or this near to an end, isn't written. */
const TAG = 23;
const EDGE = 10;

/** Candles shown at first, by the width there is. */
const shown = (w: number) => Math.round(w / 8.2);

export function TradeChart({ candles, price, step, levels, label }: { candles: Candles; price?: number; step: Step; levels: Level[]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi>(undefined);
  const series = useRef<ISeriesApi<"Candlestick">>(undefined);
  /** Start of the newest candle that is drawn. */
  const newest = useRef(0);
  const drawn = useRef<string | undefined>(undefined);
  const now = useRef(price);
  now.current = price;
  const mark = useRef<IPriceLine>(undefined);
  const want = useRef(levels);
  want.current = levels;
  const lines = useRef(new Map<string, HTMLDivElement>());
  const scale = useRef<HTMLDivElement>(null);
  /** How far the scale reaches past the candles for the levels, in candle heights: where it is and where it is going. */
  const room = useRef<{ down: number; up: number }>(undefined);
  const goal = useRef({ down: 0, up: 0 });
  /** Where the liquidation price lies when the scale doesn't reach it, and the side its strip is on now. */
  const beyond = useRef<"" | "down" | "up">("");
  const strip = useRef<"" | "down" | "up">("");

  useEffect(() => {
    const el = box.current!;
    const bare = (v: number) => priceStr(v).replace("$", "");
    let marks: number[] = [];
    const c = createChart(el, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: INK, fontFamily: '"Mochlos Num", "Mozilla Text", sans-serif', fontSize: 14, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: "rgba(18,26,54,0.09)", style: LineStyle.Dashed } },
      // its prices are written by `follow`, because the chart itself writes them under the price tag and over the edge
      rightPriceScale: { borderVisible: false, textColor: "transparent", scaleMargins: { top: 0.1, bottom: 0.08 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 6, minBarSpacing: 2 },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "rgba(18,26,54,0.35)", labelBackgroundColor: "#121a36" }, horzLine: { color: "rgba(18,26,54,0.35)", labelBackgroundColor: "#121a36" } },
      localization: {
        priceFormatter: bare,
        tickmarksPriceFormatter: (list: number[]) => {
          marks = [...list];
          return marks.map(bare);
        },
      },
    });
    const s = c.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
      borderVisible: false,
      priceLineVisible: false,
      lastValueVisible: false,
      // the levels that are near enough to share the picture with the candles make room for themselves, nearest first
      autoscaleInfoProvider: (own: () => AutoscaleInfo | null) => {
        const a = own();
        if (!a?.priceRange) return a;
        let { minValue: lo, maxValue: hi } = a.priceRange;
        // the price of now is in the picture as long as the newest candle is
        if (now.current && c.timeScale().scrollPosition() > -1) {
          lo = Math.min(lo, now.current);
          hi = Math.max(hi, now.current);
        }
        const tall = hi - lo || hi * 1e-4;
        const most = 1 / CANDLES - 1;
        const need = { down: 0, up: 0 };
        const far = (v: number) => Math.max(0, lo - v, v - hi) / tall;
        const liq = want.current.find((l) => l.key === "liq");
        beyond.current = !liq ? "" : liq.price < lo ? "down" : liq.price > hi ? "up" : "";
        for (const { key, price: v } of [...want.current].sort((x, y) => far(x.price) - far(y.price))) {
          const down = Math.max(need.down, (lo - v) / tall);
          const up = Math.max(need.up, (v - hi) / tall);
          if (down + up > most) break;
          need.down = down;
          need.up = up;
          if (key === "liq") beyond.current = "";
        }
        goal.current = need;
        room.current ??= need;
        return { ...a, priceRange: { minValue: lo - room.current.down * tall, maxValue: hi + room.current.up * tall } };
      },
    });
    chart.current = c;
    series.current = s;
    // the canvas can't wait for a font by itself
    void document.fonts.load('500 14px "Mochlos Num"').then(() => c.applyOptions({ layout: { fontSize: 14 } }));

    // the levels are elements over the canvas: they follow the price scale, whoever moves it
    let raf = 0;
    const wide = window.matchMedia("(min-width: 900px)");
    const quick = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0.22;
    let turn = 0;
    /** How each label stands: under its line instead of over it, and without what comes after its price. */
    const stands = new Map<string, { under: boolean; brief: boolean }>();
    /** How many candles stand where a label of this width would, `y` being its middle. */
    const covers = (label: HTMLElement, wide: number, y: number) => {
      const x = label.offsetLeft, half = label.offsetHeight / 2 + 2;
      const from = c.timeScale().coordinateToLogical(x - 6), to = c.timeScale().coordinateToLogical(x + wide + 6);
      if (from === null || to === null) return 0;
      let n = 0;
      for (let i = Math.max(0, Math.floor(from)); i <= to; i++) {
        const k = s.dataByIndex(i) as { high: number; low: number } | null;
        const top = k && s.priceToCoordinate(k.high), bottom = k && s.priceToCoordinate(k.low);
        if (typeof top === "number" && typeof bottom === "number" && top < y + half && bottom > y - half) n++;
      }
      return n;
    };
    const follow = () => {
      const names = scale.current;
      if (!names) {
        // the page is being left: React takes the labels away a moment before it stops this
        raf = requestAnimationFrame(follow);
        return;
      }
      const r = room.current;
      const g = goal.current;
      if (r && (r.down !== g.down || r.up !== g.up)) {
        const step = (from: number, to: number) => (Math.abs(to - from) < 0.004 ? to : from + (to - from) * quick);
        room.current = { down: step(r.down, g.down), up: step(r.up, g.up) };
        s.applyOptions({});
      }
      const side = `${c.priceScale("right").width()}px`;
      const liq = want.current.find((l) => l.key === "liq");
      let edge = beyond.current;
      if (!c.priceScale("right").options().autoScale) {
        // somebody pulled at the scale: what is in the picture decides, and it has to come well inside before the strip closes
        const y0 = liq && s.priceToCoordinate(liq.price);
        const slack = strip.current ? 40 : 0;
        const tall = el.clientHeight - c.timeScale().height();
        edge = typeof y0 !== "number" ? "" : y0 < slack ? "up" : y0 > tall - slack ? "down" : "";
      }
      const above = wide.matches ? STRIP_UP : STRIP;
      if (edge !== strip.current) {
        strip.current = edge;
        el.style.bottom = edge === "down" ? `${STRIP}px` : "0";
      }
      // the chart begins below a strip on top
      const o = edge === "up" ? above : 0;
      if (el.offsetTop !== o) el.style.top = `${o}px`;
      const h = el.clientHeight - c.timeScale().height();
      // the prices of the scale, behind the chart's own tags
      const tag = now.current ? s.priceToCoordinate(now.current) : null;
      names.style.width = side;
      names.style.top = `${o}px`;
      while (names.childElementCount < marks.length) names.append(document.createElement("span"));
      [...(names.children as HTMLCollectionOf<HTMLElement>)].forEach((e, i) => {
        const y = i < marks.length ? s.priceToCoordinate(marks[i]) : null;
        e.hidden = y === null || y < EDGE || y > h - EDGE || (tag !== null && Math.abs(y - tag) < TAG);
        if (e.hidden) return;
        const text = bare(marks[i]);
        if (e.textContent !== text) e.textContent = text;
        e.style.transform = `translateY(calc(${y!.toFixed(1)}px - 50%))`;
      });
      turn++;
      const tags: { el: HTMLElement; y: number; line: number }[] = [];
      for (const l of want.current) {
        const line = lines.current.get(l.key);
        if (!line) continue;
        const at = s.priceToCoordinate(l.price);
        if (at === null) {
          line.style.opacity = "0";
          continue;
        }
        const waits = l.key === "liq" ? edge : "";
        const out = waits || (at < 0 ? "up" : at > h ? "down" : "");
        const y = waits === "up" ? o : waits ? el.offsetHeight : o + Math.max(0, Math.min(h, at));
        line.style.opacity = "1";
        line.dataset.out = l.key === "liq" ? waits : out;
        line.style.transform = `translateY(${y.toFixed(1)}px)`;
        line.style.setProperty("--rest", `${(waits === "up" ? above : waits ? STRIP : l.long ? h - y : y).toFixed(1)}px`);
        line.style.right = waits ? "calc(-1 * var(--pr))" : side;
        const name = line.firstElementChild as HTMLElement;
        if (waits) {
          // beside the choice of candles above, in the middle of the strip below
          const mid = waits === "down" ? STRIP / 2 : wide.matches ? 22 - above : -above / 2;
          name.style.transform = `translateY(calc(-50% + ${mid}px))`;
          name.classList.toggle("is-top", waits === "up");
          continue;
        }
        // over the line for a long, under it for a short
        let over = l.key === "liq" ? l.long : out ? out === "down" : true;
        // the others stand where no candle is: over the line, else under it, else the same with the price alone; if none is free, where the fewest are
        if (l.key !== "liq" && !out) {
          if (turn % 12 === 1) {
            name.classList.remove("is-brief");
            const full = name.offsetWidth, more = name.querySelector<HTMLElement>("b ~ *");
            const short = more ? more.offsetLeft : full;
            const free = [full, short].flatMap((wide, i) => [false, true].map((under) => ({ under, brief: i > 0, wide })));
            const on = free.map((f) => covers(name, f.wide, at + (f.under ? 15 : -13)));
            stands.set(l.key, free[on.indexOf(Math.min(...on))]);
          }
          over = !stands.get(l.key)?.under;
        }
        name.classList.toggle("is-brief", l.key !== "liq" && !out && !!stands.get(l.key)?.brief);
        tags.push({ el: name, y: y + (over ? -13 : 15), line: y });
      }
      // no two labels on top of each other
      tags.sort((p, q) => p.y - q.y);
      for (let i = 1; i < tags.length; i++) tags[i].y = Math.max(tags[i].y, tags[i - 1].y + APART);
      for (let i = tags.length - 1, top = o + h - 6; i >= 0; i--) top = (tags[i].y = Math.min(tags[i].y, top)) - APART;
      for (const t of tags) {
        t.el.style.transform = `translateY(calc(-50% + ${(t.y - t.line).toFixed(1)}px))`;
        t.el.classList.toggle("is-top", t.y < CORNER);
      }
      raf = requestAnimationFrame(follow);
    };
    raf = requestAnimationFrame(follow);
    return () => {
      cancelAnimationFrame(raf);
      c.remove();
      chart.current = series.current = mark.current = undefined;
    };
  }, []);

  useEffect(() => {
    const s = series.current;
    const c = chart.current;
    if (!s || !c) return;
    const reset = drawn.current !== candles.key || !newest.current;
    drawn.current = candles.key;
    s.setData(candles.rows.map((r) => ({ ...r, time: r.time as UTCTimestamp })));
    const n = candles.rows.length;
    newest.current = candles.rows.at(-1)?.time ?? 0;
    // Updating our newest candle must not undo the visitor's zoom or pan.
    if (!reset) return;
    room.current = undefined;
    if (n) c.timeScale().setVisibleLogicalRange({ from: n - shown(box.current!.clientWidth), to: n + 5 });
    c.applyOptions({ timeScale: { timeVisible: step !== "1d" } });
    c.priceScale("right").applyOptions({ autoScale: true });
  }, [candles.key, candles.rows, step]);

  useEffect(() => {
    if (!newest.current) return;
    for (const r of candles.tail) {
      series.current?.update({ ...r, time: r.time as UTCTimestamp }, r.time < newest.current);
      newest.current = Math.max(newest.current, r.time);
    }
  }, [candles.tail, candles.rows]);

  useEffect(() => {
    const s = series.current;
    if (!s) return;
    if (!price) {
      if (mark.current) s.removePriceLine(mark.current);
      mark.current = undefined;
      return;
    }
    if (mark.current) mark.current.applyOptions({ price });
    else mark.current = s.createPriceLine({ price, color: "#121a36", lineStyle: LineStyle.Dotted, lineWidth: 1, axisLabelVisible: true, axisLabelColor: "#121a36", axisLabelTextColor: "#ffffff" });
    s.applyOptions({});
  }, [price]);

  // a moved level changes how much of the scale it needs
  const at = levels.map((l) => l.price.toFixed(2)).join();
  useEffect(() => {
    series.current?.applyOptions({});
    chart.current?.priceScale("right").applyOptions({ autoScale: true });
  }, [at]);

  const drag = (l: Level) => {
    if (!l.move) return {};
    const to = (e: PointerEvent<HTMLElement>) => {
      const y = e.clientY - box.current!.getBoundingClientRect().top;
      const v = series.current?.coordinateToPrice(Math.max(2, Math.min(box.current!.clientHeight - 32, y)));
      if (v) l.move!(v);
    };
    return {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => e.currentTarget.hasPointerCapture(e.pointerId) && to(e),
    };
  };
  return (
    <div className="tchart" role="group" aria-label={label}>
      <div className="tchart-scale num" ref={scale} aria-hidden="true" />
      <div className="tchart-in" ref={box} />
      {levels.map((l) => (
        <div
          key={l.key}
          className={`tline is-${l.key} ${l.long ? "is-long" : "is-short"} ${l.move ? "can-move" : ""}`}
          style={{ opacity: 0 } as CSSProperties}
          ref={(e) => {
            if (e) lines.current.set(l.key, e);
            else lines.current.delete(l.key);
          }}
          {...drag(l)}
        >
          <span>
            {l.label} <b className="num">{priceStr(l.price)}</b>
            {l.more}
            {l.away === undefined ? null : <i className="tline-far">{awayStr(l.away)} away</i>}
          </span>
        </div>
      ))}
      {!candles.rows.length && <p className="tchart-wait">{candles.error ?? "Reading prices…"}</p>}
    </div>
  );
}
