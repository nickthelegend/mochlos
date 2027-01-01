/** The trading desk: chart, book, order, positions. On a phone the same parts, one under the other, and the order in a sheet. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { TradeState, type TradePosition } from "@mochlos/sdk";
import { AccountPanel } from "../desk/AccountPanel";
import { IntervalBar, PriceChart, type Level } from "../desk/Chart";
import { exitsOf, Manage, type ExitPrices } from "../desk/Manage";
import { MarketDropdown } from "../desk/MarketDropdown";
import { OrderBook, TradesList } from "../desk/OrderBook";
import { bare, useStanding, Who } from "../desk/position";
import { Records } from "../desk/Records";
import { PriceNow, statsOf, SymbolBar } from "../desk/SymbolBar";
import { Ticket } from "../desk/Ticket";
import { useTrading } from "../desk/useTrading";
import { candlesOf, SECONDS, signed, useCandles, type Step } from "../lib/candles";
import { useBoard } from "../lib/board";
import { useNewKeys } from "../lib/desk";
import { EMPTY, orderOf, type Draft } from "../lib/draft";
import { priceStr, px, signedUsd, utc } from "../lib/format";
import { listing } from "../lib/listing";
import { sourcesOf, tradedOn } from "../lib/sources";
import { useMedia, useNow } from "../lib/motion";
import { openAt, usePrice, type Quote } from "../lib/ticks";
import { awayStr, daysGone, exchangeHours, nextBell, orderPlan, SLIP, tradePath } from "../lib/trade";
import { usd } from "../lib/format";
import { Dialog } from "../ui/Dialog";
import { Tabs } from "../ui/kit";
import { Lost } from "../ui/Lost";

const LAST = "mochlos:market";
/** The candle the visitor picked last; an hour at first, which has a full chart on a holiday too. */
const STEP = "mochlos:candle";
const savedStep = () => {
  const s = localStorage.getItem(STEP);
  return s && s in SECONDS ? (s as Step) : "1h";
};
export default function Trade() {
  const { ticker } = useParams();
  const t = useTrading();
  const last = localStorage.getItem(LAST);
  const id = (ticker ?? last ?? "SPY").toUpperCase();
  // the list is the contract's: only its answer can say that a market doesn't exist
  if (t.markets && !t.markets.some((m) => m.id === id)) return <Lost title="No such market." to={tradePath(t.markets[0]?.id ?? "SPY")} action={`Trade ${t.markets[0]?.id ?? "SPY"}`} />;
  return <Desk id={id} t={t} />;
}

const cents = (v: number) => v.toFixed(2);
type View = "chart" | "book" | "trades";
const VIEWS: { id: View; label: string }[] = [
  { id: "chart", label: "Chart" },
  { id: "book", label: "Book" },
  { id: "trades", label: "Trades" },
];
/** An order book is not ours: it carries the name of the exchange it comes from. */
const named = (id: string) => VIEWS.map((v) => (v.id === "book" ? { ...v, label: `${sourcesOf(id).book} book` } : v));

