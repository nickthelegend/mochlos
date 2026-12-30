/**
 * The three tickets, on one calm plate: FundTicket (buy / redeem shares), NoteTicket (buy a capped
 * note) and VaultTicket (deposit / withdraw). Every write is a real Soroban transaction
 * through @mochlos/sdk, signed by the connected wallet.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { askMissed, assetInfo, Fund, isShare, lowestOut, Notes, oldNotes, priceIn, sharesFor, sharesOut, toUnits, Trade, TRADE, TradeWhy, usdcFor, WORST_DAY, type AssetKind, type FundInfo, type NoteQuote, type NoteTerms, type Tick, type TradeRoom, type VaultState } from "@mochlos/sdk";
import { askEnd, askUndone, poolAt, useAsk, useLp, WHY, type AskEnd, type AskOf, type Desk } from "../lib/desk";
import { useNow } from "../lib/motion";
import { FRESH, now, TRADE_ID, useTick } from "../lib/ticks";
import { NET, useRoom, type FundView, type Holdings } from "../lib/chain";
import { feeText, useCost, type Price } from "../lib/cost";
import { n7, num, pct, signedPct, usd } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { fundName } from "./FundPlate";
import type { PastStep } from "../lib/pastRun";
import { PastRun, TxLink } from "./primitives";
import { Btn, Indicator, TapButton, useGroupId } from "../motion/kit";
import { why } from "../lib/net";
import { invalidate } from "../lib/store";
import { Link } from "react-router-dom";

/** The one line a person sees while the app gets the XLM a step needs. */
export const TOPPING_UP = "Getting more test XLM…";

export type TxState = { phase: "idle" } | { phase: "busy"; text: string } | { phase: "ok" | "back"; text: string; tx: string } | { phase: "err"; text: string };

/** One amount on the plate: a word, the number, its unit. Without `onChange` it is the answer, not a box. */
export function Field({ label, value, onChange, unit, have, id, children }: { label: string; value: string; onChange?: (v: string) => void; unit: string; have?: string; id: string; children?: ReactNode }) {
  return (
    <div className={`field ${onChange ? "" : "is-out"}`}>
      <div className="field-top">
        {onChange ? <label htmlFor={id}>{label}</label> : <span id={id}>{label}</span>}
        {have && <span className="num">{have}</span>}
      </div>
      <div className="field-row">
        {onChange ? (
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={value}
            onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1"))}
          />
        ) : (
          <output aria-labelledby={id}>{value || "0"}</output>
        )}
        <span className="field-unit">{unit}</span>
      </div>
      {children}
    </div>
  );
}

