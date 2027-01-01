/** The pool that traders trade against, big. Under it the other three ways to put money to work. */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { PoolForm } from "../desk/PoolForm";
import { day, PoolNumbers } from "../desk/PoolNumbers";
import { usePool } from "../desk/pool";
import { useFunds, useHoldings, useNotesBook } from "../lib/chain";
import { n7, times, usd } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { Area } from "../ui/Area";
import { Chevron } from "../ui/glyphs";
import { fixed, MarketMark, Wait } from "../ui/kit";
import { Head, Page, PANEL } from "../ui/Page";

export default function Earn() {
  const w = useWallet();
  const holdings = useHoldings(w.address).data;
  const p = usePool();
  const { earned } = p;
  const gone = p.error?.message;
  return (
    <Page title="Earn">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <PoolNumbers p={p} name="Liquidity pool" />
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
export function More() {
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
