/** Is everything running? Each line is read now: the signed prices, the markets, the last trade, the pool. */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { contractUrl } from "@mochlos/sdk";
import { useLiquidity } from "../desk/pool";
import { useBoard } from "../lib/board";
import { NET } from "../lib/chain";
import { useFills } from "../lib/fills";
import { ago } from "../lib/format";
import { useNow } from "../lib/motion";
import { FRESH, now, POOLS, TRADE_ID, useTick } from "../lib/ticks";
import { fixed, Wait } from "../ui/kit";
import { PANEL, WRAP } from "../ui/Page";
import { TxLink } from "../ui/primitives";

const Row = ({ k, ok, children }: { k: string; ok?: boolean; children: ReactNode }) => (
  <div className="flex min-h-16 items-center gap-3 border-t border-line/60 px-6 first:border-t-0 max-lg:px-4">
    <span className={`h-2 w-2 shrink-0 rounded-full ${ok === undefined ? "bg-hover" : ok ? "bg-buy" : "bg-sell"}`} />
    <dt className="text-[16px] text-t2">{k}</dt>
    <dd className="num ml-auto flex items-center gap-3 text-right text-[16px] text-t1">{children}</dd>
  </div>
);

export default function Status() {
  useNow(1000);
  const tick = useTick();
  const rows = useBoard();
  const fills = useFills();
  const p = useLiquidity();
  const age = tick && Math.max(0, Math.round(now() - tick.at));
  const live = age === undefined ? undefined : age <= FRESH;
  const priced = rows.filter((r) => r.price).length;
  const last = fills.data?.[0];
  return (
    <div className={`ui ${WRAP} pt-10 max-lg:pt-6`}>
      <h1 tabIndex={-1} className="mb-6 text-[40px] font-medium leading-[48px] tracking-[-0.02em] outline-none max-lg:text-[30px] max-lg:leading-9">
        Status
      </h1>
      <dl className={`${PANEL} overflow-hidden`}>
        <Row k="Prices" ok={live}>
          {age === undefined ? <Wait w={90} /> : live ? `Live, ${age} s ago` : `Stopped ${ago(tick!.at * 1000)}`}
        </Row>
        <Row k="Markets with a price" ok={rows.length && tick ? priced === rows.length : undefined}>
          {rows.length && tick ? `${priced} of ${rows.length}` : <Wait w={90} />}
        </Row>
        <Row k="Last trade" ok={fills.error ? false : last ? true : undefined}>
          {last ? (
            <>
              {last.ticker} · {ago(last.at * 1000)} <TxLink hash={last.tx}>receipt</TxLink>
            </>
          ) : fills.error ? (
            "Can't be read now"
          ) : fills.data ? (
            "None yet"
          ) : (
            <Wait w={120} />
          )}
        </Row>
        <Row k={POOLS ? "Liquidity pools" : "Liquidity pool"} ok={p.error ? false : p.worth === undefined ? undefined : true}>
          {p.worth !== undefined ? `$${fixed(p.worth, 0)}` : p.error ? "Can't be read now" : <Wait w={90} />}
        </Row>
        <Row k="Contract" ok={p.error ? false : p.desk ? true : undefined}>
          <a href={contractUrl(NET, TRADE_ID!)} target="_blank" rel="noreferrer" className="text-accent hover:underline">
            {TRADE_ID!.slice(0, 4)}…{TRADE_ID!.slice(-4)}
          </a>
        </Row>
      </dl>
      <Link to="/docs#prices" className="mt-5 inline-block text-[15px] text-t3 hover:text-t1 max-lg:min-h-11 max-lg:leading-[44px]">
        Where prices come from
      </Link>
    </div>
  );
}
