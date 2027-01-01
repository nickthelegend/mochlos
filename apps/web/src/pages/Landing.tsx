/** What this is in one line, the markets, live, and the pool. Every row opens its market. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { FEES, useLiquidity } from "../desk/pool";
import { useBoard } from "../lib/board";
import { usd } from "../lib/format";
import { POOLS } from "../lib/ticks";
import { blankMarket, tradePath } from "../lib/trade";
import { Area } from "../ui/Area";
import { fixed, Wait } from "../ui/kit";
import { Markets } from "../ui/Markets";
import { PANEL, WRAP } from "../ui/Page";
import { Tape } from "../ui/Tape";

const FIRST = "SPY";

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

function Pool() {
  const p = useLiquidity();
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
      <div className={`${PANEL} overflow-hidden ${p.line ? "grid lg:grid-cols-[360px_minmax(0,1fr)]" : ""}`}>
        <dl className={`num gap-6 p-7 max-lg:grid max-lg:grid-cols-2 max-lg:p-5 ${p.line ? "flex flex-col justify-between" : "grid grid-cols-3"}`}>
          {(
            [
              [POOLS ? "In the pools" : "In the pool", p.worth === undefined ? undefined : `$${fixed(p.worth, 0)}`],
              ...(p.line ? [["Fees earned", p.earned && usd(p.earned.fees)], ["Trades", p.earned && fixed(p.earned.count, 0)]] : [["Every open and close pays", FEES.trade], ["Every hour open pays", FEES.hour]]),
            ] as [string, string | undefined][]
          ).map(([k, v]) => (
            <div key={k} className="max-lg:first:col-span-2">
              <dt className="text-[15px] text-t3">{k}</dt>
              <dd className="text-[40px] font-medium leading-[48px] tracking-[-0.02em] max-lg:text-[30px] max-lg:leading-9">{v ?? <Wait w={140} />}</dd>
            </div>
          ))}
        </dl>
        {p.line ? <Area points={p.line} label={`Fees earned: ${usd(p.earned!.fees)}`} format={(v) => `$${v.toFixed(v < 100 ? 2 : 0)}`} className="h-[340px] pr-2 pt-4 max-lg:h-[220px]" /> : null}
      </div>
    </section>
  );
}
