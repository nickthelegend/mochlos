/** Trade an ETF or a stock with leverage: its price, big and live, and the lever that decides how much of it moves for you. */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { assetInfo, priceSource, TradeState, TradeWhy, type TradePosition } from "@mochlos/sdk";
import { STEPS, sourceOf, useCandles, type Step } from "../lib/candles";
import { useHoldings } from "../lib/chain";
import { useActs, useDesk, useHelper, useMine, useNewKeys, useOwed, usePast, useReceipts, withRules } from "../lib/desk";
import { n7, priceStr, px, signedPct, signedUsd, trend, utc } from "../lib/format";
import { useMedia, useNow } from "../lib/motion";
import { now, openAt, usePrice } from "../lib/ticks";
import { daysGone, awayStr, exchangeHours, exchangeOf, marketOf, nextBell, orderPlan, SLIP, tradePath, TRADE_MARKETS, type Market } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { Indicator, TapButton, TapLink } from "../motion/kit";
import { AssetLogo } from "../ui/FundPlate";
import { IconChevron, IconClose } from "../ui/icons";
import { Lost } from "../ui/Lost";
import { exitsOf, PositionPanel, type Exits } from "../ui/PositionPanel";
import { Ended, Owed, Positions, Strip, useStanding } from "../ui/Positions";
import { Btn, Segmented, Shimmer } from "../ui/primitives";
import { money } from "../ui/Readings";
import { Sheet } from "../ui/Shell";
import { TradeChart, type Level } from "../ui/TradeChart";
import { CoverTicket } from "../ui/CoverTicket";
import { EMPTY, orderOf, TradeTicket, type Draft } from "../ui/TradeTicket";

export default function Trade() {
  const { ticker } = useParams();
  const market = marketOf(ticker ?? "SPY");
  if (!market) return <Lost title="No such market." to={tradePath("SPY")} action="Trade SPY" />;
  return <Desk listed={market} />;
}

const cents = (v: number) => v.toFixed(2);

