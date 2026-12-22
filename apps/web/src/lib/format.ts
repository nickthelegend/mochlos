import { fromUnits, price as oraclePrice } from "@mochlos/sdk";

export const n7 = (v: bigint | number | string | undefined) => (v === undefined ? NaN : fromUnits(BigInt(v)));
export const px = (v: bigint | number | string | undefined) => (v === undefined ? NaN : oraclePrice(BigInt(v)));

export function usd(v: number, digits = 2) {
  if (!Number.isFinite(v)) return "–";
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function compactUsd(v: number) {
  if (!Number.isFinite(v)) return "–";
  if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (Math.abs(v) >= 1e4) return `$${(v / 1e3).toFixed(1)}K`;
  return usd(v);
}

export function num(v: number, digits = 2) {
  if (!Number.isFinite(v)) return "–";
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Price with sensible precision: gold 4,470.68, euro 1.1702, XLM 0.2199, Argentine peso 0.000681. */
export function priceStr(v: number) {
  if (!Number.isFinite(v)) return "–";
  return usd(v, v >= 20 ? 2 : v >= 0.02 ? 4 : 6);
}

export const lev = (v: number) => (Number.isFinite(v) ? `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}×` : "–");
export const pct = (v: number, digits = 2) => (Number.isFinite(v) ? `${(v * 100).toFixed(digits)}%` : "–");
export const signedPct = (v: number, digits = 2) => (Number.isFinite(v) ? `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(digits)}%` : "–");

export const shortAddr = (a?: string) => (a ? `${a.slice(0, 4)}…${a.slice(-5)}` : "–");

export function ago(t: number | Date | undefined, now = Date.now()) {
  if (t === undefined) return "–";
  const ms = typeof t === "number" ? t : t.getTime();
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/** "12 d 04 h 31 m" until `unixSeconds`; "expired" after. */
export function countdown(unixSeconds: number, now = Date.now()) {
  let s = Math.round(unixSeconds - now / 1000);
  if (s <= 0) return "expired";
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  if (d) return `${d} d ${String(h).padStart(2, "0")} h ${String(m).padStart(2, "0")} m`;
  if (h) return `${h} h ${String(m).padStart(2, "0")} m`;
  return `${m} m ${String(sec).padStart(2, "0")} s`;
}

export function utc(d: Date | number) {
  const x = typeof d === "number" ? new Date(d) : d;
  return `${x.toISOString().slice(5, 10).replace("-", "/")} ${x.toISOString().slice(11, 16)} UTC`;
}

export function tenorLabel(seconds: number) {
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86400)} d`;
}
