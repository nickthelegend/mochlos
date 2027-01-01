/** The one button of an order: what is missing, what is going on, or the order itself. And the line under it. */
import { useEffect, type ReactNode } from "react";
import { Trade, xlm, type TradeOrder } from "@mochlos/sdk";
import { NET } from "../lib/chain";
import { useCost } from "../lib/cost";
import { mostStake, type Acts, type Desk } from "../lib/desk";
import type { Draft } from "../lib/draft";
import { num, usd } from "../lib/format";
import { TRADE_ID, type Quote } from "../lib/ticks";
import { MIN_LEV, SLIP, toPrice, toUsdc, type Market } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { Bad } from "../ui/kit";

const CTA = "btn-cta h-[52px] w-full text-[16px]";
const Link = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" className="font-medium text-accent hover:underline max-lg:min-h-11" onClick={onClick}>
    {children}
  </button>
);
const cents = (v: number) => Math.floor(v * 100) / 100;

export function Act({ market, quote, draft, wrong, desk, usdc, acts, set, sent, tell }: { market: Market; quote: Quote; draft: Draft; wrong?: string; desk?: Desk; usdc?: number; acts: Acts; set: (d: Partial<Draft>) => void; sent: (id: bigint) => void; /** The network fee, once it is known. */ tell?: (fee?: string) => void }) {
  const w = useWallet();
  const { id } = market;
  const { lev } = draft;
  const stake = Number(draft.stake) || 0;
  const limit = Number(draft.limit) || 0;
  const most = desk ? mostStake(desk, id, draft.long, lev) : Infinity;
  const full = stake > most;
  const name = draft.cover ? `Cover $${num(Number(draft.shares) || 0, 0)} of ${id}` : `${draft.long ? "Long" : "Short"} ${id} ${lev}x`;
  const order: TradeOrder = {
    ticker: id,
    long: draft.long,
    stake: toUsdc(stake),
    leverage: lev * 100,
    limit: limit ? toPrice(limit) : quote.price ? toPrice(quote.price * (draft.long ? 1 + SLIP : 1 - SLIP)) : 0n,
    rest: !!limit,
    take: toPrice(Number(draft.take) || 0),
    stop: toPrice(Number(draft.stop) || 0),
  };
  const ready = !!TRADE_ID && !!w.signer && !w.wrongNetwork && !!desk && !desk.pool.stopped && market.max >= MIN_LEV && !!quote.price && !wrong && stake >= 1 && usdc !== undefined && stake <= usdc && !full;
  // what it costs doesn't depend on the numbers in it
  const cost = useCost(ready ? `trade:${w.address}:${id}:${!!limit}` : null, async () => (await Trade.connect(NET, w.signer)).openCost(w.address!, order));
  const fee = cost.cost && xlm(cost.cost.fee);
  useEffect(() => tell?.(fee), [fee, tell]);
  const err = acts.error?.key === "open" ? acts.error.text : undefined;

  const off = (text: ReactNode, why?: ReactNode) => (
    <div className="flex flex-col gap-2">
      <button type="button" className={CTA} disabled>
        {text}
      </button>
      {why ? <p className="num text-center text-[13px] leading-[18px] text-t3">{why}</p> : null}
    </div>
  );
  const on = (text: ReactNode, go: () => void, under?: ReactNode) => (
    <div className="flex flex-col gap-2">
      <button type="button" data-act className={CTA} onClick={go}>
        {text}
      </button>
      {err ? <Bad>{err}</Bad> : under ? <p className="num text-center text-[13px] leading-[18px] text-t3">{under}</p> : null}
    </div>
  );
  const use = (v: number) => <Link onClick={() => set(draft.cover ? { shares: String(Math.floor(v * lev)) } : { stake: String(v) })}>Use it</Link>;

  if (!TRADE_ID) return off("Trading isn't open yet");
  if (market.read && market.max < MIN_LEV) return off("No new positions for now");
  if (desk?.pool.stopped) return off("No new positions for now");
  if (!w.address)
    return w.connecting
      ? off("Getting your test money…")
      : on("Start with test money", () => void w.startBurner(), w.error ?? <span className="lg:hidden"><Link onClick={() => w.openPanel(true)}>Connect a wallet</Link></span>);
  if (w.wrongNetwork) return off(`Switch ${w.name} to Testnet`);
  if (acts.busy === "open") return off(w.toppingUp ? "Getting more test XLM…" : w.isBurner ? "Sending…" : "Sign it in your wallet");
  if (w.connecting) return off("Getting your test money…");
  if (usdc !== undefined && usdc < 1) return on("Get test USDC", () => void w.getUsdc());
  if (!quote.price) return off(quote.pausedSince === undefined ? "No price right now" : "Paused");
  if (stake < 1) return off(stake ? "The smallest is 1 USDC" : "Enter an amount");
  if (usdc !== undefined && stake > usdc) return off(name, <>You have {usd(cents(usdc))}. {use(cents(usdc))}</>);
  if (wrong) return off(wrong);
  if (full) {
    if (most >= 1) return off(name, <>The pool takes ${num(most, 0)} at {lev}x now. {use(most)}</>);
    const other = !draft.cover && !!desk && mostStake(desk, id, !draft.long, lev) >= 1;
    return off(`${id} is full right now`, other ? <Link onClick={() => set({ long: !draft.long, limit: "", take: "", stop: "" })}>{draft.long ? "Short" : "Long"} is open</Link> : undefined);
  }
  if (cost.error) return off(name, cost.error);
  if (cost.busy || !cost.cost) return off(name);
  return on(
    name,
    () =>
      void acts
        .run("open", (t, me) => t.open(me, order))
        .then((r) => {
          if (!r) return;
          set({ limit: "", take: "", stop: "" });
          sent(r.result);
        }),
  );
}
