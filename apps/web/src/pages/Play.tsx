/**
 * The guided run: test money, a long on an ETF with the lever, the price moving under it, the money back, and one attempt to cheat that
 * the contract refuses. One button a step, a real testnet transaction behind each. Nothing is lost by leaving: the wallet and an open
 * position stay in this browser, and whoever comes back goes on where they were.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { NobodyThere, priceIn, SentError, Trade, TradeState, type Answer, type TickHistory, type TradeOrder } from "@mochlos/sdk";
import { useCandles } from "../lib/candles";
import { NET, useHoldings } from "../lib/chain";
import { feeText, useCost } from "../lib/cost";
import { mostStake, useActs, useDesk, useHelper, useMine, usePast, useReceipts, WHY, withRules } from "../lib/desk";
import { n7, num, px, priceStr, signedUsd, usd } from "../lib/format";
import { useSize } from "../lib/motion";
import { chooseMarket, ETFS, pendingPlay, PLAY_STAKE as STAKE, rememberPlay, resumePlay, type PendingPlay } from "../lib/play";
import { useLive } from "../lib/store";
import { useStranger } from "../lib/stranger";
import { openAt, readHistory, TRADE_ID, usePrice, useTick, type Quote } from "../lib/ticks";
import { liquidationWords, blankMarket, MIN_LEV, plan, SLIP, toPrice, toUsdc, type Market } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { AnimatePresence, Btn, BtnLink, EASE, motion } from "../motion/kit";
import { CheatStage, someTrade } from "../ui/CheatStage";
import { IconArrow, IconCheck } from "../ui/icons";
import { Lever } from "../ui/Lever";
import { PriceChart, type Level } from "../desk/Chart";
import { closeKey, useStanding } from "../desk/position";
import { TxLink } from "../ui/primitives";
import { money } from "../ui/Readings";
import { TOPPING_UP } from "../ui/Ticket";

const STEPS = ["Money", "Long", "Close", "Check"] as const;
type At = 0 | 1 | 2 | 3;

/** True for `ms` after this transaction is in, while the pages of Stellar we read may still show the ledger before it. */
function useFresh(tx: string | undefined, ms: number): boolean {
  const [old, setOld] = useState<string>();
  useEffect(() => {
    if (!tx) return;
    const t = setTimeout(() => setOld(tx), ms);
    return () => clearTimeout(t);
  }, [tx, ms]);
  return !!tx && tx !== old;
}

export default function Play() {
  const { address, steps } = useWallet();
  const counting = useFresh(steps.at(-1)?.tx, 15_000);
  const began = useRef<number>(undefined);
  const desk = useDesk().data;
  const tick = useTick();
  const [choice, choose] = useState<string>();
  const [history, setHistory] = useState<TickHistory | null>();
  useEffect(() => {
    let gone = false;
    void readHistory().then(h => { if (!gone) setHistory(h ?? null); });
    return () => { gone = true; };
  }, []);
  useEffect(() => {
    if (choice || !desk || !tick || history === undefined) return;
    const available = ETFS.filter(id => {
      const m = withRules(blankMarket(id), desk);
      return m.max >= 20 && mostStake(desk, id, true, 20) >= STAKE && priceIn(tick, id, m.toleranceBps);
    });
    const prices = Object.fromEntries(available.map(id =>
      [id, history?.tolerance === desk.markets[id].market.tolerance_bps ? history.prices[id] : []]));
    choose(chooseMarket(prices, available, tick.at) ?? "SPY");
  }, [choice, desk, tick, history]);
  return <Round key={address} choice={choice} began={began} counting={counting} />;
}