function Desk({ id, t }: { id: string; t: ReturnType<typeof useTrading> }) {
  const nav = useNavigate();
  const from = (useLocation().state ?? {}) as Partial<Draft> & { position?: string };
  const phone = useMedia("(max-width: 1023px)");
  const slim = useMedia("(max-width: 1279px)");
  const { desk, mine, purse, acts } = t;
  const [step, setChosen] = useState<Step>(savedStep);
  const setStep = (s: Step) => {
    localStorage.setItem(STEP, s);
    setChosen(s);
  };
  const [drawn, setDraft] = useState<Draft>({ ...EMPTY, long: from.long ?? true, lev: from.lev ?? EMPTY.lev, cover: from.cover ?? false });
  /** What the phone's sheet shows; a wide window always shows the order or the picked position. */
  const [open, setOpen] = useState(from.cover ?? false);
  const [what, setWhat] = useState(false);
  const [hours, setHours] = useState(false);
  const [view, setView] = useState<View>("chart");
  const [side, setSide] = useState<"book" | "trades">("book");
  const [picked, setPicked] = useState<bigint | undefined>(from.position ? BigInt(from.position) : undefined);
  const [exits, setExits] = useState<ExitPrices>({ take: "", stop: "" });

  useEffect(() => localStorage.setItem(LAST, id), [id]);
  const market = t.rules(id);
  const quote = usePrice(market);
  const { price } = quote;
  const row = useBoard().find((r) => r.id === id) ?? { id, market, about: listing(id), price };
  const candles = useCandles(market, step, quote);
  const clock = useNow(30_000);
  const newKeys = useNewKeys().data;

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
  const one = mine?.find((p) => p.id === picked && p.ticker === id);
  /** What the phone's sheet showed is over: it goes down, so that the result can be read. */
  const over = !!mine && picked !== undefined && !mine.some((p) => p.id === picked);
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
    if (p && p.ticker !== id) nav(tradePath(p.ticker), { state: { position: String(p.id) } });
    if (phone) setOpen(!!p);
  };
  const order = (long: boolean) => {
    setPicked(undefined);
    set({ long, cover: false });
    if (phone) setOpen(true);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]") || (e.target as HTMLElement).closest?.("input,textarea,[contenteditable]")) return;
      const k = e.key.toLowerCase();
      if (k !== "l" && k !== "s") return;
      e.preventDefault();
      order(k === "l");
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone]);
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
    if (own.entry) out.push({ key: "entry", price: own.entry, long: own.long, label: "Entry", more: standing && <b className={`num ml-2 ${standing.result >= 0 ? "text-buy" : "text-sell"}`}>{signedUsd(standing.result)}</b> });
    if (own.liq && own.liq > 0) out.push({ key: "liq", price: own.liq, away: own.away, long: own.long, label: "Liquidation" });
    if (own.limit) out.push({ key: "limit", price: own.limit, long: own.long, label: "Limit", move: one ? undefined : (v) => set({ limit: cents(v) }) });
    if (Number(own.take)) out.push({ key: "take", price: Number(own.take), long: own.long, label: "Take profit", move: own.move("take") });
    if (Number(own.stop)) out.push({ key: "stop", price: Number(own.stop), long: own.long, label: "Stop loss", move: own.move("stop") });
    return out;
  }, [one, standing?.liq, standing?.away, standing?.result, exits, drawn, p.liq, p.away]);

  useEffect(() => {
    document.title = price ? `${priceStr(price)} ${id} · Mochlos` : `Trade ${id} · Mochlos`;
    return () => void (document.title = "Mochlos");
  }, [price, id]);

  const rest = exchangeHours(clock);
  const trades = !!price && !desk?.stopped;
  const shut = rest === "closed" ? "US market closed" : "US market: extended hours";
  const note: ReactNode = newKeys ? (
    <Link to="/docs#prices" className="text-[13px] text-warn hover:underline">
      New signers {utc(newKeys * 1000).slice(0, 5)}
    </Link>
  ) : rest !== "open" && !listing(id).spot ? (
    <button type="button" onClick={() => setHours(true)} className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full bg-raised px-3.5 text-[13px] text-t2 hover:text-t1 max-lg:h-11">
      {shut}
      {trades ? (
        <>
          <span className="text-t4">·</span>
          <b className="font-medium text-buy">trades here 24/7</b>
        </>
      ) : null}
    </button>
  ) : null;

  const receipt = (x?: TradePosition) => x && t.receipts?.get(String(x.id));
  const shared = { market, acts, usdc: purse };
  const manage = one && <Manage {...shared} p={one} price={price} exits={exits} setExits={setExits} receipt={receipt(one)} shut={() => pick()} className={phone ? "" : "flex-1"} bare={phone} />;
  const form = (
    <Ticket
      {...shared}
      quote={quote}
      draft={draft}
      p={p}
      set={set}
      desk={desk}
      explain={() => setWhat(true)}
      sent={(n) => {
        setPicked(n);
        setOpen(false);
      }}
      className={phone ? "" : "flex-1"}
    />
  );
  const records = (className: string) => (
    <Records
      market={id}
      mine={t.mine}
      past={t.past}
      receipts={t.receipts}
      on={one?.id}
      pick={(x) => pick(x.id === one?.id && !phone ? undefined : x)}
      acts={acts}
      rules={t.rules}
      owed={t.owed}
      ended={t.ended}
      seen={t.seen}
      phone={phone}
      className={className}
    />
  );
  const chart = (className: string) => <PriceChart candles={candles} price={price} step={step} levels={levels} label={`${id} candles, now ${price ? priceStr(price) : "reading"}`} className={className} />;

  return (
    <div className="ui">
      <h1 className="sr-only" tabIndex={-1}>
        Trade {id}, {listing(id).name}
      </h1>
      {phone ? (
        <div className="flex flex-col gap-1 px-1 pb-[112px]">
          <section className="overflow-hidden rounded-panel bg-panel" aria-label="Market">
            <div className="flex h-16 items-center justify-between px-4">
              <MarketDropdown id={id} />
              <PriceNow row={row} quote={quote} />
            </div>
            <dl className="grid grid-cols-3 gap-2 px-4 pb-3">
              {statsOf(row)
                .slice(0, 3)
                .map((s) => (
                  <div key={s.k} className="last:text-right">
                    <dt className="text-[13px] leading-[18px] text-t3">{s.k}</dt>
                    <dd className="num truncate text-[14px] leading-5 text-t1">{s.v}</dd>
                  </div>
                ))}
            </dl>
            {note ? <div className="px-4 pb-3">{note}</div> : null}
            <Tabs label="Chart views" variant="block" className="h-12 border-y border-line" tabs={named(id)} value={view} onChange={setView} />
            {view === "chart" ? (
              <>
                {chart("h-[280px]")}
                <div className="flex justify-center border-t border-line">
                  <IntervalBar value={step} onChange={setStep} />
                </div>
              </>
            ) : view === "book" ? (
              <OrderBook id={id} rows={6} />
            ) : (
              <div className="flex h-[324px] flex-col">
                <TradesList id={id} />
              </div>
            )}
          </section>
          {records("")}
          <AccountPanel id={id} mine={mine} rules={t.rules} />
          <div className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-2 gap-2 bg-page px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-5 before:bg-gradient-to-t before:from-page before:to-transparent">
            {[true, false].map((l) => (
              <button key={String(l)} type="button" onClick={() => order(l)} className={`h-[52px] rounded-[14px] text-[16px] font-semibold text-ink active:scale-[.985] ${l ? "bg-buy" : "bg-sell"}`}>
                {l ? "Long" : "Short"}
              </button>
            ))}
          </div>
          <Dialog open={open && !over} onClose={() => setOpen(false)} label={one ? "Position" : "Order"} title={one ? <Who p={one} /> : <OrderTitle id={id} quote={quote} />}>
            {manage ?? form}
          </Dialog>
        </div>
      ) : (
        <div className="grid h-[calc(100dvh-88px)] min-h-[632px] grid-cols-[minmax(0,1fr)_340px] grid-rows-[64px_minmax(0,1fr)_minmax(200px,31%)] gap-1 px-1 pb-1 xl:grid-cols-[minmax(0,1fr)_256px_340px]">
          <div className="min-w-0 xl:col-span-2">
            <SymbolBar row={row} quote={quote} note={note} />
          </div>
          <div className="row-span-3 flex min-h-0 flex-col gap-1">
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-panel bg-panel">{manage ?? form}</div>
            <AccountPanel id={id} mine={mine} rules={t.rules} />
          </div>
          <section aria-label="Chart" className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-panel bg-panel">
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-2">
              <IntervalBar value={step} onChange={setStep} />
              {slim ? <Tabs label="Chart views" tabs={named(id)} value={view} onChange={setView} /> : <span className="pr-3 text-[13px] text-t3">{signed(step) ? "Mochlos price" : tradedOn(id, candlesOf(id))}</span>}
            </div>
            {!slim || view === "chart" ? chart("flex-1") : view === "book" ? <OrderBook id={id} /> : <TradesList id={id} />}
          </section>
          {slim ? null : (
            <section aria-label="Order book" className="flex min-h-0 flex-col overflow-hidden rounded-panel bg-panel">
              <Tabs label="Book" variant="block" className="h-11 shrink-0 border-b border-line" tabs={named(id).slice(1) as { id: "book" | "trades"; label: string }[]} value={side} onChange={setSide} />
              {side === "book" ? <OrderBook id={id} /> : <TradesList id={id} />}
            </section>
          )}
          {records("min-w-0 xl:col-span-2")}
        </div>
      )}

      <Dialog open={hours} onClose={() => setHours(false)} label={shut}>
        <div className="flex flex-col gap-3 px-5 pb-6 pt-1 text-[15px] leading-6 text-t2">
          <p>
            The price here follows {id} on {sourcesOf(id).names}. They trade day and night.
          </p>
          <p>
            The US market opens <b className="num font-medium text-t1">{BELL.format(nextBell(clock))}</b>, your time. The price can jump then, and liquidate you.
          </p>
          <Link to="/docs#prices" className="font-medium text-accent">
            Where prices come from
          </Link>
        </div>
      </Dialog>
      <Dialog open={what} onClose={() => setWhat(false)} label={`What ${lev}x means`}>
        <What id={id} lev={lev} long={draft.long} limit={!!draft.limit} away={p.away} maxWin={p.maxWin} quote={quote} />
      </Dialog>
    </div>
  );
}

