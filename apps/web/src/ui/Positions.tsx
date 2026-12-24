/** What a trader has open: the money first, then how far the liquidation price is, and the way out. */
import { useState, type ReactNode } from "react";
import { assetInfo, TradeState, TradeWhy, type TradePosition } from "@mochlos/sdk";
import { doIt, leftUndone, levOf, sideOf, standing, WHY, type Acts, type Receipt, type Standing } from "../lib/desk";
import { ago, n7, priceStr, px, signedPct, signedUsd, usd } from "../lib/format";
import { useNow } from "../lib/motion";
import { usePrice } from "../lib/ticks";
import { awayStr, type Market } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { AnimatePresence, Enter, TapButton } from "../motion/kit";
import { AssetLogo } from "./FundPlate";
import { IconClose } from "./icons";
import { Btn, Segmented, TxLink } from "./primitives";

export const PARTS = [2500, 5000, 10_000];
export const closeKey = (p: TradePosition) => `close:${p.id}`;
const tone = (v: number) => (v > 0 ? "up" : v < 0 ? "down" : "");

/** A position at the price of now; undefined while it isn't open or there is no price. */
export function useStanding(p: TradePosition, m: Market): Standing | undefined {
  const { said } = usePrice(m);
  useNow(10_000); // the hours cost a little
  return p.state === TradeState.Open && said ? standing(p, said) : undefined;
}

export function Who({ p }: { p: TradePosition }) {
  const a = assetInfo(p.ticker);
  return (
    <span className="pos-who">
      <AssetLogo id={a.id} size={36} />
      <span>
        <b>{a.label}</b>
        <i className={p.long ? "is-long" : "is-short"}>
          {sideOf(p)} {levOf(p)}
        </i>
      </span>
    </span>
  );
}

/** What it would bring now, against everything put in. */
export function Result({ s }: { s?: Standing }) {
  if (!s) return <span className="pos-gain is-wait">No price now</span>;
  return (
    <span className={`pos-gain num ${tone(s.result)}`}>
      <b>{signedUsd(s.result)}</b> {signedPct(s.part, 1)}
    </span>
  );
}

/** How much of the way from the opening price to the liquidation price is left. */
export function Distance({ s }: { s: Standing }) {
  return (
    <span className="pos-far">
      <span className="num">
        {priceStr(s.liq)} <i>{awayStr(s.away)} away</i>
      </span>
      <span className="pos-bar" aria-hidden="true">
        <i style={{ transform: `scaleX(${s.health})` }} className={s.health < 0.3 ? "is-near" : ""} />
      </span>
    </span>
  );
}

/** An order on its way in or out, in a few words, and the help it may need. */
export function Doing({ p, acts }: { p: TradePosition; acts: Acts }) {
  const w = useWallet();
  useNow(1_000);
  const key = `help:${p.id}`;
  if (acts.busy === key) return <span className="pos-doing">Bringing the price…</span>;
  const job = leftUndone(p);
  if (job && !w.isBurner)
    return (
      <span className="pos-doing">
        <TapButton type="button" className="link-btn" onClick={() => void acts.run(key, (t, me) => doIt(t, p, job, me))}>
          {job.do === "cancel" || job.do === "refund" ? "Get the stake back" : job.do === "ask again" ? "Ask again" : "Fill it now"}
        </TapButton>
      </span>
    );
  const text = p.state === TradeState.Resting ? `Waits for ${priceStr(px(p.limit))}` : p.closing_bps ? "Closing at the next price" : "Filling at the next price";
  return (
    <span className={`pos-doing ${p.state === TradeState.Resting ? "" : "is-live"}`} role="status">
      {text}
    </span>
  );
}

