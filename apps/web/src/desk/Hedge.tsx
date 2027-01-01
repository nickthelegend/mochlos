/** What a market's pool does to somebody in it right now, and the one trade that cancels it. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { hedgeOf, TradeState, xlm, type TradeOrder } from "@mochlos/sdk";
import { useCost } from "../lib/cost";
import { connect, placeOf, standing, useLp } from "../lib/desk";
import { n7, num, priceStr, signedUsd, usd } from "../lib/format";
import { invalidate } from "../lib/store";
import { openAt, usePrice } from "../lib/ticks";
import { MIN_LEV, plan, SLIP, toPrice, tradePath } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { Chevron } from "../ui/glyphs";
import { Bad, Fact, Receipt, tone, Wait } from "../ui/kit";
import { Doing, Side } from "./position";
import type { Trading } from "./useTrading";

const BUSY = "hedge";
/** Long or short, in dollars of the market. */
const way = (v: number) => (Math.abs(v) < 0.005 ? "" : v > 0 ? "Long" : "Short");

export function Hedge({ id, t }: { id: string; t: Trading }) {
  const w = useWallet();
  const { acts, desk, mine, purse } = t;
  const market = t.rules(id), quote = usePrice(market), { said } = quote;
  const lp = useLp(placeOf(id), w.address);
  const [sent, setSent] = useState<string>();
  const m = desk?.markets[id], shares = lp.data?.shares;
  const h = m && mine && shares !== undefined && said ? hedgeOf({ shares, pool: m.pool, market: m.market, book: m.book, own: mine, price: said }) : undefined;
  const own = mine?.filter((p) => p.ticker === id && p.state !== TradeState.Resting) ?? [];

  // when a trade of theirs opens or closes, what the pool holds has changed with it
  const mark = own.map((p) => `${p.id} ${p.state} ${p.size}`).join(), marked = useRef(mark);
  useEffect(() => {
    if (marked.current === mark) return;
    marked.current = mark;
    invalidate("trade-desk");
  }, [mark]);

  const order: TradeOrder | undefined =
    h?.do === "open" && quote.price ? { ticker: id, long: h.long, stake: h.stake, leverage: h.leverage, limit: toPrice(quote.price * (h.long ? 1 + SLIP : 1 - SLIP)), rest: false, take: 0n, stop: 0n } : undefined;
  const lacks = order && purse !== undefined && n7(order.stake) > purse;
  const shut = desk?.stopped || (market.read && market.max < MIN_LEV);
  const ready = !!w.signer && !w.wrongNetwork && !!order && purse !== undefined && !lacks && !shut;
  const cost = useCost(ready ? `hedge:${w.address}:${id}` : null, async () => (await connect(w.signer)).openCost(w.address!, order!));
  const err = acts.error?.key === BUSY ? acts.error.text : undefined;

  const all = h ? n7(h.now.all) : shares === 0n || !w.address ? 0 : undefined;
  const from = h ? n7(h.now.pool) : undefined, theirs = h ? n7(h.now.own) : undefined;
  const hedged = h?.do === "none" && h.why === "nothing" && Math.abs(from!) >= 2;

  const press = async (job: Parameters<typeof acts.run>[1]) => {
    setSent(undefined);
    const r = await acts.run(BUSY, job);
    if (r) setSent(r.txHash);
  };
  const act = ((): { text: ReactNode; go?: () => void } => {
    if (!w.address) return w.connecting ? { text: "Getting your test money…" } : { text: "Start with test money", go: () => void w.startBurner() };
    if (w.wrongNetwork) return { text: `Switch ${w.name} to Testnet` };
    if (acts.busy === BUSY) return { text: w.isBurner ? "Sending…" : "Sign it in your wallet" };
    if (shares === 0n && !own.length) return { text: "Nothing to hedge" };
    if (m && !said) return { text: quote.pausedSince === undefined ? "No price right now" : "Paused" };
    if (!h) return { text: "Reading the pool…" };
    if (h.do === "close") return { text: `Close ${num(h.shareBps / 100, h.shareBps % 100 ? 1 : 0)}% of your ${h.now.own > 0n ? "long" : "short"}`, go: () => void press((c) => c.close(h.id, h.shareBps)) };
    if (h.do === "none") return { text: { nothing: hedged ? "Hedged" : "Nothing to hedge", waiting: "Fills at the next price…", alone: "Almost all of this pool is yours", full: "No room in this pool right now" }[h.why] };
    if (shut) return { text: "No new positions for now" };
    if (purse !== undefined && purse < 1) return { text: "Get test USDC", go: () => void w.getUsdc() };
    if (lacks) return { text: `Needs ${num(n7(h.stake), 2)} USDC` };
    if (cost.busy || !cost.cost) return { text: cost.error ? "Hedge" : "Checking the network fee…" };
    return { text: `Hedge: ${h.long ? "Long" : "Short"} ${id} ${h.leverage / 100}x`, go: () => void press((c, me) => c.open(me, order!)) };
  })();

  return (
    <div className="flex flex-col gap-3" data-hedge={h?.do === "none" ? h.why : h?.do}>
      <div className="rounded-[14px] bg-raised px-4 py-3.5">
        <div className="text-[13px] leading-[18px] text-t3">{all === undefined ? "Your exposure" : way(all) ? `You are ${way(all).toLowerCase()} ${id}` : "Your exposure"}</div>
        <div className={`num text-[40px] font-medium leading-[48px] tracking-[-0.02em] ${hedged ? "text-buy" : "text-t1"}`}>{all === undefined ? <Wait w={140} /> : usd(way(all) ? Math.abs(all) : 0)}</div>
        <dl className="num mt-2 flex flex-col gap-1 text-[14px] leading-5">
          <Fact k="From the pool" v={from === undefined ? (shares === 0n || !w.address ? usd(0) : "--") : `${way(from)} ${usd(Math.abs(from))}`} />
          <Fact k="Your trades" v={theirs === undefined ? (own.length ? "--" : usd(0)) : `${way(theirs)} ${usd(Math.abs(theirs))}`} />
        </dl>
      </div>
      <button type="button" data-hedge-act className="btn-cta h-[52px] w-full text-[16px]" disabled={!act.go} onClick={act.go}>
        {act.text}
      </button>
      {err ? <Bad>{err}</Bad> : cost.error && ready ? <Bad>{cost.error}</Bad> : null}
      {h?.do === "open" && said ? (
        <dl className="num flex flex-col gap-1.5 text-[14px] leading-5">
          <Fact k="Size" v={usd(n7(h.size))} />
          <Fact k="You put in" v={`${num(n7(h.stake), 2)} USDC`} />
          <Fact k="Liquidation" v={priceStr(plan(market, n7(h.stake), h.leverage / 100, h.long, openAt(quote, h.long)).liq)} />
          {way(n7(h.left)) ? <Fact k="Left open" v={usd(Math.abs(n7(h.left)))} /> : null}
          {cost.cost ? <Fact k="Network fee" v={`${xlm(cost.cost.fee)} XLM`} /> : null}
        </dl>
      ) : null}
      {own.map((p) => {
        const s = said && p.state === TradeState.Open ? standing(p, said) : undefined;
        return (
          <Link key={String(p.id)} to={tradePath(id)} state={{ position: String(p.id) }} className="num flex min-h-12 items-center gap-3 rounded-[14px] bg-raised px-4 text-[15px] hover:bg-hover">
            <Side p={p} />
            {p.state === TradeState.Open && !p.closing_bps ? (
              <>
                <span className="text-t2">{usd(n7(p.size))}</span>
                <span className={`ml-auto ${tone(s?.result)}`}>{s ? signedUsd(s.result) : "--"}</span>
              </>
            ) : (
              <span className="ml-auto text-[14px]" onClick={(e) => e.preventDefault()}>
                <Doing p={p} acts={acts} />
              </span>
            )}
            <Chevron size={16} className="-rotate-90 text-t3" />
          </Link>
        );
      })}
      {sent ? (
        <div role="status" className="num flex min-h-11 items-center justify-between gap-2 rounded-xl bg-buy/10 px-3.5 text-[14px] leading-5 text-buy">
          Sent
          <Receipt tx={sent} />
        </div>
      ) : null}
    </div>
  );
}
