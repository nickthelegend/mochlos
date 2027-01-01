/** The order. Two tabs: a trade, or cover for shares that are held somewhere else. */
import { useEffect, useState } from "react";
import { type Acts, type Desk, mostStake } from "../lib/desk";
import type { Draft } from "../lib/draft";
import { num, priceStr, px, signedPct, signedUsd, usd } from "../lib/format";
import type { Quote } from "../lib/ticks";
import { awayStr, covered, worse, wrongPrices, type Market, type Plan } from "../lib/trade";
import { Fact, Field, INPUT, moneyText, Tabs, Toggle, Wait } from "../ui/kit";
import { Act } from "./Act";
import { Leverage } from "./Leverage";

export interface TicketProps {
  market: Market;
  quote: Quote;
  /** What `orderOf` made of the inputs, and its plan at the price of now. */
  draft: Draft;
  p: Plan;
  set: (d: Partial<Draft>) => void;
  desk?: Desk;
  usdc?: number;
  acts: Acts;
  /** Opens "what 20x means". */
  explain: () => void;
  sent: (id: bigint) => void;
}
const QUICK = [10, 50, 100, 500];
const segment = (on: boolean) => `num h-9 rounded-[10px] text-[14px] font-medium transition-colors max-lg:h-11 ${on ? "bg-hover text-t1" : "text-t3 hover:text-t1"}`;
const bare = (v: number) => priceStr(v).replace("$", "");

export function Ticket(props: TicketProps & { className?: string }) {
  const { draft, set, className = "" } = props;
  return (
    <section aria-label="Order" className={`flex min-h-0 flex-col ${className}`}>
      <Tabs
        label="Order panel"
        variant="block"
        className="h-11 shrink-0 overflow-hidden border-b border-line"
        tabs={[
          { id: "trade", label: "Trade" },
          { id: "cover", label: "Cover" },
        ]}
        value={draft.cover ? "cover" : "trade"}
        onChange={(t) => set({ cover: t === "cover" })}
      />
      {draft.cover ? <Cover {...props} /> : <Order {...props} />}
    </section>
  );
}

/** On phones the sheet scrolls, not this panel. */
const BODY = "scroll-thin flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 max-lg:gap-2.5 max-lg:overflow-visible max-lg:pt-3 lg:[@media(max-height:960px)]:gap-2.5 lg:[@media(max-height:960px)]:pt-3 [&>*]:shrink-0";
/** Stays in reach when a limit, a target and a stop make the form taller than the panel. */
const FOOT = "sticky -bottom-4 z-[1] -mx-4 -mb-1 bg-panel px-4 pb-2 pt-1 max-lg:bottom-0";