function Round({ choice, began, counting }: { choice?: string; began: { current: number | undefined }; counting: boolean }) {
  const w = useWallet();
  const key = `mochlos:play:${TRADE_ID}:${w.address}`;
  const [pending, setPending] = useState(() => pendingPlay(key));
  const [resumed, resume] = useState<string>();
  const ticker = resumed ?? pending?.ticker ?? choice ?? "SPY";
  const usdc = useHoldings(w.address).data?.usdc;
  const purse = usdc === undefined ? 0 : n7(usdc);
  const desk = useDesk().data;
  const market = withRules(blankMarket(ticker), desk);
  const quote = usePrice(market);
  const acts = useActs();
  const positions = useMine(w.address, !!pending);
  const live = positions.data;
  const { order: existing, checking } = resumePlay(live, pending, positions.at);
  const past = usePast(w.address, live).data;
  useHelper(live, acts);

  const [at, setAt] = useState<At>(pending ? 1 : 0);
  const [lev, setLev] = useState(pending?.leverage ?? 20);
  const [id, setId] = useState<bigint>();
  const [asked, setAsked] = useState<string>();
  const [closed, setClosed] = useState<string>();
  const [answer, setAnswer] = useState<Answer>();
  const [took, setTook] = useState<number>();
  const me = useStranger();
  const found = useLive(at === 3 ? "cheat-target" : null, someTrade, 60_000);

  const mine = live?.find((p) => p.id === id);
  const over = mine ? undefined : past?.find((p) => p.id === id);
  const back = over?.state === TradeState.Back, paidBack = !!over && !back;
  const open = mine?.state === TradeState.Open;
  const receipt = useReceipts(w.address, [mine, over].map((p) => p && `${p.id}${p.state}${p.closing_bps}`).join())?.get(String(id));
  const standing = useStanding(mine ?? NOBODY, market);
  const justClosed = useFresh(closed, 20_000);
  const closing = !!mine?.closing_bps || (!!closed && (justClosed || !open));

  // Check every answer, including the one after an empty ledger. Never send again on reload.
  useEffect(() => {
    if (acts.busy === "open") return;
    if (pending && (!checking || over)) {
      rememberPlay(key);
      setPending(undefined);
    }
    if (!existing || (id !== undefined && !back)) return;
    resume(existing.ticker);
    setLev(existing.leverage / 100);
    setId(existing.id);
    setAt(existing.state === TradeState.Open ? 2 : 1);
  }, [existing, id, back, over, pending, checking, key, acts.busy]);
  // the order was filled: on to watching it
  useEffect(() => {
    if (at === 1 && (open || (over && !back))) setAt(2);
  }, [at, open, over, back]);

  // on a phone the picture stands above the button: whoever scrolled down to press it sees what it did
  useEffect(() => {
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "smooth" });
  }, [at, paidBack, !!answer]);

  const L = Math.max(MIN_LEV, Math.min(lev, market.max));
  const p = plan(market, STAKE, L, true, openAt(quote, true));
  const order: TradeOrder = { ticker, long: true, stake: toUsdc(STAKE), leverage: L * 100, limit: quote.price ? toPrice(quote.price * (1 + SLIP)) : 0n, rest: false, take: 0n, stop: 0n };
  const stop = !desk || !quote.price ? undefined : desk.pool.stopped || market.max < MIN_LEV ? "No new positions for now." : mostStake(desk, ticker, true, L) < STAKE ? "The pool is full right now." : undefined;
  const ready = !!choice && !checking && !existing && (id === undefined || back) && !!w.signer && !w.wrongNetwork && purse >= STAKE && !!desk && !!quote.price && !stop;
  const cost = useCost(at === 1 && ready ? `play:${w.address}:${ticker}` : null, async () => (await Trade.connect(NET, w.signer)).openCost(w.address!, order));

  const start = () => (began.current ??= Date.now());
  const getMoney = () => {
    start();
    void (w.address ? w.getUsdc() : w.startBurner());
  };
  const long = async () => {
    start();
    setId(undefined);
    // Before sending, remember which reads to wait for, even if the next navigation aborts the reply.
    const hint: PendingPlay = { ticker, leverage: L, until: Date.now() + (w.isBurner ? 75_000 : 315_000) };
    rememberPlay(key, hint);
    setPending(hint);
    let uncertain = false;
    const r = await acts.run("open", async (t, who) => {
      try {
        return await t.open(who, order);
      } catch (e) {
        uncertain = e instanceof SentError;
        throw e;
      }
    });
    if (!r) {
      if (!uncertain) {
        rememberPlay(key);
        setPending(undefined);
      }
      return;
    }
    setAsked(r.txHash);
    setId(r.result);
  };
  const close = async () => {
    const r = mine && (await acts.run(closeKey(mine), (t) => t.close(mine.id, 10_000)));
    if (r) setClosed(r.txHash);
  };
  const forge = async () => {
    const got = await me.attempt("forged");
    if (!got) return;
    setAnswer(got);
    if (began.current) setTook(Math.round((Date.now() - began.current) / 1000));
  };

  const button = (text: ReactNode, on?: () => void) => (
    <Btn type="button" className="btn btn-primary btn-lg" disabled={!on} onClick={on}>
      {text}
      {on && <IconArrow size={20} />}
    </Btn>
  );
  const waits = (!!pending && !over) || (id !== undefined && !back && !open && !over);
  const locked = waits || open || !!existing || acts.busy === "open";
  const views: { title: string; act: ReactNode; under?: ReactNode; bad?: string; stage: ReactNode }[] = [
    {
      title: "Get test money.",
      act: w.connecting ? button("Getting it…") : w.address && checking ? button("Checking your wallet…") : purse >= STAKE ? button("Next", () => setAt(1)) : counting && !w.error ? button("Getting it…") : button("Get it", getMoney),
      under: purse >= STAKE && !w.connecting && (
        <>
          <b className="num">{num(purse, 2)}</b> test USDC {w.steps.map((s) => s.tx && <TxLink key={s.tx} hash={s.tx}>receipt</TxLink>)}
        </>
      ),
      bad: w.error ?? positions.error?.message,
      stage: <img className="try-art" src="/art/more/premium-coins.webp" alt="" />,
    },
    {
      title: "Pull the lever.",
      act:
        acts.busy === "open" ? button(w.toppingUp ? TOPPING_UP : "Sending…")
        : pending && id === undefined ? button(`Checking your ${ticker} order…`)
        : waits ? button(`Waiting for ${ticker}…`)
        : !quote.price ? button("No price right now")
        : !choice ? button("Checking markets…")
        : button(`Long ${ticker} at ${L}×`, ready && !cost.busy && !cost.tooDear ? () => void long() : undefined),
      under: waits && asked ? <TxLink hash={asked}>Your order</TxLink> : <>{liquidationWords(p, true)}{cost.cost && <span className="num"> Network fee {feeText(cost)}</span>}</>,
      bad: back ? `${WHY[over!.why]}. Your stake came back.` : acts.error?.key === "open" ? acts.error.text : (positions.error?.message ?? stop ?? cost.error),
      stage: <PullStage market={market} lev={waits || acts.busy === "open" ? L : lev} set={waits || acts.busy ? undefined : setLev} size={p.size} />,
    },
    over && !back
      ? {
          title: `${usd(n7(over.paid))} came back.`,
          act: button("Next", () => setAt(3)),
          under: (
            <>
              You put in {usd(n7(over.put))}. {receipt?.open && <TxLink hash={receipt.open}>opened</TxLink>} {receipt?.end && <TxLink hash={receipt.end}>paid back</TxLink>}
            </>
          ),
          stage: <img className="try-art" src="/art/more/premium-coins.webp" alt="" />,
        }
      : {
          title: "Watch it move.",
          act: acts.busy ? button(w.toppingUp ? TOPPING_UP : "Sending…") : closing ? button("Closing at the next price…") : button("Close it", open ? () => void close() : undefined),
          under: closing && closed ? <TxLink hash={closed}>Your order to close</TxLink> : receipt?.open && <TxLink hash={receipt.open}>It opened here</TxLink>,
          bad: acts.error && acts.error.key !== "open" ? acts.error.text : undefined,
          stage: <WatchStage market={market} quote={quote} entry={mine?.entry} standing={standing} />,
        },
    {
      title: "Send a false price.",
      act: answer ? (
        <BtnLink to="/checks" className="btn btn-primary btn-lg">
          Six more checks <IconArrow size={20} />
        </BtnLink>
      ) : (
        button(me.busy ?? "Send it", me.busy ? undefined : () => void forge())
      ),
      under: answer && (
        <>
          <TxLink hash={answer.hash}>{answer.refused ? "Refused here" : "It went through here"}</TxLink>
          {took !== undefined && took < 900 && <span className="num">All in {clock(took)}</span>}
        </>
      ),
      bad: me.error,
      stage: <CheatStage way="forged" busy={!!me.busy} answer={answer} trade={answer?.target ?? found.data ?? undefined} nobody={me.nobody || found.error instanceof NobodyThere} />,
    },
  ];
  const v = views[at];
  const done = [purse >= STAKE || id !== undefined, id !== undefined && !back && !waits, !!over && !back, !!answer?.refused];

  return (
    <div className={`page wrap tryp play at-play-${at}`}>
      <ol className="try-rail" aria-label="Steps">
        {STEPS.map((name, i) => (
          <li key={name} className={`${i === at ? "on" : ""} ${done[i] ? "done" : ""}`}>
            <button type="button" aria-current={i === at ? "step" : undefined} disabled={locked || (i > 0 && !done[i - 1])} onClick={() => setAt(i as At)}>
              <i>{done[i] && <IconCheck size={16} />}</i>
              {name}
            </button>
          </li>
        ))}
      </ol>
      <AnimatePresence mode="wait" initial={false}>
        <motion.section key={at} className="try-step" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.22, ease: EASE }}>
          <div className="try-say">
            <h1 tabIndex={-1}>{v.title}</h1>
            <div className="play-act">
              {v.act}
              {at === 3 && answer ? (
                <Link to="/try" className="play-stop">
                  Try a 3× fund
                </Link>
              ) : (
                <Link to={locked ? `/trade/${ticker}` : "/"} className="play-stop">
                  Stop here
                </Link>
              )}
            </div>
            {v.bad ? (
              <p className="error-line" role="alert">
                {v.bad}
              </p>
            ) : (
              v.under && <p className="try-result play-under">{v.under}</p>
            )}
          </div>
          <div className="try-stage">{v.stage}</div>
        </motion.section>
      </AnimatePresence>
    </div>
  );
}

