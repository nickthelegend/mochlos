/** What is known about one position, and the small pieces that show it: in the table, on a phone and in the panel. */
import { useState, type ReactNode } from "react";
import { TradeState, TradeWhy, type TradePosition } from "@mochlos/sdk";
import { doIt, leftUndone, levOf, sideOf, standing, WHY, type Acts, type Standing } from "../lib/desk";
import { n7, priceStr, px, signedPct, signedUsd } from "../lib/format";
import { useNow } from "../lib/motion";
import { usePrice } from "../lib/ticks";
import type { Market } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { Close } from "../ui/glyphs";
import { MarketMark } from "../ui/kit";

export const PARTS = [2500, 5000, 10_000];
export const closeKey = (p: TradePosition) => `close:${p.id}`;
export const bare = (v: number) => priceStr(v).replace("$", "");

/** A position at the price of now; undefined while it isn't open or there is no price. */
export function useStanding(p: TradePosition, m: Pick<Market, "id" | "toleranceBps">): Standing | undefined {
  const { said } = usePrice(m);
  useNow(10_000); // the hours cost a little
  return p.state === TradeState.Open && said ? standing(p, said) : undefined;
}

export const Side = ({ p }: { p: TradePosition }) => (
  <span className={`num ${p.long ? "text-buy" : "text-sell"}`}>
    {sideOf(p)} {levOf(p).replace("×", "x")}
  </span>
);
export const Who = ({ p, size = 24 }: { p: TradePosition; size?: number }) => (
  <span className="flex items-center gap-2.5">
    <MarketMark id={p.ticker} size={size} />
    <span className="font-medium text-t1">{p.ticker}</span>
    <Side p={p} />
  </span>
);

/** What it would bring now, against everything put in. */
export function Pnl({ s, under = false }: { s?: Pick<Standing, "result" | "part">; under?: boolean }) {
  if (!s) return <span className="text-t3">No price</span>;
  return (
    <span className={`num ${s.result >= 0 ? "text-buy" : "text-sell"} ${under ? "flex flex-col items-end leading-5" : ""}`}>
      <span className="font-medium">{signedUsd(s.result)}</span> <span className={under ? "text-[13px]" : ""}>{signedPct(s.part, 1)}</span>
    </span>
  );
}

/** An order on its way in or out, in a few words, and the help it may need. */
export function Doing({ p, acts }: { p: TradePosition; acts: Acts }) {
  const w = useWallet();
  useNow(1_000);
  const key = `help:${p.id}`;
  if (acts.busy === key) return <span className="text-t2">Bringing the price…</span>;
  const job = leftUndone(p);
  if (job && !w.isBurner)
    return (
      <button type="button" className="font-medium text-accent hover:underline" onClick={() => void acts.run(key, (t, me) => doIt(t, p, job, me))}>
        {job.do === "cancel" || job.do === "refund" ? "Get the stake back" : job.do === "ask again" ? "Ask again" : "Fill it now"}
      </button>
    );
  return (
    <span className="animate-pulse text-accent" role="status">
      {p.closing_bps ? "Closing at the next price…" : "Opening at the next price…"}
    </span>
  );
}

const SMALL = "btn-soft h-9 rounded-[10px] px-3 text-[14px] max-lg:h-11";
/** Close, then how much of it: two taps, so that none goes off by accident. */
export function CloseBtn({ p, acts }: { p: TradePosition; acts: Acts }) {
  const [ask, setAsk] = useState(false);
  const key = closeKey(p);
  if (p.state === TradeState.Resting)
    return (
      <button type="button" className={SMALL} disabled={!!acts.busy} onClick={() => void acts.run(key, (t) => t.cancel(p.id))}>
        {acts.busy === key ? "Cancelling…" : "Cancel"}
      </button>
    );
  if (p.state !== TradeState.Open || p.closing_bps) return null;
  if (acts.busy === key) return <span className="animate-pulse text-accent">Sending…</span>;
  if (!ask)
    return (
      <button type="button" className={SMALL} onClick={() => setAsk(true)}>
        Close
      </button>
    );
  return (
    <span className="inline-flex items-center gap-1" role="group" aria-label="How much to close">
      {PARTS.map((part) => (
        <button
          key={part}
          type="button"
          className={`${SMALL} num !px-2.5`}
          disabled={!!acts.busy}
          onClick={() => {
            setAsk(false);
            void acts.run(key, (t) => t.close(p.id, part));
          }}
        >
          {part / 100}%
        </button>
      ))}
      <button type="button" className="grid h-9 w-8 place-items-center text-t3 hover:text-t1 max-lg:h-11" onClick={() => setAsk(false)} aria-label="Keep it">
        <Close size={14} />
      </button>
    </span>
  );
}

/** What came back, against what went in. */
export const outcome = (p: TradePosition) => n7(p.paid) - n7(p.put);
export const whyOver = (p: TradePosition) => (p.state === TradeState.Back && p.why !== TradeWhy.Cancelled ? `Given back: ${WHY[p.why].toLowerCase()}` : WHY[p.why]);
export const Exits = ({ p }: { p: TradePosition }): ReactNode =>
  p.take > 0n || p.stop > 0n ? (
    <span className="num">
      <span className="text-buy">{p.take > 0n ? bare(px(p.take)) : "--"}</span> <span className="text-t4">/</span> <span className="text-sell">{p.stop > 0n ? bare(px(p.stop)) : "--"}</span>
    </span>
  ) : (
    <span className="text-t4">--</span>
  );
/** Dollars a resting order would have at work. */
export const sizeAsked = (p: TradePosition) => (n7(p.put) * p.leverage) / 100;
