/** One row per market, the same numbers in the list, the top bar, the tape and on the first page. */
import { useMemo } from "react";
import { priceIn } from "@mochlos/sdk";
import { useDesk, useMarkets } from "./desk";
import { n7 } from "./format";
import { listing, type Listing } from "./listing";
import { useTick } from "./ticks";
import type { Market } from "./trade";
import { useDays } from "./venues";

export interface Row {
  id: string;
  market: Market;
  about: Listing;
  /** Ours, signed. Undefined: no good price now. */
  price?: number;
  /** Against the exchanges' price 24 hours ago (0.01 = 1%). */
  change?: number;
  high?: number;
  low?: number;
  /** Dollars traded in 24 hours on the exchanges the price is from. */
  volume?: number;
  /** Dollars of open positions in our contract. */
  open?: number;
}

/** The market a first visit opens on, then the most leverage, then the most traded. */
const FIRST = "SPY";
export const byLeverage = (a: Row, b: Row) => Number(b.id === FIRST) - Number(a.id === FIRST) || b.market.max - a.market.max || (b.volume ?? 0) - (a.volume ?? 0);

export function useBoard(): Row[] {
  const markets = useMarkets();
  const desk = useDesk().data;
  const tick = useTick();
  const ids = useMemo(() => (markets ?? []).map((m) => m.id), [markets]);
  const days = useDays(ids);
  return useMemo(
    () =>
      (markets ?? []).map((market) => {
        const { id } = market;
        const said = tick && tick.shares?.[id]?.pausedSince === undefined ? priceIn(tick, id, market.toleranceBps) : undefined;
        const price = said && Number(said.price) / 1e14;
        const d = days[id], book = desk?.markets[id]?.book;
        // after a split our price goes on as before, the exchanges' starts anew
        const scale = tick?.shares?.[id]?.factor || 1;
        return {
          id,
          market,
          about: listing(id),
          price,
          change: d && (price ?? d.last * scale) / (d.before * scale) - 1,
          high: d?.high && Math.max(d.high * scale, price ?? 0),
          low: d?.low && Math.min(d.low * scale, price ?? Infinity),
          volume: d?.volume,
          open: book && n7(book.long.size + book.short.size),
        };
      }),
    [markets, desk, tick, days],
  );
}
