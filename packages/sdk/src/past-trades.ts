/** Written by `pnpm year:trade`: on how many of the 365 days before 2026-12-24 a position opened at 00:00 UTC would have been liquidated within a day, at 2x, 3x and so on. Hourly highs and lows of Gate. */
export const PAST_TRADES_TO = "2026-12-24";
export const PAST_TRADES: Record<string, { long: number[]; short: number[] }> = {
  SPY: { long: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1], short: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  QQQ: { long: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 4], short: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1] },
  GLD: { long: [0, 0, 0, 0, 0, 0, 1, 2, 3, 5, 6, 8, 9, 12, 12, 14, 16, 19, 19], short: [0, 0, 0, 0, 0, 0, 0, 1, 2, 2, 2, 2, 3, 4, 4, 8, 12, 15, 16] },
  NVDA: { long: [0, 0, 0, 0, 0, 1, 1, 3, 3], short: [0, 0, 1, 1, 1, 1, 1, 2, 3] },
  AAPL: { long: [0, 0, 0, 0, 0, 0, 0, 0, 1], short: [0, 0, 0, 0, 0, 0, 0, 0, 0] },
  TSLA: { long: [0, 0, 0, 0, 0, 1, 3, 3, 3], short: [0, 0, 0, 0, 0, 0, 0, 0, 0] },
};
