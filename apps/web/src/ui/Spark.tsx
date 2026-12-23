/** A week in 96 by 34 pixels. */
export function Spark({ points, up }: { points?: number[]; up: boolean }) {
  if (!points) return <span className="spark" />;
  const [lo, hi] = [Math.min(...points), Math.max(...points)];
  const d = points.map((v, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * 96).toFixed(1)},${(32 - ((v - lo) / (hi - lo || 1)) * 30).toFixed(1)}`).join("");
  return (
    <svg className={`spark ${up ? "up" : "down"}`} viewBox="0 0 96 34" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