/** Close, then how much of it: two taps, so none goes off by accident. */
export function CloseBtn({ p, acts }: { p: TradePosition; acts: Acts }) {
  const [ask, setAsk] = useState(false);
  const key = closeKey(p);
  if (p.state === TradeState.Resting)
    return (
      <Btn size="sm" variant="ghost" disabled={!!acts.busy} onClick={() => void acts.run(key, (t) => t.cancel(p.id))}>
        {acts.busy === key ? "Cancelling…" : "Cancel"}
      </Btn>
    );
  if (p.state !== TradeState.Open || p.closing_bps) return null;
  if (acts.busy === key) return <span className="pos-doing is-live">Sending…</span>;
  if (!ask)
    return (
      <Btn size="sm" variant="ghost" onClick={() => setAsk(true)}>
        Close
      </Btn>
    );
  return (
    <Enter as="span" className="pos-parts" role="group" aria-label="How much to close">
      {PARTS.map((part) => (
        <TapButton
          key={part}
          type="button"
          disabled={!!acts.busy}
          onClick={() => {
            setAsk(false);
            void acts.run(key, (t) => t.close(p.id, part));
          }}
        >
          {part / 100}%
        </TapButton>
      ))}
      <TapButton type="button" className="pos-not" onClick={() => setAsk(false)} aria-label="Keep it">
        <IconClose size={16} />
      </TapButton>
    </Enter>
  );
}