const NOBODY = { state: TradeState.Closed, ticker: "" } as Parameters<typeof useStanding>[0];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** The lever, to be pulled. Without `set` it stands as it was ordered. */
function PullStage({ market, lev, set, size }: { market: Market; lev: number; set?: (v: number) => void; size: number }) {
  const [ref, { w }] = useSize<HTMLDivElement>();
  const phone = w < 560;
  const h = phone ? 300 : Math.min(620, w * 0.8);
  const s = phone ? 0.2 : Math.min(0.42, w * 0.00053);
  const span = w - 292 * s, long = span * 0.74, short = span * 0.26;
  const y = Math.round(h * 0.52), knob = phone ? 54 : 72;
  return (
    <div className="play-lever" ref={ref} style={{ height: h }}>
      {w > 0 && (
        <Lever
          value={Math.min(lev, market.max)}
          min={MIN_LEV}
          max={market.max}
          onChange={set}
          width={w}
          height={h - (phone ? 14 : 30)}
          scale={s}
          x={146 * s + long}
          y={y}
          long={long}
          short={short}
          tilt={phone ? [26, 0] : [15, 0]}
          angle={set ? undefined : 0}
          cord={phone ? 56 : 96}
          knob={knob}
          tower={y - 64 * s - (phone ? 40 : 60)}
          ruler={false}
          mine={
            <>
              <b className="num">${STAKE}</b> {!phone && "yours"}
            </>
          }
          held={
            <>
              <b className="num">{money(size)}</b> {!phone && market.id}
            </>
          }
          hint={
            <b className="num play-x">
              {Math.min(lev, market.max)}
              <i>×</i>
            </b>
          }
          say={`${lev} times, ${money(size)} of ${market.id} for $${STAKE}`}
        />
      )}
    </div>
  );
}

