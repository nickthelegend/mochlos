/** Money into a pool that traders trade against, and out of it again. A request settles at the next signed price. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { askMissed, lowestOut, priceIn, sharesFor, toUnits, TRADE, TradeWhy, usdcFor, type Tick } from "@mochlos/sdk";
import { type Holdings } from "../lib/chain";
import { feeText, useCost } from "../lib/cost";
import { askEnd, askUndone, behind, ONE, poolAt, poolCalls, useAsk, useLp, WHY, type AskEnd, type AskOf, type Desk, type Place } from "../lib/desk";
import { n7, num, usd } from "../lib/format";
import { useNow } from "../lib/motion";
import { why } from "../lib/net";
import { invalidate } from "../lib/store";
import { FRESH, now, useTick } from "../lib/ticks";
import { useWallet } from "../lib/wallet";
import { Bad, Fact, Receipt } from "../ui/kit";

type TxState = { phase: "idle" } | { phase: "busy"; text: string } | { phase: "ok" | "back"; text: string; tx: string } | { phase: "err"; text: string };

const least = (v: bigint) => (v * 99n) / 100n;

type Side = "deposit" | "withdraw" | "hedge";
const SIDE: Record<Side, string> = { deposit: "Deposit", withdraw: "Withdraw", hedge: "Hedge" };
interface PoolFormProps {
  /** Which pool: the one behind all markets, or a market's own. */
  place?: Place;
  desk?: Desk;
  holdings?: Holdings;
  onDone?: () => void;
  start?: Side;
  /** A third choice beside the two: the trade that cancels what the pool does to them. */
  hedge?: ReactNode;
  /** Takes no more deposits. */
  over?: boolean;
}
/** What traders lose and pay goes in, what they win comes out. A request settles at the next price, like an order. */
export function PoolForm({ place = ONE, desk, holdings, onDone, start = "deposit", hedge, over: shut }: PoolFormProps) {
  const w = useWallet();
  const tick = useTick(place.line);
  const mine = useLp(place, w.address);
  useNow(5_000);
  const [side, setSide] = useState<Side>(shut ? "withdraw" : start);
  const [amt, setAmt] = useState(start === "deposit" && !shut ? "100" : "");
  const [tx, setTx] = useState<TxState>({ phase: "idle" });
  /** It was sent, and how it ended isn't known yet. */
  const [out, setOut] = useState<AskOf>();
  const asked = useAsk(place, w.address, !!out);
  /** The last one that ended: a slower read can still bring it back for a moment, and an ending is told only once. */
  const [over, setOver] = useState<bigint>();
  const lastEnd = useRef<string>(undefined);
  const waiting = asked.data && asked.data.asked !== over ? asked.data : undefined;
  const b = behind(desk, place.ticker), pool = b?.pool;
  const put = out ? out.usdc > 0n : side === "deposit";
  const fresh = tick && now() - tick.at <= FRESH ? tick : undefined;
  const worth = b && poolAt(b, fresh, put);
  const a = Number(amt) || 0;
  const units = toUnits(a.toFixed(7));
  const get = !pool || worth === undefined || a <= 0 ? undefined : put ? sharesFor(units, pool, worth) : usdcFor(units, pool, worth);
  const receive = get !== undefined && get > 0n ? get : undefined;
  const usdc = holdings ? n7(holdings.usdc) : undefined;
  const lp = mine.data ? n7(mine.data.shares) : w.address ? undefined : 0;
  const share = pool && worth !== undefined ? (pool.shares > 0n ? n7(worth) / n7(pool.shares) : 1) : undefined;
  const wait = mine.data ? Math.ceil((Number(mine.data.since) + TRADE.lpWait - now()) / 60) : 0;
  const have = put ? usdc : lp;
  const held = b?.markets.filter((m) => m.book.long.size + m.book.short.size > 0n);
  /** What is open and has no price. It stops every deposit, and a withdrawal is worth the least it can be. */
  const mute = held?.filter((m) => !(fresh && priceIn(fresh, m.market.ticker, TRADE.wideBps))).map((m) => m.market.ticker) ?? [];
  const silence = !mute.length ? undefined : !fresh ? "There are no prices right now" : `${mute.join(" and ")} ${mute.length > 1 ? "have" : "has"} no price right now`;
  const blocked = !place.id ? "Not open yet" : !pool ? "Reading the pool…" : worth === undefined ? (silence ?? "No price right now") : !put && wait > 0 ? `Free in ${wait} min` : !put && receive !== undefined && receive > pool.usdc - pool.locked ? "Locked behind open positions" : undefined;
  const ready = !!w.signer && !blocked && !out && !waiting && receive !== undefined && have !== undefined && a <= have + 1e-9;
  const price = useCost(ready ? `pool:${place.id}:${place.ticker}:${side}:${a}:${w.address}:${tx.phase === "ok" ? tx.tx : ""}` : null, async () => {
    const t = await poolCalls(place, w.signer);
    return put ? t.depositCost(w.address!, units, least(receive!)) : t.withdrawCost(w.address!, units, least(receive!));
  });

  const { address, signer, refresh } = w;
  const told = useRef({ refresh, onDone, asked: waiting?.asked });
  told.current = { refresh, onDone, asked: waiting?.asked ?? told.current.asked };
  const ended = useCallback((e: AskEnd) => {
    setOut(undefined);
    setOver(told.current.asked);
    if (lastEnd.current === e.tx) return;
    lastEnd.current = e.tx;
    setTx(
      e.back !== undefined
        ? { phase: "back", text: BACK[e.back] ?? `It came back: ${WHY[e.back].toLowerCase()}`, tx: e.tx }
        : { phase: "ok", text: e.deposit ? `Deposited, got ${num(e.shares, 4)} shares` : `Withdrew ${num(e.usdc, 2)} USDC`, tx: e.tx },
    );
    if (e.back === undefined) setAmt("");
    invalidate("trade-");
    told.current.refresh();
    told.current.onDone?.();
  }, []);
  // a request found on opening the page waits like one that was just sent, and the contract's own words replace the page's
  useEffect(() => {
    if (waiting) setOut((o) => (o && "asked" in o && o.asked === waiting.asked ? o : waiting));
  }, [waiting]);
  // how it ended is read from the contract's events, never guessed
  const { id, ticker, line } = place;
  useEffect(() => {
    if (!out || !address) return;
    let on = true;
    const look = () => void askEnd({ id, ticker, line }, address, out).then((e) => on && e && ended(e), () => undefined);
    look();
    const t = window.setInterval(look, 3_000);
    return () => {
      on = false;
      window.clearInterval(t);
    };
  }, [out, address, ended, id, ticker, line]);

  // our keeper settles it; when it stays silent this page does, with a test wallet by itself
  const undone = waiting && b ? askUndone(place, waiting, b) : undefined;
  // a withdrawal that found no price in time waits for its owner's word, for as long as anything is open
  const missed = !!waiting && !put && !!held?.length && askMissed(waiting, now());
  const lowest = missed ? lowestOut(waiting.shares, pool!, b!.markets) : 0n;
  const busy = useRef(false);
  const tried = useRef(0);
  const settle = async (tick?: Tick, quiet = false) => {
    if (busy.current || !signer || !address || !out) return;
    busy.current = true;
    if (!quiet) setTx({ phase: "busy", text: "Sending…" });
    try {
      const r = await (await poolCalls(place, signer)).settle(address, tick);
      if (r.result > 0n) ended({ tx: r.txHash, deposit: put, usdc: n7(r.result), shares: n7(r.result) });
      else if (!quiet) setTx({ phase: "idle" });
    } catch (e) {
      // somebody else was faster, or the next look tries again
      if (!quiet) setTx({ phase: "err", text: why(e) });
    } finally {
      busy.current = false;
      void asked.reload();
    }
  };
  useEffect(() => {
    if (!undone || !w.isBurner || busy.current || now() - tried.current < 8) return;
    tried.current = now();
    void settle(undone.tick, true);
  });

  const send = async (amount: bigint, atLeast: bigint) => {
    setTx({ phase: "busy", text: "Sending…" });
    try {
      const t = await poolCalls(place, signer);
      const r = put ? await t.deposit(address!, amount, atLeast) : await t.withdraw(address!, amount, atLeast);
      // with nothing open it is done at once
      if (r.result > 0n) return ended({ tx: r.txHash, deposit: put, usdc: n7(r.result), shares: n7(r.result) });
      setTx({ phase: "idle" });
      setOut({ tx: r.txHash, usdc: put ? amount : 0n, shares: put ? 0n : amount, least: atLeast });
      void asked.reload();
    } catch (e) {
      setTx({ phase: "err", text: why(e) });
    }
  };
  const run = () => void (receive !== undefined && send(units, least(receive)));
  const again = () => void (waiting && pool && worth !== undefined && send(waiting.shares, least(usdcFor(waiting.shares, pool, worth))));
  const sending = tx.phase === "busy";
  /** What the button says and does: what is missing comes first. */
  const c: { text: string; onClick?: () => void; disabled?: boolean } = missed
    ? { text: sending ? "Sending…" : "Ask again", onClick: again, disabled: sending || !signer }
    : undone && !w.isBurner
      ? { text: sending ? "Sending…" : "Settle it now", onClick: () => void settle(undone.tick), disabled: sending || !signer }
      : out
        ? { text: "Settles at the next price…", disabled: true }
        : !w.address && shut
          ? { text: "Connect wallet", onClick: () => w.openPanel(true) }
        : !w.address
          ? { text: w.connecting ? "Getting your test money…" : "Start with test money", onClick: () => void w.startBurner(), disabled: w.connecting }
          : w.wrongNetwork
            ? { text: `Switch ${w.name} to Testnet`, disabled: true }
            : sending
              ? { text: w.toppingUp ? "Getting more test XLM…" : "Sending…", disabled: true }
              : shut && lp === 0
                ? { text: "No shares here", disabled: true }
              : put && usdc !== undefined && usdc < 1
                ? { text: w.connecting ? "Getting your test money…" : "Get test USDC", onClick: () => void w.getUsdc(), disabled: w.connecting }
                : blocked
                  ? { text: blocked, disabled: true }
                  : a <= 0
                    ? { text: "Enter an amount", disabled: true }
                    : have !== undefined && a > have + 1e-9
                      ? { text: `Not enough ${put ? "USDC" : "shares"}`, disabled: true }
                      : price.busy || have === undefined
                        ? { text: "Checking the network fee…", disabled: true }
                        : { text: put ? "Deposit" : "Withdraw", onClick: run, disabled: !!price.error };
  const unit = put ? "shares" : "USDC";
  const fill = (k: number) => {
    const max = Math.max(0, have ?? 0);
    setAmt(k === 1 ? max.toFixed(7).replace(/\.?0+$/, "") : (Math.floor(max * k * 100) / 100).toFixed(2));
  };
  const on: Side = side === "hedge" ? side : put ? "deposit" : "withdraw";
  const sides = (["deposit", "withdraw", "hedge"] as const).slice(0, hedge ? 3 : 2);
  const choose = shut ? null : (
      <div className={`grid gap-1 rounded-[14px] bg-raised p-1 ${hedge ? "grid-cols-3" : "grid-cols-2"}`} role="group" aria-label={hedge ? "Deposit, withdraw or hedge" : "Deposit or withdraw"}>
        {sides.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={on === m}
            disabled={(!!out && m !== "hedge" && on !== "hedge" && m !== on) || sending}
            onClick={() => {
              setSide(m);
              setAmt(m === "deposit" ? "100" : "");
              setTx({ phase: "idle" });
            }}
            className={`h-10 rounded-[10px] text-[15px] font-medium transition-colors max-lg:h-11 ${on === m ? "bg-hover text-t1" : "text-t3 hover:text-t1"}`}
          >
            {SIDE[m]}
          </button>
        ))}
      </div>
  );
  if (on === "hedge")
    return (
      <section aria-label="Hedge" className="flex flex-col gap-3">
        {choose}
        {hedge}
      </section>
    );
  return (
    <section aria-label={shut ? "Withdraw from the pool" : "Deposit to or withdraw from the pool"} className="flex flex-col gap-3" data-pool>
      {choose}
      <label className="fbox flex h-[76px] items-center gap-2 rounded-[14px] bg-raised px-4">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="num flex justify-between gap-3 text-[13px] leading-[18px] text-t3">
            Amount
            {have !== undefined && w.address ? <span>{put ? `${num(have, 2)} in your wallet` : `${num(have, 2)} yours`}</span> : null}
          </span>
          <input id="pool-amount" inputMode="decimal" autoComplete="off" placeholder="0" value={out ? num(n7(put ? out.usdc : out.shares), 2) : amt} disabled={!!out || sending} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"))} className="num w-full bg-transparent text-[26px] font-medium leading-8 text-t1 outline-none placeholder:text-t4" aria-label={put ? "USDC to deposit" : "Shares to give back"} />
        </span>
        <span className="text-[15px] text-t2">{put ? "USDC" : "shares"}</span>
      </label>
      {have && !out ? (
        <div className="-mt-1 grid grid-cols-3 gap-1">
          {[0.25, 0.5, 1].map((k) => (
            <button key={k} type="button" onClick={() => fill(k)} className="num h-9 rounded-[10px] text-[14px] font-medium text-t3 hover:text-t1 max-lg:h-11">
              {k === 1 ? "Max" : `${k * 100}%`}
            </button>
          ))}
        </div>
      ) : null}
      <button type="button" data-pool-act className="btn-cta h-[52px] w-full text-[16px]" disabled={c.disabled} onClick={c.onClick}>
        {c.text}
      </button>
      {put ? <p className="-mt-1 text-center text-[14px] leading-5 text-t2">Withdraw after {TRADE.lpWait / 3600} hour</p> : null}
      {missed && lowest >= waiting.least && lowest > 0n ? (
        <button type="button" className="min-h-11 text-[14px] text-accent hover:underline" disabled={sending || !signer} onClick={() => void settle()}>
          Take the lowest value: {usd(n7(lowest))}
        </button>
      ) : null}
      {missed && tx.phase === "idle" ? <Bad>{silence ? `${silence}. Nothing was paid.` : "No price came in time. Nothing was paid."}</Bad> : null}
      {!put && !out && silence ? <Bad>{silence}. Open trades count as if they won all they can.</Bad> : null}
      {tx.phase === "err" ? <Bad>{tx.text}</Bad> : null}
      {tx.phase === "idle" && price.error && !out ? <Bad>{price.error}</Bad> : null}
      {tx.phase === "ok" || tx.phase === "back" ? (
        <div role="status" className={`num flex min-h-11 items-center justify-between gap-2 rounded-xl px-3.5 text-[14px] leading-5 ${tx.phase === "ok" ? "bg-buy/10 text-buy" : "bg-warn/10 text-warn"}`}>
          {tx.text}
          <Receipt tx={tx.tx} />
        </div>
      ) : null}
      <dl className="num flex flex-col gap-1.5 text-[14px] leading-5">
        <Fact k="You get about" v={out ? `${num(n7(out.least), 2)} ${unit} or more` : receive !== undefined ? `${num(n7(receive), 2)} ${unit}` : "--"} />
        <Fact k="Share price" v={share !== undefined ? usd(share, 4) : "--"} />
        {w.address && lp !== undefined && share !== undefined ? <Fact k="Your share" v={usd(lp * share)} /> : null}
        {wait > 0 ? <Fact k="Can be withdrawn in" v={`${wait} min`} /> : null}
        {price.cost ? <Fact k="Network fee" v={feeText(price)} /> : null}
      </dl>
    </section>
  );
}

/** Why a request came back, in the words of whoever sent it. */
const BACK: Partial<Record<TradeWhy, string>> = {
  [TradeWhy.Limit]: "It came back: the price moved by more than 1%.",
  [TradeWhy.NoTick]: "It came back: no price came in time.",
  [TradeWhy.Locked]: "It came back: that money is locked behind open trades.",
};