function Row({ p, market, on, pick, acts, receipt }: { p: TradePosition; market: Market; on: boolean; pick: () => void; acts: Acts; receipt?: Receipt }) {
  const s = useStanding(p, market);
  const open = p.state === TradeState.Open;
  const err = acts.error && [closeKey(p), `help:${p.id}`].includes(acts.error.key) ? acts.error.text : undefined;
  return (
    <div className={`pos-row ${on ? "on" : ""}`} role="row">
      <span role="cell">
        <TapButton type="button" className="pos-pick" aria-pressed={on} onClick={pick} aria-label={`${sideOf(p)} ${p.ticker}, show on the chart`}>
          <Who p={p} />
        </TapButton>
      </span>
      {open && !p.closing_bps ? (
        <span role="cell">
          <Result s={s} />
        </span>
      ) : (
        <span role="cell" className="is-wide">
          <Doing p={p} acts={acts} />
        </span>
      )}
      {open && !p.closing_bps && (
        <>
          <span role="cell" className="num pos-entry">
            {priceStr(px(p.entry))} {receipt?.open && <TxLink hash={receipt.open}> </TxLink>}
          </span>
          <span role="cell">{s && <Distance s={s} />}</span>
        </>
      )}
      <span role="cell" className="num pos-exits">
        {p.take > 0n && <i className="is-take">{priceStr(px(p.take))}</i>}
        {p.stop > 0n && <i className="is-stop">{priceStr(px(p.stop))}</i>}
      </span>
      <span role="cell" className="pos-act">
        <CloseBtn p={p} acts={acts} />
      </span>
      {err && (
        <p className="pos-err" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

/** What came back, against what went in. */
export const outcome = (p: TradePosition) => n7(p.paid) - n7(p.put);
export const whyOver = (p: TradePosition) => (p.state === TradeState.Back && p.why !== TradeWhy.Cancelled ? `Given back: ${WHY[p.why].toLowerCase()}` : WHY[p.why]);

function PastRow({ p, receipt }: { p: TradePosition; receipt?: Receipt }) {
  const now = useNow(30_000);
  const back = p.state === TradeState.Back;
  return (
    <div className="pos-row is-past" role="row">
      <span role="cell">
        <Who p={p} />
      </span>
      <span role="cell">{back ? <span className="pos-gain is-wait num">{usd(n7(p.paid))} back</span> : <Result s={{ result: outcome(p), part: outcome(p) / n7(p.put) } as Standing} />}</span>
      <span role="cell" className="num pos-entry">
        {p.entry ? `${priceStr(px(p.entry))} → ${priceStr(px(p.exit))}` : ""}
      </span>
      <span role="cell" className={p.state === TradeState.Liquidated ? "is-liq" : ""}>
        {whyOver(p)}
      </span>
      <span role="cell" className="pos-when">
        {ago(Number(p.ended) * 1000, now)} {receipt?.end && <TxLink hash={receipt.end}>receipt</TxLink>}
      </span>
    </div>
  );
}

type Tab = "open" | "past";
export function Positions({ mine, past, receipts, on, pick, acts, markets, start = "open" }: { mine: TradePosition[]; past: TradePosition[]; receipts?: Map<string, Receipt>; on?: bigint; pick: (p: TradePosition) => void; acts: Acts; markets: (id: string) => Market; start?: Tab }) {
  const [tab, setTab] = useState<Tab>(start);
  const [shut, setShut] = useState(false);
  const shown = tab === "open" ? mine : past;
  return (
    <section className={`pos ${shut || !shown.length ? "is-shut" : ""}`} aria-label="Your positions">
      <div className="pos-top">
        <Segmented
          label="Positions"
          value={tab}
          onChange={(t) => {
            // the same tab again folds the list away and gives the chart its room
            setShut(t === tab && !shut);
            setTab(t);
          }}
          options={[
            { value: "open", label: "Positions", count: mine.length },
            { value: "past", label: "History", count: past.length },
          ]}
        />
        {!shut && shown.length > 0 && tab === "open" && (
          <div className="pos-heads" aria-hidden="true">
            <span>Result</span>
            <span>Opened</span>
            <span>Liquidated at</span>
            <span>Exits</span>
          </div>
        )}
      </div>
      {!shut && shown.length > 0 && (
        <div className="pos-list" role="table" aria-label={tab === "open" ? "Open positions" : "History"}>
          {tab === "open"
            ? [...mine].reverse().map((p) => <Row key={String(p.id)} p={p} market={markets(p.ticker)} on={p.id === on} pick={() => pick(p)} acts={acts} receipt={receipts?.get(String(p.id))} />)
            : past.map((p) => <PastRow key={String(p.id)} p={p} receipt={receipts?.get(String(p.id))} />)}
        </div>
      )}
    </section>
  );
}

/** How the last one ended, until somebody has seen it. */
/** Paid out when the account couldn't take it. It waits here until it is fetched. */
export function Owed({ usdc, acts, done }: { usdc?: number; acts: Acts; done: () => void }) {
  if (!usdc) return null;
  const err = acts.error?.key === "claim" ? acts.error.text : undefined;
  return (
    <div className="pos-end" role="status">
      <p>
        <b>{usd(usdc)} waits for you</b>
        <span>{err ?? "Your account couldn't take it"}</span>
      </p>
      <Btn size="sm" disabled={acts.busy === "claim"} onClick={() => void acts.run("claim", (t, me) => t.claim(me)).then(done)}>
        Get it
      </Btn>
    </div>
  );
}

export function Ended({ p, receipt, shut }: { p?: TradePosition; receipt?: Receipt; shut: () => void }) {
  const result = p ? outcome(p) : 0;
  return (
    <AnimatePresence>
      {p && (
        <Enter as="div" key={String(p.id)} className={`pos-end ${p.state === TradeState.Liquidated ? "is-liq" : ""}`} role="status">
          <AssetLogo id={assetInfo(p.ticker).id} size={36} />
          <p>
            <b>{whyOver(p)}</b>
            <span className="num">
              {p.state === TradeState.Back ? `${usd(n7(p.paid))} back` : `${usd(n7(p.paid))} back, ${signedUsd(result)}`}
            </span>
          </p>
          {receipt?.end && <TxLink hash={receipt.end}>receipt</TxLink>}
          <TapButton type="button" className="icon-btn" onClick={shut} aria-label="Dismiss">
            <IconClose size={18} />
          </TapButton>
        </Enter>
      )}
    </AnimatePresence>
  );
}

/** Phone: one line over the two buttons. */
export function Strip({ p, market, pick, acts, more }: { p: TradePosition; market: Market; pick: () => void; acts: Acts; more?: ReactNode }) {
  const s = useStanding(p, market);
  return (
    <div className="pos-strip">
      <TapButton type="button" onClick={pick} aria-label={`${sideOf(p)} ${p.ticker}, manage`}>
        <Who p={p} />
        {p.state === TradeState.Open && !p.closing_bps ? <Result s={s} /> : <Doing p={p} acts={acts} />}
      </TapButton>
      {more}
    </div>
  );
}
