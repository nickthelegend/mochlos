/**
 * The contract's own rule (contracts/stock-feed/src/rule.rs), so that the log can say why a ticker has no price before
 * anything is sent. The contract decides; this only explains. Both are tested on the same examples.
 */
export const close = (a: bigint, b: bigint) => (a > b ? a - b : b - a) * 100n <= (a < b ? a : b);

export function agree(prices: bigint[]): { price: bigint; all: boolean } | null {
  const [a, b, c] = [...prices].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  const between = (low: bigint, high: bigint) => low + (high - low) / 2n;
  if (a === undefined || b === undefined) return null;
  if (c === undefined) return close(a, b) ? { price: between(a, b), all: false } : null;
  const low = close(a, b), high = close(b, c);
  if (low && high) return { price: b, all: close(a, c) };
  return low ? { price: between(a, b), all: false } : high ? { price: between(b, c), all: false } : null;
}

export const jumps = (last: bigint, now: bigint) => (now > last ? now - last : last - now) * 100n > last * 15n;