function Order({ market, quote, draft, p, set, desk, usdc, acts, explain, sent }: TicketProps) {
  const stake = Number(draft.stake) || 0;
  const { lev, long } = draft;
  const [isLimit, setLimit] = useState(!!draft.limit);
  const [exits, setExits] = useState(!!(draft.take || draft.stop));
  const [fee, setFee] = useState<string>();
  // a line dragged on the chart opens its field
  useEffect(() => void (draft.limit && setLimit(true)), [draft.limit]);
  useEffect(() => void ((draft.take || draft.stop) && setExits(true)), [draft.take, draft.stop]);
  const price = Number(draft.limit) || quote.price ? px(p.quote.entry) : undefined;
  const wrong = wrongPrices({ long, take: Number(draft.take) || 0, stop: Number(draft.stop) || 0, price, liq: p.liq });
  const extra = quote.said && worse(market, stake, lev, long, quote.said);
  const fits = desk && Math.floor(Math.min(mostStake(desk, market.id, long, lev), usdc !== undefined && usdc >= 1 ? usdc : Infinity));
  const hint = (up: boolean) => (quote.price ? (quote.price * (up === long ? 1.02 : 0.98)).toFixed(2) : "0");
  return (
    <div className={BODY}>
      <div className="grid grid-cols-2 gap-1 rounded-[14px] bg-raised p-1" role="group" aria-label="Side">
        {[true, false].map((l) => (
          <button key={String(l)} type="button" data-side={l ? "long" : "short"} aria-pressed={long === l} onClick={() => set({ long: l, take: "", stop: "" })} className={`h-10 rounded-[10px] text-[15px] font-semibold transition-colors max-lg:h-11 ${long === l ? (l ? "bg-buy text-ink" : "bg-sell text-ink") : "text-t3 hover:text-t1"}`}>
            {l ? "Long" : "Short"}
          </button>
        ))}
      </div>

      <div className="flex gap-5" role="radiogroup" aria-label="Order type">
        {[false, true].map((v) => (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={isLimit === v}
            onClick={() => {
              setLimit(v);
              if (!v) set({ limit: "" });
            }}
            className={`-my-1 h-9 border-b-2 text-[14px] font-medium transition-colors max-lg:h-11 max-lg:min-w-11 ${isLimit === v ? "border-accent text-t1" : "border-transparent text-t3 hover:text-t1"}`}
          >
            {v ? "Limit" : "Market"}
          </button>
        ))}
      </div>

      {isLimit ? (
        <>
          <Field
            label={long ? "Pay no more than" : "Sell at no less than"}
            extra={
              quote.price ? (
                <button type="button" onClick={() => set({ limit: quote.price!.toFixed(2) })} className="pill-soft h-9 rounded-full px-3.5 text-[13px] font-medium max-lg:h-11">
                  Last
                </button>
              ) : null
            }
          >
            <input id="tt-limit" inputMode="decimal" autoComplete="off" placeholder={quote.price?.toFixed(2) ?? "0"} value={draft.limit} onChange={(e) => moneyText(e.target.value) && set({ limit: e.target.value })} className={`${INPUT} text-[22px]`} aria-label="Limit price" />
          </Field>
          {p.marketable ? <p className="-mt-1 text-[13px] leading-[18px] text-warn">Already reached: fills at the next price.</p> : null}
        </>
      ) : null}

      <Field
        label="Amount"
        unit="USDC"
        extra={
          fits ? (
            <button type="button" onClick={() => set({ stake: String(fits) })} className="pill-soft num h-8 rounded-full px-3 text-[13px] font-medium max-lg:h-11" title={`${usd(fits, 0)}`}>
              Max
            </button>
          ) : null
        }
      >
        <input id="tt-stake" inputMode="decimal" autoComplete="off" placeholder="0" value={draft.stake} onChange={(e) => moneyText(e.target.value) && set({ stake: e.target.value })} className={`${INPUT} text-[22px]`} aria-label="Amount in USDC" />
      </Field>
      <div className="-mt-1 grid grid-cols-4 gap-1">
        {QUICK.map((v) => (
          <button key={v} type="button" onClick={() => set({ stake: String(v) })} aria-pressed={stake === v} className={segment(stake === v)}>
            {v}
          </button>
        ))}
      </div>

      <div>
        <div className="flex items-center justify-between text-[14px] text-t3 max-lg:-mb-1 max-lg:-mt-2.5">
          <span>Leverage</span>
          <button type="button" onClick={explain} className="text-[13px] text-t3 hover:text-t1 max-lg:min-h-11" aria-label={`What ${lev}x means`}>
            What {lev}x means
          </button>
        </div>
        <Leverage value={lev} max={market.max} set={(v) => set({ lev: v })} />
      </div>

      <div>
        <div className="-my-1.5 flex items-center justify-between">
          <span className="text-[14px] text-t3">Take profit / Stop loss</span>
          <Toggle
            on={exits}
            label="Take profit and stop loss"
            onChange={(v) => {
              setExits(v);
              if (!v) set({ take: "", stop: "" });
            }}
          />
        </div>
        {exits ? (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Field label="Take profit">
              <input id="tt-take" inputMode="decimal" autoComplete="off" placeholder={hint(true)} value={draft.take} onChange={(e) => moneyText(e.target.value) && set({ take: e.target.value })} className={`${INPUT} text-[18px]`} aria-label="Take profit price" />
            </Field>
            <Field label="Stop loss">
              <input id="tt-stop" inputMode="decimal" autoComplete="off" placeholder={hint(false)} value={draft.stop} onChange={(e) => moneyText(e.target.value) && set({ stop: e.target.value })} className={`${INPUT} text-[18px]`} aria-label="Stop loss price" />
            </Field>
          </div>
        ) : null}
      </div>

      <div className={FOOT}>
        <Act market={market} quote={quote} draft={draft} wrong={wrong} desk={desk} usdc={usdc} acts={acts} set={set} sent={sent} tell={setFee} />
      </div>

      <dl className="num flex flex-col gap-1.5 text-[14px] leading-5 lg:[@media(max-height:960px)]:gap-1">
        <Fact k="Entry" v={price ? `${draft.limit && !p.marketable ? (long ? "≤ " : "≥ ") : "≈ "}${bare(price)}` : quote.error ? "--" : <Wait />} />
        <Fact k="Position size" v={usd(p.size)} />
        <Fact
          k="Liquidation price"
          v={
            p.liq > 0 ? (
              <span className="text-sell">
                {bare(p.liq)} <span className="text-t3">{awayStr(p.away)}</span>
              </span>
            ) : quote.error ? (
              "--"
            ) : (
              <Wait />
            )
          }
        />
        <Fact
          k="Fee, open and close"
          v={
            <>
              {usd(p.fee * 2)} <span className="text-t3">+ {usd(p.hour, p.hour && p.hour < 0.1 ? 4 : 2)}/hour</span>
            </>
          }
        />
        {/* one row, whatever the cause: the sum has both in it */}
        {extra && extra.pair + extra.spread > 0 ? <Fact k={extra.pair ? "Price gap" : `Opens ${market.spreadBps / 100}% worse`} v={`≈ ${usd(Math.max(0.01, extra.pair + extra.spread))}`} /> : null}
        <Fact k="Most you can win" v={<span className="text-buy">{usd(p.maxWin)}</span>} />
        {fee ? <Fact k="Network fee" v={`${fee} XLM`} /> : null}
      </dl>
    </div>
  );
}

