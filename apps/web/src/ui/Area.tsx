/** One line over time with a soft field under it. */
import { AreaSeries, createChart, LineStyle, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef } from "react";

export function Area({ points, label, format, className = "", color = "#8b98ff" }: { points: [number, number][]; label: string; format: (v: number) => string; className?: string; color?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi>(undefined);
  const series = useRef<ISeriesApi<"Area">>(undefined);
  const say = useRef(format);
  say.current = format;
  useEffect(() => {
    const c = createChart(box.current!, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: "#949aa3", fontFamily: "'Outfit Variable', ui-sans-serif, system-ui", fontSize: 12, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: "rgba(38,40,44,.55)" } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.02 } },
      timeScale: { borderVisible: false, timeVisible: false, minBarSpacing: 0.1 },
      crosshair: { vertLine: { color: "#3a3d42", labelBackgroundColor: "#222428" }, horzLine: { color: "#3a3d42", labelBackgroundColor: "#222428" } },
      handleScroll: false,
      handleScale: false,
    });
    series.current = c.addSeries(AreaSeries, { lineColor: color, lineWidth: 2, topColor: `${color}55`, bottomColor: `${color}00`, priceLineStyle: LineStyle.Dotted, priceLineColor: color, lastValueVisible: true, priceFormat: { type: "custom", formatter: (v: number) => say.current(v), minMove: 0.01 } });
    chart.current = c;
    return () => {
      c.remove();
      chart.current = series.current = undefined;
    };
  }, [color]);
  useEffect(() => {
    if (!points.length) return;
    // even steps, so that a day is as wide as any other day; the last step is now
    const from = points[0][0], to = Math.max(Date.now() / 1000, points.at(-1)![0]), n = Math.max(1, Math.min(240, Math.floor(to - from)));
    let i = 0;
    const rows = Array.from({ length: n + 1 }, (_, k) => {
      const at = from + ((to - from) * k) / n;
      while (i + 1 < points.length && points[i + 1][0] <= at + 1) i++;
      return { time: Math.round(at) as UTCTimestamp, value: points[i][1] };
    });
    // a few days of it: the hours; longer: the dates
    chart.current?.applyOptions({ timeScale: { timeVisible: to - from < 3 * 86_400, secondsVisible: false } });
    series.current?.setData(rows);
    const fit = () => chart.current?.timeScale().setVisibleLogicalRange({ from: 0, to: n });
    fit();
    const ro = new ResizeObserver(() => requestAnimationFrame(fit));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, [points, color]);
  return <div ref={box} className={className} role="img" aria-label={label} />;
}
