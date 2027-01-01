/** The market's name, its price, and the rest of its day. */
import type { ReactNode } from "react";
import { TRADE } from "@mochlos/sdk";
import type { Row } from "../lib/board";
import { priceStr, signedPct, utc } from "../lib/format";
import { compact, tone, Wait } from "../ui/kit";
import type { Quote } from "../lib/ticks";
import { MarketDropdown } from "./MarketDropdown";

export type Stat = { k: string; v: ReactNode; title?: string };

/** Per hour of the position's size, as the contract counts it. */
export const HOURLY = `${(Number(TRADE.hourPpm) / 10_000).toFixed(3)}%`;
const px = (v?: number) => (v && Number.isFinite(v) ? priceStr(v).replace("$", "") : "--");

export function statsOf(row: Row): Stat[] {
  return [
    { k: "Open interest", v: row.open === undefined ? "--" : `$${compact(row.open)}`, title: "All open positions in this market, here" },
    { k: "Hourly fee", v: HOURLY, title: "Of the position's size" },
    { k: "Market volume", v: row.volume === undefined ? "--" : `$${compact(row.volume)}`, title: "24 hours on Kraken, Hyperliquid and Gate" },
    { k: "High", v: px(row.high), title: "Last 24 hours" },
    { k: "Low", v: px(row.low), title: "Last 24 hours" },
  ];
}

export function PriceNow({ row, quote, big = false }: { row: Row; quote: Quote; big?: boolean }) {
  const t = tone(row.change);
  if (quote.pausedSince !== undefined)
    return (
      <div role="status" data-paused className="text-[14px] leading-5 text-warn" title={`Since ${utc(quote.pausedSince * 1000)}`}>
        Paused: share count changed
      </div>
    );
  const text = quote.price ? px(quote.price) : quote.error ? "No price" : undefined;
  return big ? (
    <div className="num flex items-baseline gap-2.5" data-price={quote.price} data-scaled={quote.sharePrice}>
      <span className={`text-[24px] font-medium ${t}`}>{text ?? <Wait w={96} />}</span>
      <span className={`text-[14px] ${t}`}>{row.change === undefined ? "" : signedPct(row.change)}</span>
      {quote.sharePrice ? <span className="text-[13px] text-t3">{priceStr(quote.sharePrice)} a share</span> : null}
    </div>
  ) : (
    <div className="num text-right" data-price={quote.price} data-scaled={quote.sharePrice}>
      <div className={`text-[20px] font-medium leading-6 ${t}`}>{text ?? <Wait w={80} />}</div>
      <div className={`text-[13px] leading-[18px] ${t}`}>{quote.sharePrice ? <span className="text-t3">{priceStr(quote.sharePrice)} a share</span> : row.change === undefined ? "" : signedPct(row.change)}</div>
    </div>
  );
}

export function SymbolBar({ row, quote, note }: { row: Row; quote: Quote; note?: ReactNode }) {
  return (
    <section aria-label="Market" className="flex h-full items-center gap-8 rounded-panel bg-panel px-5">
      <MarketDropdown id={row.id} />
      <PriceNow row={row} quote={quote} big />
      <dl className="flex items-center gap-8">
        {statsOf(row).map((s, i) => (
          <div key={s.k} title={s.title} className={`whitespace-nowrap ${i > 2 ? "max-[1400px]:hidden" : i > 1 ? "max-xl:hidden" : ""}`}>
            <dt className="text-[13px] leading-[18px] text-t3">{s.k}</dt>
            <dd className="num text-[14px] leading-5 text-t1">{s.v}</dd>
          </div>
        ))}
      </dl>
      {note ? <div className="ml-auto shrink-0">{note}</div> : null}
    </section>
  );
}