const MOVES = [-0.1, -0.05, 0.1];
function Cover({ market, quote, draft, p, set, desk, usdc, acts, sent }: TicketProps) {
  const [fee, setFee] = useState<string>();
  const shares = Number(draft.shares) || 0;
  const rows = quote.said && shares > 0 ? MOVES.map((move) => ({ move, ...covered(market, shares, draft.lev, quote.said!, move) })) : undefined;
  const c = (v: number) => (v < 0 ? "text-sell" : "text-buy");
  return (
    <div className={BODY}>
      <Field label={`${market.id} you hold elsewhere`} unit="USD">
        <input id="tt-shares" inputMode="decimal" autoComplete="off" placeholder="0" value={draft.shares} onChange={(e) => moneyText(e.target.value) && set({ shares: e.target.value })} className={`${INPUT} text-[22px]`} aria-label={`${market.id} shares in dollars`} />
      </Field>
      <div>
        <div className="text-[14px] text-t3">Leverage</div>
        <Leverage value={draft.lev} max={market.max} set={(v) => set({ coverLev: v })} />
      </div>
      <table className="num w-full text-[14px]">
        <thead>
          <tr className="h-8 text-right text-[13px] text-t3 [&>th]:font-normal">
            <th className="text-left">After a day</th>
            <th>Shares</th>
            <th>Cover</th>
            <th>Both</th>
          </tr>
        </thead>
        <tbody>
          {MOVES.map((move, i) => {
            const r = rows?.[i];
            return (
              <tr key={move} className="h-9 border-t border-line/60 text-right">
                <th className="text-left font-normal text-t2">{signedPct(move, 0)}</th>
                {r ? (
                  <>
                    <td className={c(r.shares)}>{signedUsd(r.shares).replace(/\.\d+/, "")}</td>
                    <td className={c(r.cover)}>{signedUsd(r.cover).replace(/\.\d+/, "")}</td>
                    <td className="text-t1">{signedUsd(r.both)}</td>
                  </>
                ) : (
                  <td colSpan={3}>{quote.error ? "--" : <Wait />}</td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className={FOOT}>
        <Act market={market} quote={quote} draft={draft} desk={desk} usdc={usdc} acts={acts} set={set} sent={sent} tell={setFee} />
      </div>
      <dl className="num flex flex-col gap-1.5 text-[14px] leading-5 lg:[@media(max-height:960px)]:gap-1">
        <Fact k="You put in" v={usd(Number(draft.stake))} />
        <Fact k="Short position" v={usd(p.size)} />
        <Fact k="Liquidation price" v={p.liq > 0 ? <span className="text-sell">{bare(p.liq)}</span> : "--"} />
        <Fact k="Fee, open and close" v={usd(p.fee * 2)} />
        {fee ? <Fact k="Network fee" v={`${fee} XLM`} /> : null}
      </dl>
      <Past id={market.id} lev={draft.lev} />
    </div>
  );
}

/** The same year at the leverage chosen above, or at the next one we measured (docs/COVER.md). Loaded only here. */
type Year = { shares: number; days: number; data: Record<string, { held: { loss: number }; levels: Record<string, { loss: number; ended: number }> }> };
function Past({ id, lev }: { id: string; lev: number }) {
  const [year, setYear] = useState<Year>();
  useEffect(() => void import("../lib/cover-year.json").then((m) => setYear(m.default as unknown as Year)), []);
  const sample = year?.data[id];
  if (!year || !sample) return null;
  const [level, both] = Object.entries(sample.levels).find(([l]) => Number(l) >= lev) ?? Object.entries(sample.levels).at(-1)!;
  return (
    <dl className="num flex flex-col gap-1.5 border-t border-line pt-3 text-[14px] leading-5">
      <dt className="text-t3">
        Worst 30 days of the past year, ${num(year.shares, 0)}, {level}x
      </dt>
      <Fact k="Shares alone" v={<span className="text-sell">{signedUsd(-sample.held.loss)}</span>} />
      <Fact k="Covered" v={signedUsd(-both.loss)} />
      {both.ended > 0 ? <Fact k="Cover ended early" v={`${both.ended} of ${year.days} days`} /> : null}
    </dl>
  );
}
