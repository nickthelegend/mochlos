import { TradeState, type Median, type TradePosition } from "@mochlos/sdk";
import { toUsdc } from "./trade";

export const ETFS = ["SPY", "QQQ", "GLD"];
export const PLAY_STAKE = 10;

/** Four visible moves in three minutes. A missing tick is not a price change.
 * When all are quiet, prefer the most active eligible market, breaking ties in list order. */
export function chooseMarket(prices: Record<string, Median[]>, eligible: string[], now: number) {
  let best: string | undefined;
  let most = -1;
  for (const id of ETFS) {
    if (!eligible.includes(id)) continue;
    const window = (prices[id] ?? []).filter(([at]) => at >= now - 180 && at <= now);
    let moves = 0;
    for (let i = 1; i < window.length; i++) {
      const [at, price] = window[i], [before, last] = window[i - 1];
      if (at - before === 10 && price.toFixed(2) !== last.toFixed(2)) moves++;
    }
    if (moves >= 4) return id;
    if (moves > most) {
      most = moves;
      best = id;
    }
  }
  return best;
}

export interface PendingPlay {
  ticker: string;
  leverage: number;
  until: number;
}

/** Scope to this contract and wallet. This is a reminder to check, never proof of an order. */
export function pendingPlay(key: string): PendingPlay | undefined {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? "null");
    if (p && ETFS.includes(p.ticker) && Number.isInteger(p.leverage) && p.leverage >= 2 && p.leverage <= 20 && Number.isFinite(p.until)) return p;
  } catch { /* Storage may be unavailable. Keep checking the wallet. */ }
}

export function rememberPlay(key: string, p?: PendingPlay) {
  try {
    if (p) localStorage.setItem(key, JSON.stringify(p));
    else localStorage.removeItem(key);
  } catch { /* The wallet's positions remain authoritative. */ }
}

/** An empty read while the opening transaction is in flight cannot authorize a second Long. */
export function resumePlay(live: TradePosition[] | undefined, pending: PendingPlay | undefined, readAt?: number) {
  const order = live?.filter(p =>
    p.long && ETFS.includes(p.ticker) && p.put === toUsdc(PLAY_STAKE) && !p.until &&
    (p.state === TradeState.Waiting || p.state === TradeState.Open)
  ).sort((a, b) => Number(b.id - a.id))[0];
  const checking = !order && (!live || (!!pending && (!readAt || readAt < pending.until)));
  return { order, checking };
}
