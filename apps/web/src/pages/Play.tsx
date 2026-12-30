/**
 * The guided run: test money, a long on SPY with the lever, the price moving under it, the money back, and one attempt to cheat that
 * the contract refuses. One button a step, a real testnet transaction behind each. Nothing is lost by leaving: the wallet and an open
 * position stay in this browser, and whoever comes back goes on where they were.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { NobodyThere, Trade, TradeState, type Answer, type TradeOrder } from "@mochlos/sdk";
import { useCandles } from "../lib/candles";
import { NET, useHoldings } from "../lib/chain";
import { feeText, useCost } from "../lib/cost";
import { mostStake, useActs, useDesk, useHelper, useMine, usePast, useReceipts, WHY, withRules } from "../lib/desk";
import { n7, num, px, priceStr, signedUsd, usd } from "../lib/format";
import { useSize } from "../lib/motion";
import { useLive } from "../lib/store";
import { useStranger } from "../lib/stranger";
import { openAt, usePrice, type Quote } from "../lib/ticks";
import { awayStr, marketOf, MIN_LEV, plan, SLIP, toPrice, toUsdc, type Market } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { AnimatePresence, Btn, BtnLink, EASE, motion } from "../motion/kit";
import { CheatStage, someTrade } from "../ui/CheatStage";
import { IconArrow, IconCheck } from "../ui/icons";
import { Lever } from "../ui/Lever";
import { closeKey, useStanding } from "../ui/Positions";
import { TxLink } from "../ui/primitives";
import { money } from "../ui/Readings";
import { TOPPING_UP } from "../ui/Ticket";
import { TradeChart, type Level } from "../ui/TradeChart";

const SPY = marketOf("SPY")!;
const STAKE = 10;
const STEPS = ["Money", "Long", "Close", "Cheat"] as const;
type At = 0 | 1 | 2 | 3;

export default function Play() {
  const w = useWallet();
  const usdc = useHoldings(w.address).data?.usdc;
  const purse = usdc === undefined ? 0 : n7(usdc);
  const desk = useDesk().data;
  const market = withRules(SPY, desk);
  const quote = usePrice(market);
  const acts = useActs();
  const live = useMine(w.address).data;
  const past = usePast(w.address, live).data;
  useHelper(live, acts);

  const [at, setAt] = useState<At>(0);
  const [lev, setLev] = useState(20);
  const [id, setId] = useState<bigint>();
  const [asked, setAsked] = useState<string>();
  const [closed, setClosed] = useState<string>();
  const [answer, setAnswer] = useState<Answer>();
  const began = useRef<number>(undefined);
  const [took, setTook] = useState<number>();
  const me = useStranger();
  const found = useLive(at === 3 ? "cheat-target" : null, someTrade, 60_000);

  const mine = live?.find((p) => p.id === id);
  const over = mine ? undefined : past?.find((p) => p.id === id);
  const back = over?.state === TradeState.Back, paidBack = !!over && !back;
  const open = mine?.state === TradeState.Open;
  const receipt = useReceipts(w.address, [mine, over].map((p) => p && `${p.id}${p.state}${p.closing_bps}`).join())?.get(String(id));
  const standing = useStanding(mine ?? NOBODY, market);

  // somebody who left with a position open goes on with it
  const looked = useRef(false);
  useEffect(() => {
    if (looked.current || !live) return;
    looked.current = true;
    const mineToo = live.filter((p) => p.ticker === "SPY" && p.long && p.state !== TradeState.Resting).at(-1);
    if (mineToo && id === undefined) {
      setId(mineToo.id);
      setAt(2);
    }
  }, [live, id]);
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
  const order: TradeOrder = { ticker: "SPY", long: true, stake: toUsdc(STAKE), leverage: L * 100, limit: quote.price ? toPrice(quote.price * (1 + SLIP)) : 0n, rest: false, take: 0n, stop: 0n };
  const stop = !desk || !quote.price ? undefined : desk.pool.stopped || market.max < MIN_LEV ? "No new positions for now." : mostStake(desk, "SPY", true, L) < STAKE ? "The pool is full right now." : undefined;
  const ready = !!w.signer && !w.wrongNetwork && purse >= STAKE && !!desk && !!quote.price && !stop;
  const cost = useCost(at === 1 && ready && id === undefined ? `play:${w.address}` : null, async () => (await Trade.connect(NET, w.signer)).openCost(w.address!, order));

  const start = () => (began.current ??= Date.now());
  const getMoney = () => {
    start();
    void (w.address ? w.getUsdc() : w.startBurner());
  };
  const long = async () => {
    start();
    setId(undefined);
    const r = await acts.run("open", (t, who) => t.open(who, order));
    if (!r) return;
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
  const waits = id !== undefined && !back && !open && !over;
  const views: { title: string; act: ReactNode; under?: ReactNode; bad?: string; stage: ReactNode }[] = [
    {
      title: "Get test money.",
      act: w.connecting ? button("Getting it…") : purse >= STAKE ? button("Next", () => setAt(1)) : button("Get it", getMoney),
      under: purse >= STAKE && !w.connecting && (
        <>
          <b className="num">{num(purse, 2)}</b> test USDC {w.steps.map((s) => s.tx && <TxLink key={s.tx} hash={s.tx}>receipt</TxLink>)}
        </>
      ),
      bad: w.error,
      stage: <img className="try-art" src="/art/more/premium-coins.webp" alt="" />,
    },
    {
      title: "Pull the lever.",
      act:
        acts.busy === "open" ? button(w.toppingUp ? TOPPING_UP : "Sending…")
        : waits ? button("Waiting for the next price…")
        : !quote.price ? button("No price right now")
        : button(`Long SPY at ${L}×`, ready && !cost.busy && !cost.tooDear ? () => void long() : undefined),
      under: waits && asked ? <TxLink hash={asked}>Your order</TxLink> : <>{awayStr(p.away)} down takes your ${STAKE}.{cost.cost && <span className="num"> Network fee {feeText(cost)}</span>}</>,
      bad: back ? `${WHY[over!.why]}. Your stake came back.` : acts.error?.key === "open" ? acts.error.text : (stop ?? cost.error),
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
          act: acts.busy ? button(w.toppingUp ? TOPPING_UP : "Sending…") : mine?.closing_bps ? button("Closing at the next price…") : button("Close it", open ? () => void close() : undefined),
          under: mine?.closing_bps && closed ? <TxLink hash={closed}>Your order to close</TxLink> : receipt?.open && <TxLink hash={receipt.open}>It opened here</TxLink>,
          bad: acts.error && acts.error.key !== "open" ? acts.error.text : undefined,
          stage: <WatchStage market={market} quote={quote} entry={mine?.entry} standing={standing} />,
        },
    {
      title: "Now cheat.",
      act: answer ? (
        <BtnLink to="/cheat" className="btn btn-primary btn-lg">
          Five more ways <IconArrow size={20} />
        </BtnLink>
      ) : (
        button(me.busy ?? "Forge a price", me.busy ? undefined : () => void forge())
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
            <button type="button" aria-current={i === at ? "step" : undefined} disabled={i > 0 && !done[i - 1]} onClick={() => setAt(i as At)}>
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
                  Hold 3× SPY
                </Link>
              ) : (
                <Link to={mine ? "/trade/SPY" : "/"} className="play-stop">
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
              <b className="num">{money(size)}</b> {!phone && "SPY"}
            </>
          }
          hint={
            <b className="num play-x">
              {Math.min(lev, market.max)}
              <i>×</i>
            </b>
          }
          say={`${lev} times, ${money(size)} of SPY for $${STAKE}`}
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
    if (entry) out.push({ key: "entry", price: px(entry), long: true, label: "Opened", more: result !== undefined && <b className={`num tline-gain ${result >= 0 ? "up" : "down"}`}>{signedUsd(result)}</b> });
    if (s) out.push({ key: "liq", price: s.liq, away: s.away, long: true, label: "Liquidated" });
    return out;
  }, [entry, s?.liq, s?.away, result]);
  return (
    <div className="play-watch">
      <p className="play-now">
        <strong className={`num ${result === undefined ? "" : result >= 0 ? "up" : "down"}`}>{result === undefined ? "–" : signedUsd(result)}</strong>
        <span className="num">SPY {price ? priceStr(price) : quote.error ?? "–"}<small>1m · Ours</small></span>
      </p>
      <section className="trade-chart" aria-label="SPY price">
        <TradeChart candles={candles} price={price} step="1m" levels={levels} label={`SPY candles, now ${price ? priceStr(price) : "reading"}`} />
      </section>
    </div>
  );
}
