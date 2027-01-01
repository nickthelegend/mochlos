/**
 * The price over time. The trader's own lines lie over the candles as elements, so that a limit, a take profit and a stop
 * loss can be dragged; the price where the position would be closed has a red field behind it. The price line is the
 * newest signed one, also over the longer candles, which come from an exchange.
 */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { CandlestickSeries, HistogramSeries, createChart, CrosshairMode, LineStyle, type AutoscaleInfo, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { sourceOf, STEPS, type Candles, type Step } from "../lib/candles";
import { priceStr } from "../lib/format";
import { awayStr } from "../lib/trade";

const INK = "#949aa3";
const UP = "#22c98e";
const DOWN = "#f0616d";
const FONT = "'Outfit Variable', ui-sans-serif, system-ui";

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
/** Labels this high stand beside the four numbers of the candle, not under them. */
const CORNER = 34;
/** Least distance between two labels, px. */
const APART = 24;

/** The price tag is about this high. A price of the scale nearer to it than that, or this near to an end, isn't written. */
const TAG = 23;
const EDGE = 10;

/** Candles shown at first, by the width there is. */
const shown = (w: number) => Math.round(w / 7);

export function PriceChart({ candles, price, step, levels, label, className = "" }: { candles: Candles; price?: number; step: Step; levels: Level[]; label: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi>(undefined);
  const series = useRef<ISeriesApi<"Candlestick">>(undefined);
  const volume = useRef<ISeriesApi<"Histogram">>(undefined);
  const [over, setOver] = useState<Ohlc>();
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
      layout: { background: { color: "transparent" }, textColor: INK, fontFamily: FONT, fontSize: 12, attributionLogo: false },
      grid: { vertLines: { color: "rgba(38,40,44,.55)" }, horzLines: { color: "rgba(38,40,44,.55)" } },
      // its prices are written by `follow`, because the chart itself writes them under the price tag and over the edge
      rightPriceScale: { borderVisible: false, textColor: "transparent", scaleMargins: { top: 0.1, bottom: 0.2 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 6, minBarSpacing: 2 },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "#3a3d42", labelBackgroundColor: "#222428" }, horzLine: { color: "#3a3d42", labelBackgroundColor: "#222428" } },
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
    const v = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.84, bottom: 0 }, visible: false });
    c.subscribeCrosshairMove((e) => setOver(e.seriesData.get(s) as Ohlc | undefined));
    chart.current = c;
    series.current = s;
    volume.current = v;
    // the canvas can't wait for a font by itself
    void document.fonts.load('12px "Outfit Variable"').then(() => chart.current === c && c.applyOptions({ layout: { fontFamily: FONT } }));

    // the levels are elements over the canvas: they follow the price scale, whoever moves it
    let raf = 0;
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
      if (edge !== strip.current) {
        strip.current = edge;
        el.style.bottom = edge === "down" ? `${STRIP}px` : "0";
      }
      // the chart begins below a strip on top
      const o = edge === "up" ? STRIP : 0;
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
        line.style.setProperty("--rest", `${(waits ? STRIP : l.long ? h - y : y).toFixed(1)}px`);
        line.style.right = waits ? "0px" : side;
        const name = line.firstElementChild as HTMLElement;
        if (waits) {
          const mid = waits === "down" ? STRIP / 2 : -STRIP / 2;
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
      chart.current = series.current = volume.current = mark.current = undefined;
    };
  }, []);

  useEffect(() => {
    const s = series.current;
    const c = chart.current;
    if (!s || !c) return;
    const reset = drawn.current !== candles.key || !newest.current;
    drawn.current = candles.key;
    s.setData(candles.rows.map(({ volume: _, ...r }) => ({ ...r, time: r.time as UTCTimestamp })));
    volume.current?.setData(candles.rows.flatMap((r) => (r.volume === undefined ? [] : [bar(r)])));
    const n = candles.rows.length;
    newest.current = candles.rows.at(-1)?.time ?? 0;
    // Updating our newest candle must not undo the visitor's zoom or pan.
    if (!reset) return;
    room.current = undefined;
    if (n) c.timeScale().setVisibleLogicalRange({ from: n - shown(box.current!.clientWidth), to: n + 5 });
    c.applyOptions({ timeScale: { timeVisible: step !== "1d" && step !== "1w" } });
    c.priceScale("right").applyOptions({ autoScale: true });
  }, [candles.key, candles.rows, step]);

  useEffect(() => {
    if (!newest.current) return;
    for (const r of candles.tail) {
      const { volume: traded, ...k } = r;
      series.current?.update({ ...k, time: r.time as UTCTimestamp }, r.time < newest.current);
      if (traded !== undefined) volume.current?.update(bar(r), r.time < newest.current);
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
    const open = candles.tail.at(-1)?.open ?? candles.rows.at(-1)?.open ?? price;
    const color = price >= open ? UP : DOWN;
    if (mark.current) mark.current.applyOptions({ price, color, axisLabelColor: color });
    else mark.current = s.createPriceLine({ price, color, lineStyle: LineStyle.Dotted, lineWidth: 1, axisLabelVisible: true, axisLabelColor: color, axisLabelTextColor: "#05070f" });
    s.applyOptions({});
  }, [price, candles.rows, candles.tail]);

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
  const newestRow = candles.tail.at(-1) ?? candles.rows.at(-1);
  const k = over ?? newestRow;
  return (
    <div className={`relative min-h-0 ${className}`}>
      {k ? (
        <div className={`num pointer-events-none absolute left-4 top-2 z-10 flex flex-wrap gap-x-3 text-[13px] leading-5 ${k.close >= k.open ? "text-buy" : "text-sell"}`}>
          {([["O", k.open], ["H", k.high], ["L", k.low], ["C", k.close]] as const).map(([n, v]) => (
            <span key={n}>
              <span className="mr-1 text-t3">{n}</span>
              {priceStr(v).replace("$", "")}
            </span>
          ))}
        </div>
      ) : null}
      <div className="kchart" role="group" aria-label={label}>
        <div className="kchart-scale num" ref={scale} aria-hidden="true" />
        <div className="kchart-in" ref={box} />
        {levels.map((l) => (
          <div
            key={l.key}
            data-level={l.key}
            className={`kline is-${l.key} ${l.long ? "is-long" : "is-short"} ${l.move ? "can-move" : ""}`}
            style={{ opacity: 0 } as CSSProperties}
            ref={(e) => {
              if (e) lines.current.set(l.key, e);
              else lines.current.delete(l.key);
            }}
            {...drag(l)}
          >
            <span>
              {l.label} <b className="num">{priceStr(l.price).replace("$", "")}</b>
              {l.more}
              {l.away === undefined ? null : <i className="kline-far">{awayStr(l.away)} away</i>}
            </span>
          </div>
        ))}
      </div>
      {!candles.rows.length ? <div className={`absolute inset-0 grid place-items-center px-6 text-center text-[14px] ${candles.error ? "text-sell" : "text-t3"}`}>{candles.error ?? "Loading…"}</div> : null}
    </div>
  );
}

type Ohlc = { open: number; high: number; low: number; close: number };
const bar = (r: { time: number; open: number; close: number; volume?: number }) => ({ time: r.time as UTCTimestamp, value: r.volume ?? 0, color: r.close >= r.open ? "rgba(34,201,142,.35)" : "rgba(240,97,109,.35)" });

const NAMES: Record<Step, string> = { "1m": "1m", "5m": "5m", "15m": "15m", "1h": "1H", "4h": "4H", "1d": "1D", "1w": "1W" };
export function IntervalBar({ value, onChange }: { value: Step; onChange: (s: Step) => void }) {
  return (
    <div className="flex items-center" role="radiogroup" aria-label="Candle interval">
      {STEPS.map((s) => (
        <button key={s} type="button" role="radio" aria-checked={value === s} title={sourceOf(s) === "Ours" ? "Made of our signed prices" : "Trades on Gate"} onClick={() => onChange(s)} className={`h-9 min-w-10 rounded-lg px-2 text-[14px] transition-colors max-lg:h-11 max-lg:min-w-11 ${value === s ? "font-medium text-t1" : "text-t3 hover:text-t1"}`}>
          {NAMES[s]}
        </button>
      ))}
    </div>
  );
}
