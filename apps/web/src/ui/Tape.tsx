/** Real hourly candles of one market across the whole window, with the live price at their end. Nothing is drawn until they load. */
import { useEffect, useRef } from "react";
import { useCandles } from "../lib/candles";
import { priceStr } from "../lib/format";
import { usePrice } from "../lib/ticks";
import type { Market } from "../lib/trade";

const UP = "#22c98e", DOWN = "#f0616d";

export function Tape({ market, className = "" }: { market: Market; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const quote = usePrice(market);
  const { rows, tail } = useCandles(market, "1h", quote);
  const { price } = quote;
  useEffect(() => {
    const draw = () => {
      const c = cv.current, b = box.current, g = c?.getContext("2d");
      if (!c || !b || !g) return;
      const w = b.clientWidth, h = b.clientHeight;
      const r = Math.min(2, window.devicePixelRatio || 1);
      c.width = w * r;
      c.height = h * r;
      g.setTransform(r, 0, 0, r, 0, 0);
      g.clearRect(0, 0, w, h);
      const all = [...rows.filter((x) => !tail.some((y) => y.time === x.time)), ...tail];
      if (!all.length) return;
      const step = w < 700 ? 9 : 14;
      const text = price ? `${market.id} ${priceStr(price).replace("$", "")}` : "";
      g.font = `600 ${w < 700 ? 14 : 16}px "Outfit Variable"`;
      const tw = g.measureText(text).width;
      // the newest candle stands inside the page's column, with its price beside it
      const end = Math.min(w - (w < 700 ? 16 : 24), w / 2 + 596) - tw - 34;
      const k = all.slice(-Math.ceil(end / step) - 1);
      const hi = Math.max(...k.map((x) => x.high), price ?? 0), lo = Math.min(...k.map((x) => x.low), price ?? Infinity);
      const y = (p: number) => 14 + ((hi - p) / (hi - lo || 1)) * (h - 28);
      const body = step - (w < 700 ? 4 : 6);
      k.forEach((x, i) => {
        const cx = end - (k.length - 1 - i) * step;
        g.globalAlpha = Math.min(1, cx / (w * 0.22));
        if (g.globalAlpha <= 0) return;
        g.fillStyle = x.close >= x.open ? UP : DOWN;
        g.fillRect(cx - 0.75, y(x.high), 1.5, Math.max(1, y(x.low) - y(x.high)));
        g.fillRect(cx - body / 2, y(Math.max(x.open, x.close)), body, Math.max(2, Math.abs(y(x.open) - y(x.close))));
      });
      g.globalAlpha = 1;
      if (!price) return;
      const last = k.at(-1)!, tone = price >= last.open ? UP : DOWN, at = y(price);
      g.strokeStyle = tone;
      g.setLineDash([2, 4]);
      g.beginPath();
      g.moveTo(w * 0.22, at);
      g.lineTo(end + 14, at);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = tone;
      g.beginPath();
      g.roundRect(end + 14, at - 14, tw + 20, 28, 8);
      g.fill();
      g.fillStyle = "#05070f";
      g.textBaseline = "middle";
      g.fillText(text, end + 24, at + 1);
    };
    draw();
    void document.fonts.load('600 16px "Outfit Variable"').then(draw);
    const ro = new ResizeObserver(draw);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [rows, tail, price, market.id]);
  return (
    <div ref={box} className={`relative ${className}`} role="img" aria-label={`${market.id}, hourly candles${price ? `, now ${priceStr(price)}` : ""}`}>
      <canvas ref={cv} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
