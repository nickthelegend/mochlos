/** One position in the place of the order: what it is worth, its exits, more behind it, and the way out. */
import { useEffect, useState } from "react";
import { TradeState, type TradePosition } from "@mochlos/sdk";
import type { Acts, Receipt as Tx } from "../lib/desk";
import { n7, px, signedPct, signedUsd, usd } from "../lib/format";
import { awayStr, toPrice, toUsdc, wrongPrices, type Market } from "../lib/trade";
import { Close } from "../ui/glyphs";
import { Bad, Fact, Field, INPUT, moneyText, Receipt } from "../ui/kit";
import { bare, closeKey, Doing, PARTS, sizeAsked, useStanding, Who } from "./position";

export interface ExitPrices {
  take: string;
  stop: string;
}
const str = (v: bigint) => (v > 0n ? px(v).toFixed(2) : "");
export const exitsOf = (p: TradePosition): ExitPrices => ({ take: str(p.take), stop: str(p.stop) });

export function Manage({ p, market, price, acts, exits, setExits, usdc, receipt, shut, className = "", bare: sheet = false }: { p: TradePosition; market: Market; price?: number; acts: Acts; exits: ExitPrices; setExits: (e: ExitPrices) => void; usdc?: number; receipt?: Tx; shut: () => void; className?: string; /** In a sheet, which has its own head. */ bare?: boolean }) {
  const s = useStanding(p, market);
  const [more, setMore] = useState("");
  const was = exitsOf(p);
  const changed = exits.take !== was.take || exits.stop !== was.stop;
  const wrong = changed && s ? wrongPrices({ long: p.long, take: Number(exits.take), stop: Number(exits.stop), price, liq: s.liq }) : undefined;
  const id = String(p.id);
  const open = p.state === TradeState.Open && !p.closing_bps;
  const resting = p.state === TradeState.Resting;
  const add = Number(more) || 0;
  const short = usdc !== undefined && add > usdc;
  useEffect(() => setMore(""), [id]);
  const err = acts.error && acts.error.key.endsWith(`:${id}`) ? acts.error.text : undefined;
  const hint = (up: boolean) => (price ? (price * (up === p.long ? 1.02 : 0.98)).toFixed(2) : "0");
  const side = "h-[68px] shrink-0 px-5 text-[15px]";
  return (
    <section aria-label="Position" className={`flex min-h-0 flex-col ${className}`}>
      {sheet ? null : (
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-line pl-4 pr-1 text-[15px]">
          <Who p={p} size={22} />
          <button type="button" className="grid h-10 w-10 place-items-center text-t3 hover:text-t1" onClick={shut} aria-label="Back to the order">
            <Close size={18} />
          </button>
        </div>
      )}
      <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 max-lg:overflow-visible [&>*]:shrink-0">
        {open ? (
          <div data-pnl={s?.result} className={`num pb-1 ${!s ? "text-t3" : s.result >= 0 ? "text-buy" : "text-sell"}`}>
            <div className="text-[36px] font-medium leading-10">{s ? signedUsd(s.result) : "--"}</div>
            <div className="text-[14px]">{s ? signedPct(s.part, 1) : "No price now"}</div>
          </div>
        ) : resting ? (
          <div className="num pb-1 text-[20px] font-medium text-t1">
            {p.long ? "Buys at" : "Sells at"} {bare(px(p.limit))}
          </div>
        ) : (
          <div className="py-2 text-[15px]">
            <Doing p={p} acts={acts} />
          </div>
        )}
        <dl className="num flex flex-col gap-1.5 text-[14px] leading-5">
          <Fact k="Position size" v={usd(p.size > 0n ? n7(p.size) : sizeAsked(p))} />
          <Fact k="You put in" v={usd(n7(p.put))} />
          {p.paid > 0n ? <Fact k="Already back" v={usd(n7(p.paid))} /> : null}
          {p.entry > 0n ? <Fact k="Entry" v={bare(px(p.entry))} /> : null}
          {s ? (
            <>
              <Fact
                k="Liquidation price"
                v={
                  <span className="text-sell">
                    {bare(s.liq)} <span className="text-t3">{awayStr(s.away)}</span>
                  </span>
                }
              />
              <Fact k="Back if closed now" v={usd(s.left)} />
            </>
          ) : null}
          {receipt?.open ? <Fact k="Opened with" v={<Receipt tx={receipt.open} />} /> : null}
        </dl>

        {open ? (
          <>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Close">
              {PARTS.map((part) => (
                <button key={part} type="button" data-close={part / 100} disabled={!!acts.busy} onClick={() => void acts.run(closeKey(p), (t) => t.close(p.id, part))} className={`${part === 10_000 ? "btn-cta" : "btn-soft"} num h-12 text-[15px]`}>
                  {part === 10_000 ? (acts.busy === closeKey(p) ? "Sending…" : "Close all") : `Close ${part / 100}%`}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2 border-t border-line pt-3">
              <div className="grid grid-cols-2 gap-2">
                <Field label="Take profit">
                  <input id="pp-take" inputMode="decimal" autoComplete="off" placeholder={hint(true)} value={exits.take} onChange={(e) => moneyText(e.target.value) && setExits({ ...exits, take: e.target.value })} className={`${INPUT} text-[18px]`} aria-label="Take profit price" />
                </Field>
                <Field label="Stop loss">
                  <input id="pp-stop" inputMode="decimal" autoComplete="off" placeholder={hint(false)} value={exits.stop} onChange={(e) => moneyText(e.target.value) && setExits({ ...exits, stop: e.target.value })} className={`${INPUT} text-[18px]`} aria-label="Stop loss price" />
                </Field>
              </div>
              {wrong ? <Bad>{wrong}</Bad> : null}
              <button type="button" data-save-exits className={`${changed && !wrong ? "pill-soft font-medium" : "btn-soft"} h-11 rounded-[14px] text-[15px]`} disabled={!changed || !!wrong || !!acts.busy} onClick={() => void acts.run(`exits:${id}`, (t) => t.exits(p.id, toPrice(Number(exits.take) || 0), toPrice(Number(exits.stop) || 0)))}>
                {acts.busy === `exits:${id}` ? "Saving…" : "Save take profit and stop loss"}
              </button>
            </div>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <Field label="Add margin" unit="USDC">
                  <input id="pp-add" inputMode="decimal" autoComplete="off" placeholder="0" value={more} onChange={(e) => moneyText(e.target.value) && setMore(e.target.value)} className={`${INPUT} text-[18px]`} aria-label="USDC to add" />
                </Field>
              </div>
              <button type="button" className={`btn-soft ${side}`} disabled={add < 1 || !!acts.busy || short} onClick={() => void acts.run(`add:${id}`, (t) => t.add(p.id, toUsdc(add))).then((ok) => ok && setMore(""))}>
                {acts.busy === `add:${id}` ? "Adding…" : "Add"}
              </button>
            </div>
            {short ? <p className="num text-[13px] text-warn">You have {usd(Math.floor(usdc * 100) / 100)}.</p> : null}
          </>
        ) : null}
        {resting ? (
          <button type="button" className="btn-soft h-[52px] w-full text-[16px]" disabled={!!acts.busy} onClick={() => void acts.run(closeKey(p), (t) => t.cancel(p.id))}>
            {acts.busy === closeKey(p) ? "Cancelling…" : "Cancel the order"}
          </button>
        ) : null}
        {err ? <Bad>{err}</Bad> : null}
      </div>
    </section>
  );
}
