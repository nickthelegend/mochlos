import { amount, fromUnits, price as oraclePrice } from "@mochlos/sdk";

export const n7 = (v: bigint | number | string | undefined) => (v === undefined ? NaN : fromUnits(BigInt(v)));
export const px = (v: bigint | number | string | undefined) => (v === undefined ? NaN : oraclePrice(BigInt(v)));

export const usd = (v: number, digits = 2) => (Number.isFinite(v) ? amount(v, digits, "$") : "–");
export const num = (v: number, digits = 2) => (Number.isFinite(v) ? amount(v, digits) : "–");

/** What a payment brought: +0.0344. */
export const plus = (v: number) => (v >= 0.0001 ? `+${amount(v)}` : amount(v));

/** A gain or a loss in dollars, with more digits under a cent: +$3.30, −$0.0035. */
export const signedUsd = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}${usd(Math.abs(v), v && Math.abs(v) < 0.01 ? 4 : 2)}`;

/** Price with sensible precision: gold 4,470.68, euro 1.1702, XLM 0.2199, Argentine peso 0.000681. */
export function priceStr(v: number) {
  if (!Number.isFinite(v)) return "–";
  return usd(v, v >= 20 ? 2 : v >= 0.02 ? 4 : 6);
}

export const lev = (v: number) => (Number.isFinite(v) ? `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}×` : "–");
/** A multiplier as the notes contract keeps it, with 7 decimals: 50_000_000n is "5x". (Trade keeps hundredths, and `Market.max` is already whole.) */
export const times = (v: bigint) => `${Number(n7(v).toFixed(2))}x`;
export const pct = (v: number, digits = 2) => (Number.isFinite(v) ? `${(v * 100).toFixed(digits)}%` : "–");
/** A change: +1.20%, −0.35%. One that rounds to nothing has no sign: 0.00%. */
export const signedPct = (v: number, digits = 2) => (Number.isFinite(v) ? `${{ up: "+", down: "−", "": "" }[trend(v, digits)]}${Math.abs(v * 100).toFixed(digits)}%` : "–");
/** Its colour, by what is printed. */
export const trend = (v: number, digits = 2) => {
  const shown = Number((v * 100).toFixed(digits));
  return shown > 0 ? "up" : shown < 0 ? "down" : "";
};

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
