/** Fixed-point helpers. Token amounts and USD values use 7 decimals; oracle prices 14. */
export const SCALAR_7 = 10_000_000n;
export const PRICE_SCALAR = 100_000_000_000_000n;

export function toUnits(x: number | string, decimals = 7): bigint {
  const [w, f = ""] = String(x).split(".");
  const frac = (f + "0".repeat(decimals)).slice(0, decimals);
  const neg = w.startsWith("-");
  const v = BigInt(w.replace("-", "") || "0") * 10n ** BigInt(decimals) + BigInt(frac || "0");
  return neg ? -v : v;
}

export function fromUnits(v: bigint | number | string, decimals = 7): number {
  return Number(BigInt(v)) / 10 ** decimals;
}

export function fmt(v: bigint | number | string, decimals = 7, shown = 2): string {
  return fromUnits(v, decimals).toLocaleString("en-US", { minimumFractionDigits: shown, maximumFractionDigits: shown });
}

/** Leverage with 7 decimals as "3.01x" / "-2.00x". */
export function fmtLeverage(v: bigint | number | string): string {
  return `${fromUnits(v).toFixed(2)}x`;
}

/** Oracle price (14 decimals) as a number. */
export function price(v: bigint | number | string): number {
  return fromUnits(v, 14);
}
