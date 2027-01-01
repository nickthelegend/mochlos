/** What this is in one line, the markets, live, and the pool. Every row opens its market. */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { usePool } from "../desk/pool";
import { LevChip } from "../desk/MarketDropdown";
import { useBoard, type Row } from "../lib/board";
import { priceStr, signedPct, usd } from "../lib/format";
import { GROUP_NAME, GROUPS, type Group } from "../lib/listing";
import { blankMarket, tradePath } from "../lib/trade";
import { Area } from "../ui/Area";
import { compact, fixed, MarketMark, Tabs, tone, Wait } from "../ui/kit";
import { PANEL, WRAP } from "../ui/Page";
import { Tape } from "../ui/Tape";

const FIRST = "SPY";
const bare = (v: number) => priceStr(v).replace("$", "");
const COLS = "grid-cols-[minmax(0,1.5fr)_1fr_1fr_1fr_1fr_120px] max-lg:grid-cols-[minmax(0,1fr)_92px_76px]";

export function Landing() {
  const rows = useBoard();
  const [id, setId] = useState(FIRST);
  const row = rows.find((r) => r.id === id) ?? rows[0];
  return (
    <div className="ui">
      <section className="flex min-h-[calc(100svh-56px)] flex-col">
        <div className={`${WRAP} flex items-end justify-between gap-10 pt-12 max-lg:flex-col max-lg:items-start max-lg:gap-6 max-lg:pt-6`}>
          <h1 tabIndex={-1} className="text-[76px] font-medium leading-[0.98] tracking-[-0.035em] max-xl:text-[60px] max-lg:text-[min(56px,9.7vw)]">
            Trade ETFs and stocks
            <br />
            <span className="text-accent">with leverage, <br className="lg:hidden" />
              on Stellar.
            </span>
          </h1>
          <Link to={tradePath(id)} className="btn-cta mb-2 inline-flex h-14 shrink-0 items-center justify-center whitespace-nowrap px-9 text-[17px] max-lg:w-full">
            Start trading
          </Link>
        </div>
        <Tape market={row?.market ?? blankMarket(FIRST)} className="mt-6 min-h-[200px] flex-1 max-lg:mt-4" />
        <div className={`${WRAP} pb-2`}>
          <Markets rows={rows} on={row?.id} show={setId} />
        </div>
      </section>
      <div className={WRAP}>
        <Pool />
      </div>
    </div>
  );
}

/** The live list. Pointing at a row draws it above; a click opens it. */
function Markets({ rows, on, show }: { rows: Row[]; on?: string; show: (id: string) => void }) {
  const nav = useNavigate();
  const [group, setGroup] = useState<Group | "all">("all");
  const groups = GROUPS.filter((g) => rows.some((r) => r.about.group === g));
  const list = rows.filter((r) => group === "all" || r.about.group === group).sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0));
  return (
    <section aria-label="Markets" className={`${PANEL} overflow-hidden`}>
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
      {list.map((r) => (
        <Link
          key={r.id}
          to={tradePath(r.id)}
          data-market={r.id}
          onMouseEnter={() => show(r.id)}
          onFocus={() => show(r.id)}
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
    </section>
  );
}

function Pool() {
  const p = usePool();
  return (
    <section aria-labelledby="earn" className="pt-28 max-lg:pt-16">
      <div className="mb-10 flex items-end justify-between gap-6 max-lg:mb-6">
        <h2 id="earn" className="text-[56px] font-medium leading-[1.02] tracking-[-0.03em] max-lg:text-[36px]">
          Or earn <span className="text-t3">what traders pay.</span>
        </h2>
        <Link to="/earn" className="btn-soft inline-flex h-14 shrink-0 items-center px-8 text-[17px] max-lg:h-12 max-lg:px-6">
          Earn
        </Link>
      </div>
      <div className={`${PANEL} grid overflow-hidden lg:grid-cols-[360px_minmax(0,1fr)]`}>
        <dl className="num flex flex-col justify-between gap-6 p-7 max-lg:grid max-lg:grid-cols-2 max-lg:p-5">
          {[
            ["In the pool", p.worth === undefined ? undefined : `$${fixed(p.worth, 0)}`],
            ["Fees earned", p.earned && usd(p.earned.fees)],
            ["Trades", p.earned && fixed(p.earned.count, 0)],
          ].map(([k, v]) => (
            <div key={k} className="max-lg:first:col-span-2">
              <dt className="text-[15px] text-t3">{k}</dt>
              <dd className="text-[40px] font-medium leading-[48px] tracking-[-0.02em] max-lg:text-[30px] max-lg:leading-9">{v ?? <Wait w={140} />}</dd>
            </div>
          ))}
        </dl>
        {p.earned ? <Area points={p.earned.line} label={`Fees earned: ${usd(p.earned.fees)}`} format={(v) => `$${v.toFixed(0)}`} className="h-[340px] pr-2 pt-4 max-lg:h-[220px]" /> : <div className="h-[340px] max-lg:h-[220px]" />}
      </div>
    </section>
  );
}
