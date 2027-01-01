/** One market's pool: what is in it, which way its traders lean, and deposit, withdraw and hedge beside it. */
import { useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { TradeState, type TradePosition } from "@mochlos/sdk";
import { IntervalBar, PriceChart, type Level } from "../desk/Chart";
import { Hedge } from "../desk/Hedge";
import { usePool } from "../desk/pool";
import { PoolForm } from "../desk/PoolForm";
import { PoolNumbers } from "../desk/PoolNumbers";
import { useStanding } from "../desk/position";
import { useTrading } from "../desk/useTrading";
import { useCandles, type Step } from "../lib/candles";
import { useHoldings } from "../lib/chain";
import { ONE, placeOf } from "../lib/desk";
import { priceStr, px } from "../lib/format";
import { listing } from "../lib/listing";
import { usePrice } from "../lib/ticks";
import { tradePath } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { Chevron } from "../ui/glyphs";
import { MarketMark } from "../ui/kit";
import { Lost } from "../ui/Lost";
import { Page, PANEL } from "../ui/Page";
import { Sides } from "./Pools";

/** Stands in where they have no trade. */
const NOBODY = { state: TradeState.Closed, ticker: "" } as TradePosition;
const Back = () => (
  <Link to="/earn" className="mb-3 inline-flex min-h-9 items-center gap-1.5 text-[15px] text-t3 hover:text-t1 max-lg:min-h-11">
    <Chevron size={16} className="rotate-90" /> All pools
  </Link>
);

export default function Pool() {
  const id = (useParams().ticker ?? "").toUpperCase();
  const t = useTrading();
  if (id === "SHARED") return <First />;
  // the list is the contract's: only its answer can say that a market doesn't exist
  if (t.markets && !t.markets.some((m) => m.id === id)) return <Lost title="No such pool." to="/earn" action="All pools" />;
  return <One key={id} id={id} t={t} />;
}

function One({ id, t }: { id: string; t: ReturnType<typeof useTrading> }) {
  const w = useWallet();
  const start = useLocation().hash.slice(1);
  const place = placeOf(id), p = usePool(place);
  const market = t.rules(id), quote = usePrice(market);
  const [step, setStep] = useState<Step>("1h");
  const candles = useCandles(market, step, quote);
  // their own newest trade on it, on the chart
  const own = t.mine?.findLast((x) => x.ticker === id && x.state === TradeState.Open), at = useStanding(own ?? NOBODY, market);
  const levels: Level[] = own ? [{ key: "entry", price: px(own.entry), long: own.long, label: "Entry" }, ...(at && at.liq > 0 ? [{ key: "liq" as const, price: at.liq, away: at.away, long: own.long, label: "Liquidation" }] : [])] : [];
  const gone = p.error?.message;
  return (
    <Page title={`${id} pool`}>
      <Back />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <PoolNumbers
          short
          p={p}
          name={
            <span className="mb-3 flex items-center gap-3">
              <MarketMark id={id} size={32} />
              <span className="text-[20px] font-medium text-t1">{id} pool</span>
              <Link to={tradePath(id)} className="num ml-auto hover:text-t1">
                {quote.price ? priceStr(quote.price) : "--"}
              </Link>
            </span>
          }
        >
          <Sides wide long={p.longs ?? 0} short={p.shorts ?? 0} />
        </PoolNumbers>
        <section aria-label="Your part" className={`${PANEL} p-5`}>
          <PoolForm place={place} desk={p.desk} holdings={useHoldings(w.address).data} onDone={p.reload} start={start === "hedge" || start === "withdraw" ? start : "deposit"} hedge={<Hedge id={id} t={t} />} />
          <p className="mt-4 border-t border-line pt-4 text-[14px] leading-5 text-t2">You can lose money.</p>
        </section>
      </div>
      {gone ? <p className="mt-3 text-[14px] text-sell">{gone}</p> : null}
      <section aria-label={`${id} price`} className={`${PANEL} mt-4 overflow-hidden`}>
        <div className="flex h-14 items-center justify-between border-b border-line px-6 max-lg:px-4 max-sm:justify-center">
          <h2 className="truncate text-[17px] font-medium max-sm:hidden">{listing(id).name}</h2>
          <IntervalBar value={step} onChange={setStep} />
        </div>
        <PriceChart candles={candles} price={quote.price} step={step} levels={levels} label={`${id} candles, now ${quote.price ? priceStr(quote.price) : "reading"}`} className="h-[360px] max-lg:h-[260px]" />
      </section>
    </Page>
  );
}

/** The pool that stood behind all markets before each got its own. It takes no more deposits here; what is in it comes out as before. */
function First() {
  const w = useWallet();
  const p = usePool(ONE);
  const gone = p.error?.message;
  return (
    <Page title="First pool">
      <Back />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <PoolNumbers short p={p} name="First pool, all markets" />
        <section aria-label="Your part" className={`${PANEL} p-5`}>
          <PoolForm place={ONE} over desk={p.desk} holdings={useHoldings(w.address).data} onDone={p.reload} />
        </section>
      </div>
      {gone ? <p className="mt-3 text-[14px] text-sell">{gone}</p> : null}
    </Page>
  );
}
