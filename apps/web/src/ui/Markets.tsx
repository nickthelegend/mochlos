/** The market table of the first page, and of a portfolio that is still empty. */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LevChip } from "../desk/MarketDropdown";
import { byLeverage, type Row } from "../lib/board";
import { priceStr, signedPct } from "../lib/format";
import { GROUP_NAME, GROUPS, type Group } from "../lib/listing";
import { tradePath } from "../lib/trade";
import { Chevron } from "./glyphs";
import { compact, MarketMark, Tabs, tone, Wait } from "./kit";
import { PANEL } from "./Page";

const bare = (v: number) => priceStr(v).replace("$", "");
const COLS = "grid-cols-[minmax(0,1.5fr)_1fr_1fr_1fr_1fr_120px] max-lg:grid-cols-[minmax(0,1fr)_92px_76px]";

/** The live list, most leverage first. A click opens the market; pointing at a row tells whoever wants to know. */
export function Markets({ rows, on, show, most = 10 }: { rows: Row[]; on?: string; show?: (id: string) => void; most?: number }) {
  const nav = useNavigate();
  const [group, setGroup] = useState<Group | "all">("all");
  const [all, setAll] = useState(false);
  const groups = GROUPS.filter((g) => rows.some((r) => r.about.group === g));
  const list = rows.filter((r) => group === "all" || r.about.group === group).sort(byLeverage);
  return (
    <section id="markets" aria-label="Markets" className={`${PANEL} scroll-mt-20 overflow-hidden`}>
      <div className="flex h-14 items-center border-b border-line px-4 max-lg:px-2">
        <Tabs label="Markets" tabs={[{ id: "all" as const, label: "All" }, ...groups.map((g) => ({ id: g, label: GROUP_NAME[g] }))]} value={group} onChange={setGroup} className="no-scrollbar gap-1 overflow-x-auto" />
      </div>
      <div className={`num grid ${COLS} h-10 items-center gap-3 px-6 text-right text-[13px] text-t3 max-lg:px-4`}>
        <span className="text-left">Market</span>
        <span>Price</span>
        <span>24h</span>
        <span className="max-lg:hidden" title="24 hours on Kraken, Hyperliquid and Gate">Market volume</span>
        <span className="max-lg:hidden">Open interest</span>
        <span className="max-lg:hidden" />
      </div>
      {rows.length ? null : Array.from({ length: 6 }, (_, i) => <div key={i} className="h-16 border-t border-line/60 px-6 pt-5">{<Wait w={220} />}</div>)}
      {(all ? list : list.slice(0, most)).map((r) => (
        <Link
          key={r.id}
          to={tradePath(r.id)}
          data-market={r.id}
          onMouseEnter={() => show?.(r.id)}
          onFocus={() => show?.(r.id)}
          className={`num grid ${COLS} h-16 items-center gap-3 border-t border-line/60 px-6 text-right text-[15px] transition-colors max-lg:px-4 ${on === r.id ? "bg-raised lg:bg-raised" : ""} max-lg:bg-transparent hover:bg-raised`}
        >
          <span className="flex min-w-0 items-center gap-3 text-left">
            <MarketMark id={r.id} size={32} />
            <span className="min-w-0">
              <span className="flex items-center gap-2 font-medium">
                {r.id} <LevChip max={r.market.max} />
              </span>
              <span className="block truncate text-[14px] leading-5 text-t3">{r.about.name}</span>
            </span>
          </span>
          <span className="text-t1">{r.price ? bare(r.price) : "--"}</span>
          <span className={tone(r.change)}>{r.change === undefined ? "--" : signedPct(r.change)}</span>
          <span className="text-t2 max-lg:hidden">{r.volume === undefined ? "--" : `$${compact(r.volume, 1)}`}</span>
          <span className="text-t2 max-lg:hidden">{r.open === undefined ? "--" : `$${compact(r.open, r.open < 1000 ? 0 : 1)}`}</span>
          <span className="flex justify-end gap-1.5 max-lg:hidden">
            {[true, false].map((long) => (
              <button
                key={String(long)}
                type="button"
                className={`h-9 rounded-[10px] px-3 text-[14px] font-medium ${long ? "bg-buy/15 text-buy hover:bg-buy hover:text-ink" : "bg-sell/15 text-sell hover:bg-sell hover:text-ink"}`}
                onClick={(e) => {
                  e.preventDefault();
                  nav(tradePath(r.id), { state: { long } });
                }}
              >
                {long ? "Long" : "Short"}
              </button>
            ))}
          </span>
        </Link>
      ))}
      {list.length > most ? (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="flex h-14 w-full items-center justify-center gap-2 border-t border-line/60 text-[15px] font-medium text-t2 hover:bg-raised hover:text-t1">
          {all ? "Fewer" : `All ${list.length} markets`}
          <Chevron size={16} className={all ? "rotate-180" : ""} />
        </button>
      ) : null}
    </section>
  );
}
