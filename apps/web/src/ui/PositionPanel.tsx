/** One position, in the place of the order: what it is worth, close it, move its exits, put more behind it. */
import { useEffect, useState } from "react";
import { TradeState, type TradePosition } from "@mochlos/sdk";
import type { Acts, Receipt, Standing } from "../lib/desk";
import { n7, priceStr, px, usd } from "../lib/format";
import { toPrice, toUsdc, wrongPrices, type Market } from "../lib/trade";
import { TapButton } from "../motion/kit";
import { IconChevron, IconClose } from "./icons";
import { closeKey, Distance, Doing, PARTS, Result, useStanding, Who } from "./Positions";
import { PriceBox } from "./PriceBox";
import { Btn, TxLink } from "./primitives";
import { LeverStage } from "./TradeTicket";

export interface Exits {
  take: string;
  stop: string;
}
/** Level when it opened. Losing, the position sinks and throws your end up: at 29 degrees it is gone. Winning, your end sinks. */
const lean = (s: Standing) => Math.round((s.health < 1 ? 29 * (1 - s.health) : -12 * Math.max(0, Math.min(1, s.part))) * 4) / 4;
const str = (v: bigint) => (v > 0n ? px(v).toFixed(2) : "");
export const exitsOf = (p: TradePosition): Exits => ({ take: str(p.take), stop: str(p.stop) });

export function PositionPanel({ p, market, price, acts, exits, setExits, usdc, receipt, phone, shut }: { p: TradePosition; market: Market; price?: number; acts: Acts; exits: Exits; setExits: (e: Exits) => void; usdc?: number; receipt?: Receipt; phone: boolean; shut: () => void }) {
  const s = useStanding(p, market);
  const [more, setMore] = useState("");
  const [fold, setFold] = useState(false);
  const was = exitsOf(p);
  const changed = exits.take !== was.take || exits.stop !== was.stop;
  const bad = changed && s ? wrongPrices({ long: p.long, limit: 0, take: Number(exits.take), stop: Number(exits.stop), price, liq: s.liq }) : undefined;
  const id = String(p.id);
  const open = p.state === TradeState.Open && !p.closing_bps;
  const add = Number(more) || 0;
  useEffect(() => (setMore(""), setFold(false)), [id]);
  const err = acts.error && acts.error.key.endsWith(`:${id}`) ? acts.error.text : undefined;
  const edit = (
    <>
      <div className="pboxes">
        <PriceBox id="pp-take" label="Take profit" value={exits.take} set={(take) => setExits({ ...exits, take })} />
        <PriceBox id="pp-stop" label="Stop loss" value={exits.stop} set={(stop) => setExits({ ...exits, stop })} bad={!!bad && !!exits.stop} />
        <Btn variant={changed && !bad ? "primary" : "quiet"} disabled={!changed || !!bad || !!acts.busy} onClick={() => void acts.run(`exits:${id}`, (t) => t.exits(p.id, toPrice(Number(exits.take) || 0), toPrice(Number(exits.stop) || 0)))}>
          {acts.busy === `exits:${id}` ? "Saving…" : "Save"}
        </Btn>
      </div>
      {bad && <p className="tt-why is-bad">{bad}</p>}
      <div className="pboxes is-add">
        <div className="pbox">
          <label htmlFor="pp-add">Add stake</label>
          <input id="pp-add" className="num" inputMode="decimal" autoComplete="off" placeholder="$0" value={more} onChange={(e) => /^\d{0,6}(\.\d{0,2})?$/.test(e.target.value) && setMore(e.target.value)} />
        </div>
        <Btn
          variant={add >= 1 ? "primary" : "quiet"}
          disabled={add < 1 || !!acts.busy || (usdc !== undefined && add > usdc)}
          onClick={() => void acts.run(`add:${id}`, (t) => t.add(p.id, toUsdc(add))).then((ok) => ok && setMore(""))}
        >
          {acts.busy === `add:${id}` ? "Adding…" : usdc !== undefined && add > usdc ? `You have ${usd(Math.floor(usdc * 100) / 100)}` : "Add"}
        </Btn>
      </div>
    </>
  );
  return (
    <div className="tt pp">
      <div className="pp-top">
        <Who p={p} />
        <TapButton type="button" className="icon-btn" onClick={shut} aria-label="Back to the order">
          <IconClose size={20} />
        </TapButton>
      </div>
      <div className="pp-now">{open ? <Result s={s} /> : <Doing p={p} acts={acts} />}</div>
      <dl className="tt-rows">
        <div>
          <dt>Stake</dt>
          <dd className="num">{usd(n7(p.put))}</dd>
        </div>
        {p.paid > 0n && (
          <div>
            <dt>Already back</dt>
            <dd className="num">{usd(n7(p.paid))}</dd>
          </div>
        )}
        {p.entry > 0n && (
          <div>
            <dt>Opened</dt>
            <dd className="num">
              {priceStr(px(p.entry))} {receipt?.open && <TxLink hash={receipt.open}>receipt</TxLink>}
            </dd>
          </div>
        )}
        {s && (
          <>
            <div className="is-line">
              <dt>Liquidated at</dt>
              <dd>
                <Distance s={s} />
              </dd>
            </div>
            <div>
              <dt>Back if closed now</dt>
              <dd className="num">{usd(s.left)}</dd>
            </div>
          </>
        )}
      </dl>
      {open &&
        (phone ? (
          // a line that was moved on the chart has to be saved: then it opens by itself
          <details className="tt-more" open={fold || changed} onToggle={(e) => setFold(e.currentTarget.open)}>
            <summary>
              Take profit, stop loss, add stake <IconChevron size={18} />
            </summary>
            {edit}
          </details>
        ) : (
          edit
        ))}
      {/* on the phone the chart gets this height */}
      {!phone && <LeverStage lev={p.leverage / 100} max={Math.max(market.max, p.leverage / 100)} stake={n7(p.put)} size={n7(p.size)} label={p.ticker} angle={s ? lean(s) : undefined} />}
      {err && (
        <p className="tt-why is-bad" role="alert">
          {err}
        </p>
      )}
      {open && (
        <div className="pp-close" role="group" aria-label="Close">
          {PARTS.map((part) => (
            <Btn key={part} size="lg" variant={part === 10_000 ? "primary" : "ghost"} disabled={!!acts.busy} onClick={() => void acts.run(closeKey(p), (t) => t.close(p.id, part))}>
              {part === 10_000 ? (acts.busy === closeKey(p) ? "Sending…" : "Close all") : `${part / 100}%`}
            </Btn>
          ))}
        </div>
      )}
      {p.state === TradeState.Resting && (
        <Btn size="lg" full variant="ghost" disabled={!!acts.busy} onClick={() => void acts.run(closeKey(p), (t) => t.cancel(p.id))}>
          {acts.busy === closeKey(p) ? "Cancelling…" : "Cancel the order"}
        </Btn>
      )}
    </div>
  );
}
