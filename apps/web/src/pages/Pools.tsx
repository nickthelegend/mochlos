/** Earn, when every market has a pool of its own: all of them in one table, and under it the other ways to put money to work. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { usePool, usePools, type PoolRow } from "../desk/pool";
import { ONE, useLp } from "../lib/desk";
import { pct, usd } from "../lib/format";
import { GROUP_NAME, GROUPS, listing, type Group } from "../lib/listing";
import { useWallet } from "../lib/wallet";
import { Chevron } from "../ui/glyphs";
import { compact, fixed, MarketMark, Tabs, Wait } from "../ui/kit";
import { Big, Page, PANEL } from "../ui/Page";
import { More } from "./Earn";

const COLS = "grid-cols-[minmax(0,1.5fr)_1fr_1fr_1.6fr_1fr_20px] max-lg:grid-cols-[minmax(0,1fr)_84px_104px]";
const MOST = 10;
/** Theirs first, then the largest. */
const order = (a: PoolRow, b: PoolRow) => (b.mine ?? b.part) - (a.mine ?? a.part) || (b.worth ?? 0) - (a.worth ?? 0);

export default function Pools() {
  const w = useWallet();
  const p = usePools();
  const [group, setGroup] = useState<Group | "all">("all");
  const [all, setAll] = useState(false);
  const old = useLp(ONE, w.address).data;
  const rows = p.rows.filter((r) => group === "all" || listing(r.id).group === group).sort(order);
  return (
    <Page title="Earn">
      <section aria-label="All pools" className={`${PANEL} flex flex-wrap items-end justify-between gap-x-10 gap-y-5 p-7 max-lg:p-5`}>
        <div>
          <div className="text-[16px] text-t2">Liquidity pools</div>
          <Big>{p.worth !== undefined ? `$${fixed(p.worth, 0)}` : p.error ? "--" : <Wait w={320} />}</Big>
        </div>
        <dl className="num flex gap-10 max-lg:w-full max-lg:justify-between max-lg:gap-4">
          {(
            [
              ["Pools", p.desk && String(p.rows.length)],
              ["Fees earned", p.fees === undefined ? undefined : usd(p.fees)],
              ["Yours", !w.address ? usd(0) : p.mine === undefined ? undefined : usd(p.mine)],
            ] as [string, string | undefined][]
          ).map(([k, v]) => (
            <div key={k}>
              <dt className="text-[14px] leading-5 text-t3">{k}</dt>
              <dd className="text-[26px] font-medium leading-9 max-lg:text-[22px]">{v ?? (p.error ? "--" : <Wait w={72} />)}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-label="Pools" className={`${PANEL} mt-4 overflow-hidden`}>
        <div className="flex h-14 items-center border-b border-line px-4 max-lg:px-2">
          <Tabs label="Pools" tabs={[{ id: "all" as const, label: "All" }, ...GROUPS.map((g) => ({ id: g, label: GROUP_NAME[g] }))]} value={group} onChange={setGroup} className="no-scrollbar gap-1 overflow-x-auto" />
        </div>
        <div className={`num grid ${COLS} h-10 items-center gap-4 px-6 text-right text-[13px] text-t3 max-lg:px-4`}>
          <span className="text-left">Market</span>
          <span>Pool</span>
          <span className="max-lg:hidden">Fees earned</span>
          <span>
            <span className="text-buy">Long</span> / <span className="text-sell">short</span>
          </span>
          <span className="max-lg:hidden">Yours</span>
          <span className="max-lg:hidden" />
        </div>
        {p.desk ? null : p.error ? (
          <div className="grid min-h-[200px] place-items-center border-t border-line/60 px-6 text-center">
            <div className="flex flex-col items-center gap-4 text-[15px] text-sell">
              {p.error.message}
              <button type="button" className="btn-soft h-11 px-5 text-[15px]" onClick={() => void p.reload()}>
                Try again
              </button>
            </div>
          </div>
        ) : (
          Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-16 border-t border-line/60 px-6 pt-5">
              <Wait w={220} />
            </div>
          ))
        )}
        {(all ? rows : rows.slice(0, MOST)).map((r) => (
          <Link key={r.id} to={`/earn/${r.id}`} data-pool-row={r.id} className={`num grid ${COLS} h-16 items-center gap-4 border-t border-line/60 px-6 text-right text-[15px] transition-colors hover:bg-raised max-lg:px-4`}>
            <span className="flex min-w-0 items-center gap-3 text-left">
              <MarketMark id={r.id} size={32} />
              <span className="min-w-0">
                <span className="block font-medium">{r.id}</span>
                {r.mine && r.mine >= 0.01 ? <span className="block text-[13px] leading-[18px] text-accent lg:hidden">{usd(r.mine)}</span> : null}
              </span>
            </span>
            <span className="text-t1">{r.worth === undefined ? "--" : `$${fixed(r.worth, 0)}`}</span>
            <span className="text-t2 max-lg:hidden">{usd(r.fees)}</span>
            <Sides long={r.long} short={r.short} />
            <span className="max-lg:hidden">
              {!r.part ? (
                <span className="text-t4">--</span>
              ) : (
                <>
                  <span className="block leading-5 text-t1">{r.mine === undefined ? "--" : usd(r.mine)}</span>
                  <span className="block text-[13px] leading-[18px] text-t3">{pct(r.part, 1)}</span>
                </>
              )}
            </span>
            <Chevron size={16} className="-rotate-90 text-t3 max-lg:hidden" />
          </Link>
        ))}
        {rows.length > MOST ? (
          <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="flex h-14 w-full items-center justify-center gap-2 border-t border-line/60 text-[15px] font-medium text-t2 hover:bg-raised hover:text-t1">
            {all ? "Fewer" : `All ${rows.length} pools`}
            <Chevron size={16} className={all ? "rotate-180" : ""} />
          </button>
        ) : null}
      </section>
      {old && old.shares > 0n ? <Old /> : null}
      <More />
    </Page>
  );
}

/** What traders have open on both sides, and which one is more. */
export function Sides({ long, short, wide = false }: { long: number; short: number; wide?: boolean }) {
  const sum = long + short, share = sum ? long / sum : 0;
  const say = (v: number) => (wide ? `$${fixed(v, 0)}` : `$${compact(v, v < 1000 ? 0 : 1)}`);
  return (
    <span className="block" role="img" aria-label={sum ? `Longs $${fixed(long, 0)}, shorts $${fixed(short, 0)}` : "No open trades"}>
      <span className={`flex justify-between ${wide ? "text-[14px] leading-5" : "text-[13px] leading-[18px]"}`}>
        <span className={long ? "text-buy" : "text-t4"}>{wide ? `Longs ${say(long)}` : say(long)}</span>
        <span className={short ? "text-sell" : "text-t4"}>{wide ? `Shorts ${say(short)}` : say(short)}</span>
      </span>
      <span className={`mt-1.5 flex gap-0.5 overflow-hidden rounded-full bg-hover ${wide ? "h-2.5" : "h-1.5"}`}>
        {long ? <i className="h-full rounded-full bg-buy" style={{ width: `${share * 100}%` }} /> : null}
        {short ? <i className="h-full flex-1 rounded-full bg-sell" /> : null}
      </span>
    </span>
  );
}

/** The pool that stood behind all markets before each got its own: whoever still has money in it finds it here. */
function Old() {
  const p = usePool(ONE);
  return (
    <Link to="/earn/shared" className={`${PANEL} num mt-4 flex min-h-20 items-center gap-4 px-6 text-[17px] transition-colors hover:bg-raised max-lg:px-4`}>
      <span className="font-medium">First pool</span>
      <span className="text-t3 max-sm:hidden">all markets</span>
      <span className="ml-auto">{p.mine === undefined ? <Wait w={80} /> : usd(p.mine)}</span>
      <span className="text-[15px] text-accent">Withdraw</span>
      <Chevron size={16} className="-rotate-90 text-t3" />
    </Link>
  );
}