function Rows({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="fee-rows">
      {rows.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd className="num">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function TxLine({ s, art }: { s: TxState; art?: string }) {
  const { toppingUp } = useWallet();
  if (s.phase === "idle") return null;
  if (s.phase === "busy") return <p className="tx-line busy" role="status">{toppingUp ? TOPPING_UP : s.text}</p>;
  if (s.phase === "ok")
    return (
      <p className="tx-line ok" role="status">
        {art && <img className="tx-art" src={art} alt="" width={28} height={28} decoding="async" />}
        {s.text} <TxLink hash={s.tx}>receipt</TxLink>
      </p>
    );
  // nothing went wrong and nothing was lost, but it isn't what they wanted
  if (s.phase === "back")
    return (
      <p className="tx-line err" role="status">
        <span>
          {s.text} <TxLink hash={s.tx}>receipt</TxLink>
        </span>
      </p>
    );
  return (
    <div className="tx-line err" role="alert">
      <span>{s.text}</span>
      <Btn type="button" className="btn btn-quiet btn-sm" onClick={() => navigator.clipboard?.writeText(s.text)}>
        Copy details
      </Btn>
    </div>
  );
}

/** Everything to the last of the seven decimals, so that nothing stays behind. */
const all = (v: number) => v.toFixed(7).replace(/\.?0+$/, "");

function Pct({ max, set, digits = 2 }: { max: number; set: (v: string) => void; digits?: number }) {
  return (
    <div className="pct-chips" role="group" aria-label="Fill amount">
      {[0.25, 0.5, 1].map((k) => (
        <TapButton key={k} type="button" className="pct-chip" disabled={!(max > 0)} onClick={() => set(k === 1 ? all(max) : (Math.floor(max * k * 10 ** digits) / 10 ** digits).toFixed(digits))}>
          {k === 1 ? "Max" : `${k * 100}%`}
        </TapButton>
      ))}
    </div>
  );
}

/** Wallet-aware CTA: connect, network, balance and busy states before the real action. */
function useCta() {
  const w = useWallet();
  return (opts: { label: string; amount: number; balance?: number; unit: string; disabled?: string; busy: boolean; run: () => void; price: Price }) => {
    if (!w.address)
      return { text: "Connect wallet", onClick: () => w.openPanel(true), disabled: false };
    if (w.wrongNetwork) return { text: `Switch ${w.name} to Testnet`, onClick: undefined, disabled: true };
    if (opts.busy) return { text: "Signing and sending…", onClick: undefined, disabled: true };
    if (opts.disabled) return { text: opts.disabled, onClick: undefined, disabled: true };
    if (!(opts.amount > 0)) return { text: "Enter an amount", onClick: undefined, disabled: true };
    if (opts.balance !== undefined && opts.amount > opts.balance + 1e-9) return { text: `Not enough ${opts.unit}`, onClick: undefined, disabled: true };
    // nobody signs before the network fee is on screen
    if (opts.price.busy || opts.balance === undefined) return { text: "Checking the fee…", onClick: undefined, disabled: true };
    if (opts.price.tooDear) return { text: "Too dear today", onClick: undefined, disabled: true };
    return { text: opts.label, onClick: opts.run, disabled: false };
  };
}

function Shell({ seg, children, cta, aria, foot }: { foot?: ReactNode; seg: ReactNode; children: ReactNode; cta: { text: string; onClick?: () => void; disabled: boolean }; aria: string }) {
  return (
    <section className="ticket" aria-label={aria}>
      {seg}
      {children}
      <Btn type="button" className="btn btn-primary btn-lg ticket-cta" disabled={cta.disabled} onClick={cta.onClick}>
        {cta.text}
      </Btn>
      {foot && <p className="ticket-foot">{foot}</p>}
    </section>
  );
}

function Seg2<T extends string>({ value, a, b, onChange, label, disabledB, disabledA }: { value: T; a: [T, string]; b: [T, string]; onChange: (v: T) => void; label: string; disabledA?: boolean; disabledB?: boolean }) {
  const group = useGroupId("seg2");
  return (
    <div className="seg seg-lg ticket-seg" role="tablist" aria-label={label}>
      <TapButton type="button" role="tab" aria-selected={value === a[0]} className={value === a[0] ? "on" : ""} disabled={disabledA} onClick={() => onChange(a[0])}>
        {value === a[0] && <Indicator group={group} />}
        {a[1]}
      </TapButton>
      <TapButton type="button" role="tab" aria-selected={value === b[0]} className={value === b[0] ? "on" : ""} disabled={disabledB} onClick={() => onChange(b[0])}>
        {value === b[0] && <Indicator group={group} />}
        {b[1]}
      </TapButton>
    </div>
  );
}

function PriceLine({ p, step }: { p: Price; step: PastStep }) {
  return p.error ? (
    <div className="tx-line err" role="alert">
      <span>{p.error}</span>
      {p.tooDear && <PastRun step={step} />}
    </div>
  ) : null;
}

function NeedUsdc({ h }: { h?: Holdings }) {
  const w = useWallet();
  if (!w.address || !h) return null;
  if (h.usdc > 0n) return null;
  return (
    <p className="need-usdc">
      No test USDC.{" "}
      <button type="button" className="link-btn" onClick={() => w.getUsdc("1000")} disabled={w.connecting}>
        {w.connecting ? "Swapping…" : "Swap 1,000 XLM"}
      </button>
    </p>
  );
}

/** Which token there is none left of. A buy of a long takes the asset off the desk, a buy of an inverse takes USDC. */
export function ranOut(info: FundInfo, side: "mint" | "redeem", room?: TradeRoom) {
  const asset = info.long === (side === "mint") ? info.assetId : "USDC";
  return side === "mint" && room?.limit === "pool" ? `Blend has no ${info.long ? "USDC" : info.assetId} left to lend.` : `The desk is out of ${asset}.`;
}

/** Shown when the desk or Blend can't fill every size on offer: the largest one that works now, one tap away. */
export function Largest({ most, unit, value, out, use }: { most: number; unit: "$" | "shares"; value: number; out: string; use: (v: string) => void }) {
  const digits = unit === "$" ? 0 : 4;
  if (!(most > 0))
    return (
      <p className="need-usdc" role="status">
        {out} <Link to="/funds" className="link-btn">Other funds</Link>
      </p>
    );
  return (
    <p className="need-usdc" role="status">
      Largest size now:{" "}
      <span className="num">
        {unit === "$" ? `$${num(most, 0)}` : num(most, digits)}
      </span>{" "}
      {value !== most && (
        <button type="button" className="link-btn" onClick={() => use(most.toFixed(digits))}>
          Use it
        </button>
      )}
    </p>
  );
}

// ------------------------------------------------------------------ fund

/** Dollars offered as one tap; the same ones sit in the phone's trade bar. */
export const DOLLARS = ["25", "100", "500"];
export interface Order {
  side: "mint" | "redeem";
  amt: string;
}

/** Buy or redeem. The page owns the order, because the lever's weights show the same money. */
export function FundTicket({ view, holdings, borrowApr, onDone, order, setOrder }: { view: FundView; holdings?: Holdings; borrowApr?: number; onDone?: () => void; order: Order; setOrder: (o: Order) => void }) {
  const w = useWallet();
  const cta = useCta();
  const { side, amt } = order;
  const setAmt = (v: string) => setOrder({ side, amt: v });
  const [tx, setTx] = useState<TxState>({ phase: "idle" });
  const { info, snap } = view;
  const nav = snap ? n7(snap.nav_per_share) : NaN;
  const a = Number(amt) || 0;
  const usdcBal = holdings ? n7(holdings.usdc) : undefined;
  const shareBal = holdings ? n7(holdings.shares[info.key] ?? 0n) : undefined;
  const receive = side === "mint" ? a / nav : a * nav;
  const wind = snap?.wind_down;
  const stale = snap && !snap.fresh;
  const have = side === "mint" ? usdcBal : shareBal;
  // whole dollars, or shares to four places, always rounded down; unknown until the chain has answered
  const room = useRoom(info).data;
  const most = !room ? Infinity : side === "mint" ? Math.floor(n7(room.buy)) : Math.floor((n7(room.sell) / nav) * 1e4) / 1e4;
  const over = a > most;
  const worst = WORST_DAY[info.assetId]?.[info.long ? "fell" : "rose"];
  const ready = !!w.signer && !!snap && !stale && a > 0 && have !== undefined && a <= have + 1e-9 && !over;
  const price = useCost(ready ? `${info.key}:${side}:${a}:${w.address}:${tx.phase === "ok" ? tx.tx : ""}` : null, async () => {
    const f = await Fund.connect(NET, info, w.signer);
    const n = toUnits(a.toFixed(7));
    return side === "mint" ? f.h.cost("mint", { to: w.address, usdc_in: n, min_shares: 0n }) : f.h.cost("redeem", { from: w.address, shares: n, min_usdc: 0n });
  });
  const run = async () => {
    if (!w.signer || !w.address) return;
    setTx({ phase: "busy", text: "Simulating, then signing…" });
    try {
      const f = await Fund.connect(NET, info, w.signer);
      if (side === "mint") {
        const minShares = toUnits(((receive * 0.98) || 0).toFixed(7));
        const r = await f.mint(w.address, toUnits(a.toFixed(7)), minShares);
        setTx({ phase: "ok", text: `Bought ${num(n7(r.result), 4)} at ${usd(nav, 4)}`, tx: r.txHash });
      } else {
        const minUsdc = toUnits(((receive * 0.98) || 0).toFixed(7));
        const r = await f.redeem(w.address, toUnits(a.toFixed(7)), minUsdc);
        setTx({ phase: "ok", text: `Redeemed for ${num(n7(r.result), 4)} USDC`, tx: r.txHash });
      }
      setAmt("");
      w.refresh();
      onDone?.();
    } catch (e) {
      setTx({ phase: "err", text: why(e) });
      invalidate("room:"); // somebody else may have taken the last of it
    }
  };
  const c = cta({
    label: side === "mint" ? `Buy ${fundName(info)}` : `Redeem ${fundName(info)}`,
    amount: a,
    balance: side === "mint" ? usdcBal : shareBal,
    unit: side === "mint" ? "USDC" : "shares",
    disabled: view.unpriced ? "No fresh price: it waits" : !snap ? (view.error ? "Can't read the fund" : "Reading the fund…") : stale ? "No fresh price: it waits" : side === "mint" && wind ? "Winding down" : most <= 0 ? (side === "mint" ? "Sold out for now" : "Can't redeem now") : over ? "Too big for now" : undefined,
    busy: tx.phase === "busy",
    run,
    price,
  });
  return (
    <Shell
      aria={`Buy or redeem ${fundName(info)}`}
      seg={<Seg2 value={side} a={["mint", "Buy"]} b={["redeem", "Redeem"]} onChange={(v) => { setOrder({ side: v, amt: v === "mint" ? "100" : "" }); setTx({ phase: "idle" }); }} label="Buy or redeem" disabledA={!!wind} />}
      cta={c}
      foot={side === "mint" ? `${isShare(info.assetId) ? "Resets once a day. " : ""}You can lose most of it.` : undefined}
    >
      <Field id={`pay-${info.key}`} label={side === "mint" ? "Pay" : "Redeem"} value={amt} onChange={setAmt} unit={side === "mint" ? "USDC" : "shares"} have={side === "mint" ? (usdcBal !== undefined ? `${num(usdcBal, 2)} in your wallet` : undefined) : shareBal !== undefined ? `${num(shareBal, 4)} in your wallet` : undefined}>
        {side === "mint" ? <Presets value={amt} set={setAmt} max={usdcBal} most={most} /> : <Pct max={Math.min(shareBal ?? 0, most)} set={setAmt} digits={4} />}
      </Field>
      <Field id={`get-${info.key}`} label="Get" value={a > 0 && Number.isFinite(receive) ? num(receive, side === "mint" && receive < 100 ? 4 : 2) : ""} unit={side === "mint" ? "shares" : "USDC"} />
      {(over || (side === "mint" && most < Number(DOLLARS.at(-1)))) && <Largest most={most} unit={side === "mint" ? "$" : "shares"} value={a} out={ranOut(info, side, room)} use={setAmt} />}
      <NeedUsdc h={holdings} />
      <Rows
        rows={[
          ["1 share", Number.isFinite(nav) ? usd(nav, 4) : view.error ? "–" : "…"],
          ["At least", a > 0 && Number.isFinite(receive) ? num(receive * 0.98, side === "mint" ? 4 : 2) : "–"],
          ["Borrowing", borrowApr !== undefined ? `${pct(borrowApr)} a year` : "…"],
          ...(side === "mint" && worst !== undefined ? ([["Worst 24 h", `${info.assetId} ${signedPct(worst, 1)}\nyou about ${signedPct(worst * info.target, 0)}`]] as [string, string][]) : []),
          ...(ready ? ([["Network fee", feeText(price)]] as [string, string][]) : []),
        ]}
      />
      {tx.phase === "idle" && <PriceLine p={price} step={side === "mint" ? "buy" : "redeem"} />}
      <TxLine s={tx} art="/art/more/fund-token.webp" />
    </Shell>
  );
}

/** $25, $100, $500, and Max once a wallet says what that is. `most`: the largest size the fund can take now. */
export function Presets({ value, set, max, most = Infinity }: { value: string; set: (v: string) => void; max?: number; most?: number }) {
  const group = useGroupId("dollars");
  return (
    <div className="pct-chips presets" role="group" aria-label="Amount">
      {DOLLARS.map((d) => (
        <TapButton key={d} type="button" className={`pct-chip ${value === d ? "on" : ""}`} aria-pressed={value === d} disabled={Number(d) > most} onClick={() => set(d)}>
          {value === d && <Indicator group={group} />}
          ${d}
        </TapButton>
      ))}
      {max !== undefined && max > 0 && most > 0 && (
        <TapButton type="button" className="pct-chip" onClick={() => set((Math.floor(Math.min(max, most) * 100) / 100).toFixed(2))}>
          Max
        </TapButton>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ notes

export const LEVERAGES = [1, 2, 3, 5];
/** Caps offered, in percent, and the one a time starts with: what this kind of market can move until then. The contract's least is 1%. */
const CAPS: Record<AssetKind, Record<number, { of: number[]; first: number }>> = {
  etf: { 600: { of: [1, 2], first: 1 }, 3600: { of: [1, 2, 3], first: 1 }, 86400: { of: [1, 2, 3, 5], first: 3 }, 604800: { of: [2, 3, 5, 10], first: 5 } },
  stock: { 600: { of: [1, 2, 3], first: 1 }, 3600: { of: [1, 2, 3, 5], first: 2 }, 86400: { of: [2, 3, 5, 10], first: 3 }, 604800: { of: [3, 5, 10, 20], first: 10 } },
  crypto: { 600: { of: [1, 2, 3], first: 2 }, 3600: { of: [1, 2, 3, 5], first: 3 }, 86400: { of: [2, 5, 10, 20], first: 10 }, 604800: { of: [5, 10, 20, 30], first: 20 } },
  metal: { 600: { of: [1, 2], first: 1 }, 3600: { of: [1, 2, 3], first: 2 }, 86400: { of: [1, 2, 5, 10], first: 5 }, 604800: { of: [2, 5, 10, 15], first: 10 } },
  fx: { 600: { of: [1, 2], first: 1 }, 3600: { of: [1, 2], first: 1 }, 86400: { of: [1, 2, 5], first: 2 }, 604800: { of: [1, 2, 5, 10], first: 5 } },
};
export const capsFor = (market: string, tenor: number) => CAPS[assetInfo(market).kind][tenor];
export const TENORS: [number, string][] = [
  [600, "10 min"],
  [3600, "1 h"],
  [86400, "1 d"],
  [604800, "7 d"],
];

export interface TermsState {
  up: boolean;
  lev: number;
  cap: number;
  tenor: number;
  notional: string;
}

export function termsOf(market: string, t: TermsState): NoteTerms | null {
  const n = Number(t.notional);
  if (!(n >= 1)) return null;
  return { market, up: t.up, leverage: toUnits(t.lev), capBps: t.cap * 100, notional: toUnits(n.toFixed(7)), tenorSeconds: t.tenor };
}

function Choice<T extends number | boolean>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const group = useGroupId("choice");
  return (
    <div className="choice">
      <div className="field-top">
        <span>{label}</span>
      </div>
      <div className="choice-row" role="radiogroup" aria-label={label}>
        {options.map(([v, l]) => (
          <TapButton key={String(v)} type="button" role="radio" aria-checked={v === value} className={`pct-chip ${v === value ? "on" : ""}`} onClick={() => onChange(v)}>
            {v === value && <Indicator group={group} />}
            {l}
          </TapButton>
        ))}
      </div>
    </div>
  );
}

export function NoteTicket({ market, terms, setTerms, quote, quoteError, quoting, holdings, onDone, bar = false }: { market: string; terms: TermsState; setTerms: (t: TermsState) => void; quote?: NoteQuote; quoteError?: string; quoting: boolean; holdings?: Holdings; onDone?: () => void; bar?: boolean }) {
  const w = useWallet();
  const cta = useCta();
  const [tx, setTx] = useState<TxState>({ phase: "idle" });
  const premium = quote ? n7(quote.premium) : NaN;
  const usdcBal = holdings ? n7(holdings.usdc) : undefined;
  const ready = !!w.signer && !!quote && !quoting && !quoteError && usdcBal !== undefined && premium <= usdcBal;
  const price = useCost(ready ? `${market}:${JSON.stringify(terms)}:${w.address}:${tx.phase === "ok" ? tx.tx : ""}` : null, async () =>
    (await Notes.connect(NET, w.signer)).buyCost(w.address!, termsOf(market, terms)!),
  );
  const run = async () => {
    const t = termsOf(market, terms);
    if (!w.signer || !w.address || !t) return;
    setTx({ phase: "busy", text: "Re-quoting, then signing…" });
    try {
      const n = await Notes.connect(NET, w.signer);
      const r = await n.buy(w.address, t);
      setTx({ phase: "ok", text: `Bought note #${String(r.result)}`, tx: r.txHash });
      w.refresh();
      onDone?.();
    } catch (e) {
      setTx({ phase: "err", text: why(e) });
    }
  };
  const c = cta({
    label: "Buy note",
    amount: quote ? premium : 0,
    balance: usdcBal,
    unit: "USDC",
    disabled: quoteError ? "Can't quote this" : !quote ? (quoting ? "Quoting…" : "Enter an amount") : undefined,
    busy: tx.phase === "busy",
    run,
    price,
  });
  const id = `on-${bar ? "bar" : "sheet"}-${market}`;
  return (
    <section className={`ticket note-ticket ${bar ? "is-bar" : ""}`} aria-label={`Buy a capped ${market} note`}>
      <Field id={id} label="Bet size" value={terms.notional} onChange={(v) => setTerms({ ...terms, notional: v })} unit="USDC" />
      <Choice label="Times" value={terms.lev} options={LEVERAGES.map((l) => [l, `${l}×`] as [number, string])} onChange={(v) => setTerms({ ...terms, lev: v })} />
      <Choice label="Ends in" value={terms.tenor} options={TENORS} onChange={(v) => setTerms({ ...terms, tenor: v })} />
      <div className="note-pay">
        <div className="field-top">
          <span>You pay</span>
          {ready && <span className="num">+ {feeText(price)} fee</span>}
        </div>
        <p className={`num ${quoting ? "is-old" : ""}`}>
          {quote ? num(premium, 4) : "–"} <span className="field-unit">USDC</span>
        </p>
      </div>
      <Btn type="button" className="btn btn-primary btn-lg ticket-cta" disabled={c.disabled} onClick={c.onClick}>
        {c.text}
      </Btn>
      <div className="note-say">
        <NeedUsdc h={holdings} />
        {quoteError && (
          <p className="tx-line err" role="alert">
            {quoteError}
          </p>
        )}
        {tx.phase === "idle" && <PriceLine p={price} step="note" />}
        <TxLine s={tx} art="/art/more/note-capsule.webp" />
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ vault

/** For whoever put money into the first vault: all of theirs that isn't locked, in one press. */
export function OldVault({ vault, holdings, onDone }: { vault?: VaultState; holdings?: Holdings; onDone?: () => void }) {
  const w = useWallet();
  const [tx, setTx] = useState<TxState>({ phase: "idle" });
  if (!vault || !holdings || !(holdings.oldShares > 0n || tx.phase === "ok")) return null;
  const shares = holdings.oldShares;
  const worth = n7(shares) * n7(vault.share_price);
  const free = n7(vault.free);
  const run = async () => {
    if (!w.signer || !w.address) return;
    setTx({ phase: "busy", text: "Simulating, then signing…" });
    try {
      const n = await Notes.connect(NET, w.signer, oldNotes(NET));
      const r = await n.withdraw(w.address, sharesOut(vault, shares));
      setTx({ phase: "ok", text: `Withdrew ${num(n7(r.result), 4)} USDC`, tx: r.txHash });
      w.refresh();
      onDone?.();
    } catch (e) {
      setTx({ phase: "err", text: why(e) });
    }
  };
  return (
    <div className="old-vault">
      {shares > 0n && (
        <>
          <p>
            In the first vault <b className="num">{usd(worth)}</b>
          </p>
          <Btn type="button" className="btn btn-quiet" onClick={run} disabled={tx.phase === "busy" || !(free > 0)}>
            {free > 0 ? "Withdraw" : "Locked for now"}
          </Btn>
        </>
      )}
      <TxLine s={tx} />
    </div>
  );
}

/** The least a request accepts: 1% under what it would bring now. */
const least = (v: bigint) => (v * 99n) / 100n;

/** The trading pool: what traders lose and pay goes in, what they win comes out. A request settles at the next price, like an order. */
export function PoolTicket({ desk, holdings, onDone }: { desk?: Desk; holdings?: Holdings; onDone?: () => void }) {
  const w = useWallet();
  const cta = useCta();
  const tick = useTick();
  const mine = useLp(w.address);
  useNow(5_000);
  const [side, setSide] = useState<"deposit" | "withdraw">("deposit");
  const [amt, setAmt] = useState("100");
  const [tx, setTx] = useState<TxState>({ phase: "idle" });
  /** It was sent, and how it ended isn't known yet. */
  const [out, setOut] = useState<AskOf>();
  const asked = useAsk(w.address, !!out);
  /** The last one that ended: a slower read can still bring it back for a moment, and an ending is told only once. */
  const [over, setOver] = useState<bigint>();
  const lastEnd = useRef<string>(undefined);
  const waiting = asked.data && asked.data.asked !== over ? asked.data : undefined;
  const pool = desk?.pool;
  const put = out ? out.usdc > 0n : side === "deposit";
  const fresh = tick && now() - tick.at <= FRESH ? tick : undefined;
  const worth = desk && poolAt(desk, fresh, put);
  const a = Number(amt) || 0;
  const units = toUnits(a.toFixed(7));
  const get = !pool || worth === undefined || a <= 0 ? undefined : put ? sharesFor(units, pool, worth) : usdcFor(units, pool, worth);
  const receive = get !== undefined && get > 0n ? get : undefined;
  const usdc = holdings ? n7(holdings.usdc) : undefined;
  const lp = mine.data ? n7(mine.data.shares) : w.address ? undefined : 0;
  const share = pool && worth !== undefined ? (pool.shares > 0n ? n7(worth) / n7(pool.shares) : 1) : undefined;
  const wait = mine.data ? Math.ceil((Number(mine.data.since) + TRADE.lpWait - now()) / 60) : 0;
  const have = put ? usdc : lp;
  const held = desk && Object.values(desk.markets).filter((m) => m.book.long.size + m.book.short.size > 0n);
  /** What is open and has no price. It stops every deposit, and a withdrawal is worth the least it can be. */
  const mute = held?.filter((m) => !(fresh && priceIn(fresh, m.market.ticker, TRADE.wideBps))).map((m) => m.market.ticker) ?? [];
  const silence = !mute.length ? undefined : !fresh ? "There are no prices right now" : `${mute.join(" and ")} ${mute.length > 1 ? "have" : "has"} no price right now`;
  const blocked = !TRADE_ID ? "Not open yet" : !pool ? "Reading the pool…" : worth === undefined ? (silence ?? "No price right now") : !put && wait > 0 ? `Free in ${wait} min` : !put && receive !== undefined && receive > pool.usdc - pool.locked ? "Locked behind open positions" : undefined;
  const ready = !!w.signer && !blocked && !out && !waiting && receive !== undefined && have !== undefined && a <= have + 1e-9;
  const price = useCost(ready ? `pool:${side}:${a}:${w.address}:${tx.phase === "ok" ? tx.tx : ""}` : null, async () => {
    const t = await Trade.connect(NET, w.signer);
    return put ? t.askDepositCost(w.address!, units, least(receive!)) : t.askWithdrawCost(w.address!, units, least(receive!));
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
  useEffect(() => {
    if (!out || !address) return;
    let on = true;
    const look = () => void askEnd(address, out).then((e) => on && e && ended(e), () => undefined);
    look();
    const t = window.setInterval(look, 3_000);
    return () => {
      on = false;
      window.clearInterval(t);
    };
  }, [out, address, ended]);

  // our keeper settles it; when it stays silent this page does, with a test wallet by itself
  const undone = waiting && desk ? askUndone(waiting, desk) : undefined;
  // a withdrawal that found no price in time waits for its owner's word, for as long as anything is open
  const missed = !!waiting && !put && !!held?.length && askMissed(waiting, now());
  const lowest = missed ? lowestOut(waiting.shares, pool!, Object.values(desk!.markets)) : 0n;
  const busy = useRef(false);
  const tried = useRef(0);
  const settle = async (tick?: Tick, quiet = false) => {
    if (busy.current || !signer || !address || !out) return;
    busy.current = true;
    if (!quiet) setTx({ phase: "busy", text: "Simulating, then signing…" });
    try {
      const r = await (await Trade.connect(NET, signer)).settleAsk(address, tick);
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
    setTx({ phase: "busy", text: "Simulating, then signing…" });
    try {
      const t = await Trade.connect(NET, signer);
      const r = put ? await t.askDeposit(address!, amount, atLeast) : await t.askWithdraw(address!, amount, atLeast);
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
  const c = missed
    ? { text: sending ? "Working…" : "Ask again", onClick: again, disabled: sending || !signer }
    : undone && !w.isBurner
      ? { text: sending ? "Working…" : "Settle it now", onClick: () => void settle(undone.tick), disabled: sending || !signer }
      : out
        ? { text: "Settles at the next price", disabled: true }
        : cta({ label: put ? "Deposit" : "Withdraw", amount: a, balance: have, unit: put ? "USDC" : "shares", disabled: blocked, busy: sending, run, price });
  const unit = put ? "shares" : "USDC";
  return (
    <Shell
      aria="Deposit to or withdraw from the trading pool"
      seg={<Seg2 value={put ? "deposit" : "withdraw"} a={["deposit", "Deposit"]} b={["withdraw", "Withdraw"]} onChange={(v) => { if (out) return; setSide(v); setAmt(v === "deposit" ? "100" : ""); setTx({ phase: "idle" }); }} label="Deposit or withdraw" />}
      cta={c}
      foot={
        missed && lowest >= waiting.least && lowest > 0n ? (
          <TapButton type="button" className="link-btn" disabled={sending || !signer} onClick={() => void settle()}>
            Take the lowest value: {usd(n7(lowest))}
          </TapButton>
        ) : put && !out ? (
          "You earn the fees and what traders lose. You pay what they win, and any loss beyond their stake."
        ) : undefined
      }
    >
      {out ? (
        <>
          <Field id="pool-in" label={put ? "Putting in" : "Giving back"} value={num(n7(put ? out.usdc : out.shares), 2)} unit={put ? "USDC" : "shares"} />
          <Field id="pool-least" label="Get at least" value={num(n7(out.least), 2)} unit={unit} />
        </>
      ) : (
        <>
          <Field id="pool-pay" label={put ? "Put in" : "Give back"} value={amt} onChange={setAmt} unit={put ? "USDC" : "shares"} have={put ? (usdc !== undefined ? `${num(usdc, 2)} in your wallet` : undefined) : lp !== undefined ? `${num(lp, 4)} yours` : undefined}>
            {put ? <Presets value={amt} set={setAmt} max={usdc} /> : <Pct max={lp ?? 0} set={setAmt} digits={4} />}
          </Field>
          <Field id="pool-get" label="Get about" value={receive !== undefined ? num(n7(receive), n7(receive) < 100 ? 4 : 2) : ""} unit={unit} />
        </>
      )}
      <NeedUsdc h={holdings} />
      <Rows
        rows={[
          ...(receive !== undefined && !out ? ([["At least", `${num(n7(least(receive)), 2)} ${unit}`]] as [string, string][]) : []),
          ["1 share", share !== undefined ? usd(share, 5) : "–"],
          ...(w.address && lp !== undefined && share !== undefined ? ([["Yours", usd(lp * share)]] as [string, string][]) : []),
          ...(ready ? ([["Network fee", feeText(price)]] as [string, string][]) : []),
        ]}
      />
      {missed && tx.phase === "idle" && <p className="tx-line err">{silence ? `${silence}. Nothing was paid.` : "No price came in time. Nothing was paid."}</p>}
      {!put && !out && silence && <p className="tx-line err">{silence}. {fresh ? "Trades there count" : "Every trade counts"} as if {fresh ? "they" : "it"} won all {fresh ? "they" : "it"} can.</p>}
      {tx.phase === "idle" && <PriceLine p={price} step={side} />}
      <TxLine s={tx} art="/art/more/premium-coins.webp" />
    </Shell>
  );
}
/** Why a request came back, in the words of whoever sent it. */
const BACK: Partial<Record<TradeWhy, string>> = {
  [TradeWhy.Limit]: "It came back: the price moved by more than 1%.",
  [TradeWhy.NoTick]: "It came back: no price came in time.",
  [TradeWhy.Locked]: "It came back: that money is locked behind open trades.",
};

export function VaultTicket({ vault, holdings, onDone }: { vault?: VaultState; holdings?: Holdings; onDone?: () => void }) {
  const w = useWallet();
  const cta = useCta();
  const [side, setSide] = useState<"deposit" | "withdraw">("deposit");
  const [amt, setAmt] = useState("100");
  const [tx, setTx] = useState<TxState>({ phase: "idle" });
  const sp = vault ? n7(vault.share_price) : NaN;
  const a = Number(amt) || 0;
  const usdcBal = holdings ? n7(holdings.usdc) : undefined;
  const lp = holdings ? n7(holdings.lpShares) : undefined;
  const receive = side === "deposit" ? a / sp : a * sp;
  const free = vault ? n7(vault.free) : NaN;
  const have = side === "deposit" ? usdcBal : lp;
  const ready = !!w.signer && !!vault && a > 0 && have !== undefined && a <= have + 1e-9 && (side === "deposit" || receive <= free);
  const price = useCost(ready ? `vault:${side}:${a}:${w.address}:${tx.phase === "ok" ? tx.tx : ""}` : null, async () => {
    const n = await Notes.connect(NET, w.signer);
    const x = toUnits(a.toFixed(7));
    return side === "deposit" ? n.h.cost("deposit", { lp: w.address, usdc: x }) : n.h.cost("withdraw", { lp: w.address, shares: x });
  });
  const run = async () => {
    if (!w.signer || !w.address) return;
    setTx({ phase: "busy", text: "Simulating, then signing…" });
    try {
      const n = await Notes.connect(NET, w.signer);
      const r = side === "deposit" ? await n.deposit(w.address, toUnits(a.toFixed(7))) : await n.withdraw(w.address, toUnits(a.toFixed(7)));
      setTx({ phase: "ok", text: side === "deposit" ? `Deposited, got ${num(n7(r.result), 4)} shares` : `Withdrew ${num(n7(r.result), 4)} USDC`, tx: r.txHash });
      setAmt("");
      w.refresh();
      onDone?.();
    } catch (e) {
      setTx({ phase: "err", text: why(e) });
    }
  };
  const c = cta({
    label: side === "deposit" ? "Deposit" : "Withdraw",
    amount: a,
    balance: side === "deposit" ? usdcBal : lp,
    unit: side === "deposit" ? "USDC" : "shares",
    disabled: !vault ? "Reading the vault…" : side === "withdraw" && receive > free ? "Locked behind open notes" : undefined,
    busy: tx.phase === "busy",
    run,
    price,
  });
  const worth = lp !== undefined && Number.isFinite(sp) ? lp * sp : undefined;
  return (
    <Shell aria="Deposit to or withdraw from the vault" seg={<Seg2 value={side} a={["deposit", "Deposit"]} b={["withdraw", "Withdraw"]} onChange={(v) => { setSide(v); setAmt(v === "deposit" ? "100" : ""); setTx({ phase: "idle" }); }} label="Deposit or withdraw" />} cta={c}>
      <Field id="vault-pay" label={side === "deposit" ? "Put in" : "Give back"} value={amt} onChange={setAmt} unit={side === "deposit" ? "USDC" : "shares"} have={side === "deposit" ? (usdcBal !== undefined ? `${num(usdcBal, 2)} in your wallet` : undefined) : lp !== undefined ? `${num(lp, 4)} yours` : undefined}>
        {side === "deposit" ? <Presets value={amt} set={setAmt} max={usdcBal} /> : <Pct max={lp ?? 0} set={setAmt} digits={4} />}
      </Field>
      <Field id="vault-get" label="Get" value={a > 0 && Number.isFinite(receive) ? num(receive, receive < 100 ? 4 : 2) : ""} unit={side === "deposit" ? "shares" : "USDC"} />
      <NeedUsdc h={holdings} />
      <Rows
        rows={[
          ["1 share", Number.isFinite(sp) ? usd(sp, 5) : "…"],
          ...(w.address
            ? ([
                ["Yours", worth !== undefined ? usd(worth) : "…"],
                ["Free to withdraw", worth !== undefined && Number.isFinite(free) ? usd(Math.min(worth, free)) : "…"],
              ] as [string, string][])
            : []),
          ...(ready ? ([["Network fee", feeText(price)]] as [string, string][]) : []),
        ]}
      />
      {tx.phase === "idle" && <PriceLine p={price} step={side} />}
      <TxLine s={tx} art="/art/more/premium-coins.webp" />
    </Shell>
  );
}
