/** Light custom SVG line chart: ultramarine 1.5 px line, area fade, drafting grid, hollow markers, crosshair tag. */
import { useMemo, useState, type PointerEvent as RPointerEvent } from "react";
import { useWidth } from "../lib/motion";

export interface Pt {
  t: number;
  v: number;
}
export interface Marker extends Pt {
  label: string;
  href?: string;
}

export function LineChart({ data, markers = [], height = 280, fmt, ariaLabel, xFmt }: { data: Pt[]; markers?: Marker[]; height?: number; fmt: (v: number) => string; ariaLabel: string; xFmt?: (t: number) => string }) {
  const [ref, w] = useWidth<HTMLDivElement>(720);
  const [hover, setHover] = useState<number | null>(null);
  const all = [...data, ...markers];
  // room for the longest price on the axis: $0.000616 needs more than $1.07
  const widest = Math.max(0, ...all.map((p) => fmt(p.v).length));
  const pad = { l: 8, r: Math.max(72, widest * 9 + 14), t: 16, b: 28 };
  const geo = useMemo(() => {
    if (all.length === 0) return null;
    const t0 = Math.min(...all.map((p) => p.t));
    const t1 = Math.max(...all.map((p) => p.t));
    let v0 = Math.min(...all.map((p) => p.v));
    let v1 = Math.max(...all.map((p) => p.v));
    if (v1 - v0 < Math.abs(v1) * 0.002) {
      v0 -= Math.abs(v0) * 0.002 || 0.001;
      v1 += Math.abs(v1) * 0.002 || 0.001;
    }
    const span = v1 - v0;
    v0 -= span * 0.12;
    v1 += span * 0.12;
    const x = (t: number) => pad.l + (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)) * (w - pad.l - pad.r);
    const y = (v: number) => pad.t + (1 - (v - v0) / (v1 - v0)) * (height - pad.t - pad.b);
    return { t0, t1, v0, v1, x, y };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, markers, w, height]);
  if (!geo) return null;
  const { x, y, v0, v1, t0, t1 } = geo;
  const sorted = [...data].sort((a, b) => a.t - b.t);
  const line = sorted.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const area = sorted.length ? `${line} L${x(sorted.at(-1)!.t).toFixed(1)},${height - pad.b} L${x(sorted[0].t).toFixed(1)},${height - pad.b} Z` : "";
  const lines = height < 140 ? 2 : 4;
  const ticks = Array.from({ length: lines }, (_, i) => v0 + ((v1 - v0) * (i + 0.5)) / lines);
  const xt = [0, 0.33, 0.66, 1].map((k) => t0 + (t1 - t0) * k);
  const hp = hover !== null ? sorted[hover] : null;
  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * w;
    let best = 0;
    sorted.forEach((p, i) => {
      if (Math.abs(x(p.t) - px) < Math.abs(x(sorted[best].t) - px)) best = i;
    });
    setHover(best);
  };
  const xf = xFmt ?? ((t: number) => new Date(t).toISOString().slice(11, 16));
  return (
    <div className="chart" ref={ref}>
      <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} role="img" aria-label={ariaLabel} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="area-fade" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#2e3cf6" stopOpacity="0.16" />
            <stop offset="1" stopColor="#2e3cf6" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} className="grid-line" />
            <text x={w - pad.r + 10} y={y(v) + 4} className="axis-text">
              {fmt(v)}
            </text>
          </g>
        ))}
        {xt.map((t, i) => (
          <text key={i} x={x(t)} y={height - 8} className="axis-text" textAnchor={i === 0 ? "start" : i === 3 ? "end" : "middle"}>
            {xf(t)}
          </text>
        ))}
        {area && <path d={area} fill="url(#area-fade)" />}
        {line && <path d={line} className="chart-line" />}
        {markers.map((m, i) => {
          const c = <circle cx={x(m.t)} cy={y(m.v)} r={5} className="marker" />;
          return m.href ? (
            <a key={i} href={m.href} target="_blank" rel="noreferrer" aria-label={m.label}>
              <title>{m.label}</title>
              {c}
            </a>
          ) : (
            <g key={i}>
              <title>{m.label}</title>
              {c}
            </g>
          );
        })}
        {hp && (
          <g className="crosshair">
            <line x1={x(hp.t)} x2={x(hp.t)} y1={pad.t} y2={height - pad.b} />
            <circle cx={x(hp.t)} cy={y(hp.v)} r={4} className="marker" />
          </g>
        )}
      </svg>
      {hp && (
        <span className="chart-tag" style={{ left: Math.min(w - 150, Math.max(0, x(hp.t) - 60)), top: Math.max(0, y(hp.v) - 40) }}>
          {fmt(hp.v)} · {xf(hp.t)}
        </span>
      )}
    </div>
  );
}
