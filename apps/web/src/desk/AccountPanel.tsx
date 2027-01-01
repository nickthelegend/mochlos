/** What the wallet holds, what stands in trades, and the two ways to move it. */
import { useState } from "react";
import { priceIn, TradeState, type TradePosition } from "@mochlos/sdk";
import { useHoldings } from "../lib/chain";
import { placeOf, standing } from "../lib/desk";
import { n7, signedUsd, usd } from "../lib/format";
import { POOLS, useTick } from "../lib/ticks";
import type { Market } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { Dialog } from "../ui/Dialog";
import { Row, tone } from "../ui/kit";
import { PoolForm } from "./PoolForm";
import { usePool } from "./pool";

/** All open positions of one owner at the price of now. `result` is undefined while one of them has no price. */
export function useStake(mine: TradePosition[] | undefined, rules: (id: string) => Market) {
  const tick = useTick();
  let inside = 0;
  let result: number | undefined = 0;
  let left = 0;
  for (const p of mine ?? []) {
    inside += n7(p.put) - n7(p.paid);
    if (p.state !== TradeState.Open) {
      left += n7(p.put);
      continue;
    }
    const at = tick && priceIn(tick, p.ticker, rules(p.ticker).toleranceBps);
    const s = at && standing(p, at);
    result = s && result !== undefined ? result + s.result : undefined;
    left += s ? s.left : 0;
  }
  return { inside, result, left: result === undefined ? undefined : left };
}

export function AccountPanel({ id, mine, rules, className = "" }: { /** The market on screen: its pool takes the deposit. */ id: string; mine?: TradePosition[]; rules: (id: string) => Market; className?: string }) {
  const w = useWallet();
  const holdings = useHoldings(w.address).data;
  const stake = useStake(mine, rules);
  const place = placeOf(id), pool = usePool(place);
  const [open, setOpen] = useState(false);
  const usdc = holdings && n7(holdings.usdc);
  return (
    <section aria-label="Account" className={`shrink-0 rounded-panel bg-panel px-4 pb-4 pt-3 lg:[@media(max-height:960px)]:pb-3 lg:[@media(max-height:960px)]:pt-2 ${w.address ? "" : "lg:[@media(max-height:760px)]:hidden"} ${className}`}>
      {w.address ? <Row k="Balance" v={usdc === undefined ? "…" : usd(usdc)} /> : null}
      {w.address && mine?.some((p) => p.state === TradeState.Open) ? <div className="lg:[@media(max-height:960px)]:hidden"><Row k="Open PnL" v={<span className={tone(stake.result)}>{stake.result === undefined ? "--" : signedUsd(stake.result)}</span>} /></div> : null}
      <div className={`grid grid-cols-2 gap-2 ${w.address ? "mt-2.5 lg:[@media(max-height:960px)]:mt-1.5" : "mt-1"}`}>
        <button type="button" className="btn-soft h-11 rounded-[14px] text-[15px] lg:[@media(max-height:960px)]:h-10" disabled={w.connecting || w.wrongNetwork} onClick={() => void (w.address ? w.getUsdc() : w.startBurner())}>
          {w.connecting ? "Getting it…" : "Get test USDC"}
        </button>
        <button type="button" className="btn-soft h-11 rounded-[14px] text-[15px] lg:[@media(max-height:960px)]:h-10" onClick={() => setOpen(true)}>
          Deposit to pool
        </button>
      </div>
      <Dialog open={open} onClose={() => setOpen(false)} label={POOLS ? `${id} pool` : "Liquidity pool"}>
        <div className="px-5 pb-5 pt-1">
          <PoolForm place={place} desk={pool.desk} holdings={holdings} onDone={pool.reload} />
        </div>
      </Dialog>
    </section>
  );
}