function Desk({ listed }: { listed: Market }) {
  const a = assetInfo(listed.id);
  const nav = useNavigate();
  const from = (useLocation().state ?? {}) as Partial<Draft> & { position?: string };
  const phone = useMedia("(max-width: 899px)");
  const w = useWallet();
  const [chosen, setStep] = useState<Step>();
  const [drawn, setDraft] = useState<Draft>({ ...EMPTY, long: from.long ?? true, lev: from.lev ?? 20, cover: from.cover ?? false });
  /** What the phone's sheet shows; the desktop always shows the order or the picked position. */
  const [open, setOpen] = useState(from.cover ?? false);
  const [list, setList] = useState(false);
  const [what, setWhat] = useState(false);
  const [hours, setHours] = useState(false);
  const [picked, setPicked] = useState<bigint | undefined>(from.position ? BigInt(from.position) : undefined);
  const [exits, setExits] = useState<Exits>({ take: "", stop: "" });
  const [seen, setSeen] = useState<bigint>();
  const came = useRef(now());

  const desk = useDesk().data;
  const market = withRules(listed, desk);
  const quote = usePrice(market);
  const { price } = quote;
  const live = useMine(w.address).data;
  // An hourly candle hides a new trade's first moves. Until somebody picks a candle, the minutes show them, and they stay.
  const fresh = live?.some((p) => p.ticker === listed.id && p.state === TradeState.Open && now() - Number(p.opened) < 3600);
  const step = chosen ?? (fresh ? "1m" : "1h");
  useEffect(() => {
    if (fresh) setStep((s) => s ?? "1m");
  }, [fresh]);
  const candles = useCandles(market, step, quote);
  const clock = useNow(30_000);

  const mine = live ?? [];
  const past = usePast(w.address, live).data ?? [];
  const receipts = useReceipts(w.address, [...mine, ...past].map((p) => `${p.id}${p.state}${p.closing_bps}`).join());
  const acts = useActs();
  const owed = useOwed(w.address);
  const newKeys = useNewKeys().data;
  const rules = (id: string) => withRules(marketOf(id) ?? { id, max: 0, spreadBps: 0, toleranceBps: 30 }, desk);
  useHelper(mine, acts);
  const usdc = useHoldings(w.address).data?.usdc;
  const purse = usdc === undefined ? undefined : n7(usdc);

  // the first stake fits the wallet; from then on it is theirs
  const typed = useRef(false);
  const set = (d: Partial<Draft>) => {
    if (d.stake !== undefined) typed.current = true;
    setDraft((o) => ({ ...o, ...d }));
  };
  useEffect(() => {
    if (!typed.current && purse !== undefined && purse >= 1 && purse < Number(EMPTY.stake)) setDraft((o) => ({ ...o, stake: String(Math.floor(purse)) }));
  }, [purse]);

  // the position in the panel; it goes when it is over or belongs to another market
  const one = mine.find((p) => p.id === picked && p.ticker === market.id);
  /** What the phone's sheet showed is over: it goes down, so that the result can be read. */
  const over = !!live && picked !== undefined && !mine.some((p) => p.id === picked);
  useEffect(() => {
    if (over) setOpen(false);
  }, [over]);
  const chain = one && `${one.id}:${one.take}:${one.stop}`;
  useEffect(() => {
    if (one) setExits(exitsOf(one));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chain]);
  const pick = (p?: TradePosition) => {
    acts.clear();
    setPicked(p?.id);
    if (p && p.ticker !== market.id) nav(tradePath(p.ticker), { state: { position: String(p.id) } });
    if (phone) setOpen(!!p);
  };
  const standing = useStanding(one ?? NOBODY, market);

  const draft = orderOf(drawn, market.max);
  const { lev } = draft;
  const p = orderPlan(market, Number(draft.stake) || 0, lev, draft.long, openAt(quote, draft.long), Number(draft.limit));
  const levels = useMemo<Level[]>(() => {
    const at = (v: string | bigint) => (typeof v === "bigint" ? px(v) : Number(v));
    const own = one
      ? { long: one.long, liq: standing?.liq, away: standing?.away, entry: at(one.entry), limit: one.entry || !one.until ? 0 : at(one.limit), ...exits, move: (k: "take" | "stop") => (v: number) => setExits((e) => ({ ...e, [k]: cents(v) })) }
      : { long: draft.long, liq: p.liq, away: p.away, entry: 0, limit: Number(draft.limit), take: draft.take, stop: draft.stop, move: (k: "take" | "stop") => (v: number) => set({ [k]: cents(v) }) };
    const out: Level[] = [];
    if (own.entry) out.push({ key: "entry", price: own.entry, long: own.long, label: "Opened", more: standing && <b className={`num tline-gain ${standing.result >= 0 ? "up" : "down"}`}>{signedUsd(standing.result)}</b> });
    if (own.liq && own.liq > 0) out.push({ key: "liq", price: own.liq, away: own.away, long: own.long, label: "Liquidated" });
    if (own.limit) out.push({ key: "limit", price: own.limit, long: own.long, label: "Limit", move: one ? undefined : (v) => set({ limit: cents(v) }) });
    if (Number(own.take)) out.push({ key: "take", price: Number(own.take), long: own.long, label: "Take profit", move: own.move("take") });
    if (Number(own.stop)) out.push({ key: "stop", price: Number(own.stop), long: own.long, label: "Stop loss", move: own.move("stop") });
    return out;
  }, [one, standing?.liq, standing?.away, standing?.result, exits, drawn, p.liq, p.away]);

  useEffect(() => {
    document.title = price ? `${priceStr(price)} ${a.label} · Mochlos` : `Trade ${a.label} · Mochlos`;
    return () => void (document.title = "Mochlos");
  }, [price, a.label]);

  const place = exchangeOf(market.id);
  const rest = exchangeHours(clock);
  const shut = rest === "closed" ? `${place} is closed.` : "Extended hours.";
  const days = daysGone(market.id, draft.long, lev);
  const owes = <Owed usdc={owed.data} acts={acts} done={owed.reload} />;
  const receipt = (x?: TradePosition) => x && receipts?.get(String(x.id));
  const last = past[0];
  const ended = last && Number(last.ended) > came.current && last.id !== seen && last.why !== TradeWhy.Cancelled ? last : undefined;
  const Ticket = draft.cover ? CoverTicket : TradeTicket;
  const panel = one ? (
    <PositionPanel p={one} market={market} price={price} acts={acts} exits={exits} setExits={setExits} usdc={purse} receipt={receipt(one)} phone={phone} shut={() => pick()} />
  ) : (
    <Ticket
      market={market}
      quote={quote}
      draft={draft}
      p={p}
      set={set}
      desk={desk}
      usdc={purse}
      acts={acts}
      explain={() => setWhat(true)}
      sent={(id) => {
        setPicked(id);
        setOpen(false);
      }}
      phone={phone} />
  );
  /** On the phone the order takes the whole screen, without the site's bar, so that the chart stays big. */
  const alone = phone && open && !over;
  const strip = one ?? mine.filter((x) => x.ticker === market.id).at(-1) ?? mine.at(-1);
  const table = (mine.length > 0 || past.length > 0) && <Positions key={w.address} mine={mine} past={past} receipts={receipts} on={one?.id} pick={(x) => pick(x.id === one?.id && !phone ? undefined : x)} acts={acts} markets={rules} />;

  return (
    <>
    <div className={`trade ${open ? "is-ordering" : ""}`}>
      <div className="trade-top">
        <h1 tabIndex={-1}>
          <TapButton type="button" className="trade-name" onClick={() => setList(true)} aria-label={`${a.label}, ${a.name}. Change market`}>
            <AssetLogo id={a.id} size={44} />
            <b>{a.label}</b>
            <IconChevron size={20} />
          </TapButton>
          {!phone && (
            <span className="trade-name">
              <AssetLogo id={a.id} size={44} />
              <b>{a.label}</b>
              <i>{a.name}</i>
            </span>
          )}
        </h1>
        {quote.pausedSince !== undefined ? (
          <p className="trade-price is-paused" role="status">
            Paused: share count changed
            <time dateTime={new Date(quote.pausedSince * 1000).toISOString()}>{utc(quote.pausedSince * 1000)}</time>
          </p>
        ) : (
          <p className={`trade-price${quote.sharePrice ? " is-scaled" : ""}`}>
            <strong className="num">{price ? priceStr(price) : quote.error ? <span role="status">No price now</span> : <Shimmer w={150} h={36} />}</strong>
            {quote.sharePrice ? <span>Continuous above · {priceStr(quote.sharePrice)} per share</span> : quote.day !== undefined && <span className={`num ${trend(quote.day)}`}>{signedPct(quote.day)} · 24h</span>}
          </p>
        )}
        {(alone || !!newKeys || rest !== "open") && (
          <p className="trade-closed">
            {alone && <span>Testnet</span>}
            {newKeys ? (
              <Link to="/docs#prices">New signers {utc(newKeys * 1000).slice(0, 5)}</Link>
            ) : (
              rest !== "open" && (
                <TapButton type="button" onClick={() => setHours(true)}>
                  <span>{shut}</span>{" "}
                  <span>
                    {price && !desk?.pool.stopped && <b>Open here.</b>} <i aria-hidden="true">?</i>
                  </span>
                </TapButton>
              )
            )}
          </p>
        )}
        <nav className="trade-pick" aria-label="Markets">
          {TRADE_MARKETS.map((m) => (
            <TapLink key={m.id} to={tradePath(m.id)} className={m.id === market.id ? "on" : ""} aria-current={m.id === market.id ? "page" : undefined}>
              {m.id === market.id && <Indicator group="trade-pick" />}
              <AssetLogo id={m.id} size={26} />
              {assetInfo(m.id).label}
            </TapLink>
          ))}
        </nav>
      </div>

      <div className="trade-main">
      <section className="trade-chart" aria-label={`${a.label} price`}>
        <TradeChart candles={candles} price={price} step={step} levels={levels} label={`${a.label} candles, now ${price ? priceStr(price) : "reading"}`} />
        <Segmented label="Candle" value={step} onChange={setStep} options={STEPS.map((x) => ({ value: x, label: `${x === "1d" ? "1D" : x}${step === x ? " · " + sourceOf(x) : ""}` }))} />
      </section>

      {!phone && (
        <>
          {owes}
          <Ended p={ended} receipt={receipt(ended)} shut={() => setSeen(ended?.id)} />
          {table}
        </>
      )}
      </div>

      {phone ? (
        alone ? (
          <section className="trade-side is-sheet" aria-label={one ? "Position" : "Order"}>
            {!one && (
              <TapButton type="button" className="icon-btn trade-shut" onClick={() => setOpen(false)} aria-label="Close">
                <IconClose size={20} />
              </TapButton>
            )}
            {panel}
          </section>
        ) : (
          <div className="trade-dock">
            {owes}
            <Ended p={ended} receipt={receipt(ended)} shut={() => setSeen(ended?.id)} />
            {strip && <Strip p={strip} market={rules(strip.ticker)} pick={() => pick(strip)} acts={acts} />}
            {(["Long", "Short", "Cover"] as const).map((way) => (
              <Btn
                key={way}
                size="lg"
                full
                variant={way === "Long" ? "primary" : "ghost"}
                onClick={() => {
                  setPicked(undefined);
                  set(way === "Cover" ? { cover: true } : { long: way === "Long", cover: false });
                  setOpen(true);
                }}
              >
                {way}
              </Btn>
            ))}
          </div>
        )
      ) : (
        <aside className="trade-side" aria-label={one ? "Position" : "Order"}>
          {panel}
        </aside>
      )}
    </div>
      {phone && !alone && table}
      <p className="trade-src">
        {priceSource(a)} <Link to="/prices">Check prices</Link> · Candles · {sourceOf(step)}. <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">Chart by TradingView</a>
      </p>

      <Sheet open={list} onClose={() => setList(false)} title="Markets">
        <div className="trade-list">
          {TRADE_MARKETS.map((m) => (
            <TapButton
              key={m.id}
              type="button"
              onClick={() => {
                setList(false);
                nav(tradePath(m.id));
              }}
            >
              <AssetLogo id={m.id} size={40} />
              <b>{assetInfo(m.id).label}</b>
              <span>{assetInfo(m.id).name}</span>
              {rules(m.id).read && <i className="num">{rules(m.id).max}×</i>}
            </TapButton>
          ))}
        </div>
      </Sheet>
      <Sheet open={hours} onClose={() => setHours(false)} title={shut.replace(".", "")}>
        <div className="trade-what">
          <p>
            This is the price of {a.ticker}x, a token that tracks {a.label}. It trades day and night.
          </p>
          <p>Kraken, Gate and Raydium each have one. We sign the middle, so today you trust us for it.</p>
          <p>Fewer people trade now. The price can stray from {place}.</p>
          <p>
            {place} opens for the day <b className="num">{BELL.format(nextBell(clock))}</b>, your time. The price can jump then, and liquidate you.
          </p>
          <p>
            <Link to="/docs#prices" className="text-link">
              Where prices come from
            </Link>
          </p>
        </div>
      </Sheet>
      <Sheet open={what} onClose={() => setWhat(false)} title={`What ${lev}× means`}>
        <div className="trade-what">
          <p>
            When {a.label} moves 1%, your stake moves {lev}%.
          </p>
          <p>
            Liquidation starts around {awayStr(p.away)} against you. Two ticks must cross that line. You get what remains after fees.
          </p>
          <p>A jump can take the whole stake.</p>
          {days !== undefined && (
            <p>
              We replayed 365 midnights through Dec 24, 2026. This {draft.long ? "long" : "short"} was liquidated {days === 1 ? "once" : `${days} times`}.
            </p>
          )}
          {draft.cover && <p>Matched with your shares: both fees and a day's holding are in the table.</p>}
          <p>The most this one can win is {money(p.maxWin)}.</p>
          {quote.said && quote.said.low !== quote.said.high && <p>Two exchanges agree on {a.label} now. You open and close at worse prices.</p>}
          {draft.limit ? (
            <p>The price must meet your limit. The next tick must still qualify.</p>
          ) : (
            <p>It opens at the next price. Over {SLIP * 100}% worse? Your stake comes back.</p>
          )}
        </div>
      </Sheet>
    </>
  );
}

const BELL = new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" });
/** Stands in where no position is picked. */
const NOBODY = { state: TradeState.Closed, ticker: "" } as TradePosition;