const OrderTitle = ({ id, quote }: { id: string; quote: Quote }) => (
  <>
    {id} <span className="num text-t3">{quote.price ? bare(quote.price) : ""}</span>
  </>
);

function What({ id, lev, long, limit, away, maxWin, quote }: { id: string; lev: number; long: boolean; limit: boolean; away: number; maxWin: number; quote: Quote }) {
  const days = daysGone(id, long, lev);
  const rows: [ReactNode, ReactNode][] = [
    [`${id} moves 1%`, <>Your money moves {lev}%</>],
    [`${id} moves ${awayStr(away)} against you`, <span className="text-sell">Liquidation</span>],
    ["Most this one can win", <span className="text-buy">{usd(maxWin)}</span>],
  ];
  if (days !== undefined) rows.push([`Opened on each of 365 days to Dec 24, 2026`, `${days} liquidated`]);
  return (
    <div className="flex flex-col gap-4 px-5 pb-6 pt-1">
      <dl className="num flex flex-col text-[15px] leading-6">
        {rows.map(([k, v], i) => (
          <div key={i} className="flex items-center justify-between gap-4 border-t border-line/60 py-2.5 first:border-0">
            <dt className="text-t2">{k}</dt>
            <dd className="shrink-0 text-right font-medium text-t1">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[14px] leading-5 text-t3">
        A jump can take all you put in.{" "}
        {limit ? "Your limit must still hold at the next price." : `It opens at the next price. If that is over ${SLIP * 100}% worse, your money comes back.`}
        {quote.said && quote.said.low !== quote.said.high ? ` Two exchanges differ on ${id} now, and you get the worse one.` : ""}
      </p>
    </div>
  );
}

const BELL = new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" });
/** Stands in where no position is picked. */
const NOBODY = { state: TradeState.Closed, ticker: "" } as TradePosition;
