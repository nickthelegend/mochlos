/** The pool that traders trade against, big. Under it the other three ways to put money to work. */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { PoolForm } from "../desk/PoolForm";
import { usePool } from "../desk/pool";
import { useFunds, useHoldings, useNotesBook } from "../lib/chain";
import { n7, signedPct, signedUsd, times, usd } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { Area } from "../ui/Area";
import { Chevron } from "../ui/glyphs";
import { compact, fixed, MarketMark, tone, Wait } from "../ui/kit";
import { Big, Head, Page, PANEL, Stat } from "../ui/Page";

const day = (at: number) => new Date(at * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export default function Earn() {
  const w = useWallet();
  const holdings = useHoldings(w.address).data;
  const p = usePool();
  const { earned } = p;
  const share = p.worth && p.locked !== undefined ? Math.min(1, p.locked / p.worth) : undefined;
  const gone = p.error?.message;
  const won = typeof p.put === "number" && p.mine !== undefined ? Math.round((p.mine - p.put) * 100) / 100 : undefined;
  return (
    <Page title="Earn">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-label="Liquidity pool" className={`${PANEL} flex min-w-0 flex-col justify-between gap-6 p-7 max-lg:gap-5 max-lg:p-5`}>
            <div>
              <div className="text-[16px] text-t2">Liquidity pool</div>
              <Big>{p.worth !== undefined ? `$${fixed(p.worth, 0)}` : gone ? "--" : <Wait w={320} />}</Big>
            </div>
            <div>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-hover" role="meter" aria-label="Locked behind trades" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share === undefined ? undefined : Math.round(share * 100)}>
                {share ? <i className="rounded-full bg-accent" style={{ width: `max(10px, ${share * 100}%)` }} /> : null}
              </div>
              <div className="num mt-2 flex justify-between text-[14px] text-t3">
                <span>
                  <span className="text-t1">{p.locked === undefined ? "--" : `$${fixed(p.locked, 0)}`}</span> locked behind trades
                </span>
                <span>
                  <span className="text-t1">{p.worth === undefined || p.locked === undefined ? "--" : `$${fixed(p.worth - p.locked, 0)}`}</span> free
                </span>
              </div>
            </div>
            <dl className="grid grid-cols-3 gap-6 max-lg:gap-3">
              <Stat k="Share price" v={p.price === undefined ? "--" : usd(p.price, 4)} sub={p.price === undefined ? undefined : `${signedPct(p.price - 1)} so far`} />
              <Stat k="Fees earned" v={earned ? usd(earned.fees) : "--"} sub={earned?.count ? `since ${day(earned.since)}` : undefined} />
              <Stat k="Trades" v={earned ? fixed(earned.count, 0) : "--"} sub={earned?.count ? `$${compact(earned.size, 1)} in size` : undefined} />
            </dl>
            <dl className="grid grid-cols-3 gap-6 border-t border-line pt-6 max-lg:gap-3 max-lg:pt-5" data-mine>
              <Stat k="Your deposit" v={p.shares === 0 ? usd(0) : typeof p.put === "number" ? usd(p.put) : "--"} />
              <Stat k="Worth now" v={p.mine === undefined ? "--" : usd(p.mine)} />
              <Stat k="You earned" v={won === undefined ? "--" : <span className={won ? tone(won) : ""}>{signedUsd(won)}</span>} />
            </dl>
          </section>
        <section aria-label="Your deposit" className={`${PANEL} p-5`}>
          <PoolForm desk={p.desk} holdings={holdings} onDone={p.reload} />
          <p className="mt-4 border-t border-line pt-4 text-[14px] leading-5 text-t2">Traders' wins are paid from here. You can lose money.</p>
        </section>
      </div>
      {p.line && earned ? (
        <section aria-label="Fees earned" className={`${PANEL} mt-4 overflow-hidden`}>
          <Head more={<span className="num text-[15px] text-t1">{usd(earned.fees)}</span>}>Fees earned</Head>
          <Area points={p.line} label={`Fees earned since ${day(earned.since)}: ${usd(earned.fees)}`} format={(v) => `$${v.toFixed(v < 100 ? 2 : 0)}`} className="h-[240px] px-2 pb-2 max-lg:h-[180px]" />
        </section>
      ) : null}
      {gone ? <p className="mt-3 text-[14px] text-sell">{gone}</p> : null}
      <More />
    </Page>
  );
}

/** Tokens, notes and the vault behind the notes: each with its own numbers. */
function More() {
  const funds = useFunds().data;
  const book = useNotesBook().data;
  const nav = funds?.reduce((a, f) => a + (f.snap ? n7(f.snap.nav) : 0), 0);
  const v = book?.vault;
  return (
    <section aria-label="More ways to earn" className="mt-4 grid gap-4 lg:grid-cols-3">
      <Way to="/funds" name="3x tokens" marks={["SPY", "QQQ", "NVDA"]} big={nav === undefined ? undefined : `$${fixed(nav, 0)}`} under="inside">
        Hold 3x in one token
      </Way>
      <Way to="/notes" name="Notes" marks={["SPY", "TSLA", "GLD"]} big={book ? times(book.config.max_leverage) : undefined} under="the move, up to a cap">
        Most you can lose, paid up front
      </Way>
      <Way to="/vault/notes" name="Notes vault" marks={["USDC"]} big={v ? `$${fixed(n7(v.assets), 0)}` : undefined} under={v ? `${usd(n7(v.premiums))} taken in` : ""}>
        Sell the notes, keep the premium
      </Way>
    </section>
  );
}
function Way({ to, name, marks, big, under, children }: { to: string; name: string; marks: string[]; big?: string; under: string; children: ReactNode }) {
  return (
    <Link to={to} className={`${PANEL} group flex flex-col gap-6 p-6 transition-colors hover:bg-raised max-lg:p-5`}>
      <span className="flex items-center justify-between">
        <span className="text-[19px] font-medium">{name}</span>
        <span className="flex items-center gap-1.5">
          {marks.map((m) => (
            <MarketMark key={m} id={m} size={28} />
          ))}
        </span>
      </span>
      <span className="num flex items-baseline gap-2">
        <span className="text-[32px] font-medium leading-9">{big ?? <Wait w={96} />}</span>
        <span className="text-[14px] text-t3">{under}</span>
      </span>
      <span className="flex items-center justify-between text-[15px] text-t2">
        {children}
        <Chevron size={18} className="-rotate-90 text-t3 transition-transform group-hover:translate-x-1" />
      </span>
    </Link>
  );
}