/** What it is worth now, big, over the price it hangs on. */
function WatchStage({ market, quote, entry, standing: s }: { market: Market; quote: Quote; entry?: bigint; standing: ReturnType<typeof useStanding> }) {
  const { price } = quote;
  const candles = useCandles(market, "1m", quote);
  const result = s?.result;
  const levels = useMemo<Level[]>(() => {
    const out: Level[] = [];
    if (entry) out.push({ key: "entry", price: px(entry), long: true, label: "Opened", more: result !== undefined && <b className={`num ml-2 ${result >= 0 ? "text-buy" : "text-sell"}`}>{signedUsd(result)}</b> });
    if (s) out.push({ key: "liq", price: s.liq, away: s.away, long: true, label: "Liquidated" });
    return out;
  }, [entry, s?.liq, s?.away, result]);
  return (
    <div className="play-watch">
      <p className="play-now">
        <strong className={`num ${result === undefined ? "" : result >= 0 ? "up" : "down"}`}>{result === undefined ? "–" : signedUsd(result)}</strong>
        <span className="num">{market.id} {price ? priceStr(price) : quote.error ?? "–"}<small>1m · Ours</small></span>
      </p>
      <section className="trade-chart" aria-label={`${market.id} price`}>
        <PriceChart className="h-full" candles={candles} price={price} step="1m" levels={levels} label={`${market.id} candles, now ${price ? priceStr(price) : "reading"}`} />
      </section>
    </div>
  );
}
