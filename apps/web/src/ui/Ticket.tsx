/**
 * The three tickets, in one shell: FundTicket (buy / redeem shares), NoteTicket (buy a capped
 * note) and VaultTicket (deposit / withdraw). Every write is a real Soroban transaction
 * through @mochlos/sdk, signed by the connected wallet.
 */
import { useState, type ReactNode } from "react";
import { assetInfo, Fund, Notes, toUnits, type NoteQuote, type NoteTerms, type VaultState } from "@mochlos/sdk";
import { NET, type FundView, type Holdings } from "../lib/chain";
import { n7, num, pct, priceStr, px, usd } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { fundName } from "./FundPlate";
import { TxLink } from "./primitives";
import { Btn, Indicator, TapButton, useGroupId } from "../motion/kit";

export type TxState = { phase: "idle" } | { phase: "busy"; text: string } | { phase: "ok"; text: string; tx: string } | { phase: "err"; text: string };

export function Well({ label, value, onChange, token, sub, readOnly, id }: { label: string; value: string; onChange?: (v: string) => void; token: ReactNode; sub?: ReactNode; readOnly?: boolean; id: string }) {
  return (
    <div className="well">
      <label htmlFor={id} className="well-label">
        {label}
      </label>
      <div className="well-row">
        <input
          id={id}
          className="well-input"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={value}
          readOnly={readOnly}
          tabIndex={readOnly ? -1 : 0}
          aria-readonly={readOnly}
          onChange={(e) => onChange?.(e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1"))}
        />
        <span className="token-chip">{token}</span>
      </div>
      {sub && <span className="well-sub">{sub}</span>}
    </div>
  );
}

function Seam({ flipped }: { flipped: boolean }) {
  return (
    <div className="seam" aria-hidden="true">
      <img src="/art/ui/dial-knob.webp" alt="" width={40} height={40} className={flipped ? "flip" : ""} />
    </div>
  );
}

function Rows({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="fee-rows">
      {rows.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd className="mono">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function TxLine({ s, art }: { s: TxState; art?: string }) {
  if (s.phase === "idle") return null;
  if (s.phase === "busy") return <p className="tx-line busy" role="status">{s.text}</p>;
  if (s.phase === "ok")
    return (
      <p className="tx-line ok" role="status">
        {art && <img className="tx-art" src={art} alt="" width={28} height={28} decoding="async" />}
        {s.text} <TxLink hash={s.tx}>receipt</TxLink>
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

function Pct({ max, set, digits = 2 }: { max: number; set: (v: string) => void; digits?: number }) {
  return (
    <div className="pct-chips" role="group" aria-label="Fill amount">
      {[0.25, 0.5, 1].map((k) => (
        <TapButton key={k} type="button" className="pct-chip" disabled={!(max > 0)} onClick={() => set((Math.floor(max * k * 10 ** digits) / 10 ** digits).toFixed(digits))}>
          {k === 1 ? "Max" : `${k * 100}%`}
        </TapButton>
      ))}
    </div>
  );
}

/** Wallet-aware CTA: connect, network, balance and busy states before the real action. */
function useCta() {
  const w = useWallet();
  return (opts: { label: string; amount: number; balance?: number; unit: string; disabled?: string; busy: boolean; run: () => void }) => {
    if (!w.address)
      return { text: "Connect wallet", onClick: () => w.openPanel(true), disabled: false };
    if (w.wrongNetwork) return { text: `Switch ${w.name} to Testnet`, onClick: undefined, disabled: true };
    if (opts.busy) return { text: "Signing and sending…", onClick: undefined, disabled: true };
    if (opts.disabled) return { text: opts.disabled, onClick: undefined, disabled: true };
    if (!(opts.amount > 0)) return { text: "Enter an amount", onClick: undefined, disabled: true };
    if (opts.balance !== undefined && opts.amount > opts.balance + 1e-9) return { text: `Not enough ${opts.unit}`, onClick: undefined, disabled: true };
    return { text: opts.label, onClick: opts.run, disabled: false };
  };
}

function Shell({ seg, children, cta, foot, aria }: { seg: ReactNode; children: ReactNode; cta: { text: string; onClick?: () => void; disabled: boolean }; foot?: ReactNode; aria: string }) {
  return (
    <section className="ticket" aria-label={aria}>
      {seg}
      {children}
      {foot && <div className="ticket-foot">{foot}</div>}
      <Btn type="button" className="btn btn-primary btn-lg ticket-cta" disabled={cta.disabled} onClick={cta.onClick}>
        {cta.text}
      </Btn>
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

function NeedUsdc({ h }: { h?: Holdings }) {
  const w = useWallet();
  if (!w.address || !h) return null;
  if (h.usdc > 0n) return null;
  return (
    <p className="need-usdc">
      No test USDC.{" "}
      <button type="button" className="link-btn" onClick={() => w.getUsdc("300")} disabled={w.connecting}>
        {w.connecting ? "Swapping…" : "Swap 300 XLM"}
      </button>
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
  const run = async () => {
    if (!w.signer || !w.address) return;
    setTx({ phase: "busy", text: "Simulating, then signing…" });
    try {
      const f = await Fund.connect(NET, info, w.signer);
      if (side === "mint") {
        const minShares = toUnits(((receive * 0.98) || 0).toFixed(7));
        const r = await f.mint(w.address, toUnits(a.toFixed(7)), minShares);
        setTx({ phase: "ok", text: `Bought ${num(n7(r.result), 4)} shares at ${usd(nav, 4)}`, tx: r.txHash });
      } else {
        const minUsdc = toUnits(((receive * 0.98) || 0).toFixed(7));
        const r = await f.redeem(w.address, toUnits(a.toFixed(7)), minUsdc);
        setTx({ phase: "ok", text: `Redeemed for ${num(n7(r.result), 4)} USDC`, tx: r.txHash });
      }
      setAmt("");
      w.refresh();
      onDone?.();
    } catch (e) {
      setTx({ phase: "err", text: (e as Error).message });
    }
  };
  const c = cta({
    label: side === "mint" ? `Buy ${fundName(info)}` : `Redeem ${fundName(info)}`,
    amount: a,
    balance: side === "mint" ? usdcBal : shareBal,
    unit: side === "mint" ? "USDC" : "shares",
    disabled: !snap ? (view.error ? "Can't read the fund" : "Reading the fund…") : stale ? "Price is old" : side === "mint" && wind ? "Winding down" : undefined,
    busy: tx.phase === "busy",
    run,
  });
  return (
    <Shell
      aria={`Buy or redeem ${fundName(info)}`}
      seg={<Seg2 value={side} a={["mint", "Buy"]} b={["redeem", "Redeem"]} onChange={(v) => { setOrder({ side: v, amt: v === "mint" ? "100" : "" }); setTx({ phase: "idle" }); }} label="Buy or redeem" disabledA={!!wind} />}
      cta={c}
    >
      <Well id={`pay-${info.key}`} label="You pay" value={amt} onChange={setAmt} token={side === "mint" ? "USDC" : "Shares"} sub={side === "mint" ? (usdcBal !== undefined ? `You have ${num(usdcBal, 2)}` : undefined) : shareBal !== undefined ? `You have ${num(shareBal, 4)}` : undefined} />
      <Seam flipped={side === "redeem"} />
      <Well id={`get-${info.key}`} label="You get" value={a > 0 && Number.isFinite(receive) ? receive.toFixed(side === "mint" ? 4 : 2) : ""} readOnly token={side === "mint" ? "Shares" : "USDC"} />
      {side === "mint" ? <Presets value={amt} set={setAmt} max={usdcBal} /> : <Pct max={shareBal ?? 0} set={setAmt} digits={4} />}
      <NeedUsdc h={holdings} />
      <Rows
        rows={[
          ["1 share", Number.isFinite(nav) ? usd(nav, 4) : "…"],
          ["At least", a > 0 && Number.isFinite(receive) ? num(receive * 0.98, side === "mint" ? 4 : 2) : "–"],
          ["Borrowing", borrowApr !== undefined ? `${pct(borrowApr)} a year` : "…"],
        ]}
      />
      <TxLine s={tx} art="/art/more/fund-token.webp" />
    </Shell>
  );
}

/** $25, $100, $500, and Max once a wallet says what that is. */
export function Presets({ value, set, max }: { value: string; set: (v: string) => void; max?: number }) {
  const group = useGroupId("dollars");
  return (
    <div className="pct-chips presets" role="group" aria-label="Amount">
      {DOLLARS.map((d) => (
        <TapButton key={d} type="button" className={`pct-chip ${value === d ? "on" : ""}`} aria-pressed={value === d} onClick={() => set(d)}>
          {value === d && <Indicator group={group} />}
          ${d}
        </TapButton>
      ))}
      {max !== undefined && max > 0 && (
        <TapButton type="button" className="pct-chip" onClick={() => set((Math.floor(max * 100) / 100).toFixed(2))}>
          Max
        </TapButton>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ notes

export const LEVERAGES = [1, 2, 3, 5];
/** Caps offered: currencies move far less than crypto. */
export const capsFor = (market: string) => (assetInfo(market).kind === "crypto" ? [2, 5, 10, 20] : [1, 2, 5, 10]);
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
      <span className="choice-label">{label}</span>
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

export function NoteTicket({ market, terms, setTerms, quote, quoteError, quoting, holdings, onDone }: { market: string; terms: TermsState; setTerms: (t: TermsState) => void; quote?: NoteQuote; quoteError?: string; quoting: boolean; holdings?: Holdings; onDone?: () => void }) {
  const w = useWallet();
  const cta = useCta();
  const [tx, setTx] = useState<TxState>({ phase: "idle" });
  const premium = quote ? n7(quote.premium) : NaN;
  const usdcBal = holdings ? n7(holdings.usdc) : undefined;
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
      setTx({ phase: "err", text: (e as Error).message });
    }
  };
  const c = cta({
    label: quote ? `Buy note · pay ${premium.toFixed(4)} USDC` : "Buy note",
    amount: quote ? premium : 0,
    balance: usdcBal,
    unit: "USDC",
    disabled: quoteError ? "Can't quote these terms" : !quote ? (quoting ? "Quoting…" : "Enter a notional") : undefined,
    busy: tx.phase === "busy",
    run,
  });
  return (
    <Shell aria={`Buy a capped ${market} note`} seg={<Seg2 value={terms.up ? "up" : "down"} a={["up", "Up"]} b={["down", "Down"]} onChange={(v) => setTerms({ ...terms, up: v === "up", cap: v === "down" ? Math.min(terms.cap, 20) : terms.cap })} label="Direction" />} cta={c} foot="The full payout is locked before you sign">
      <Well id={`notional-${market}`} label="Amount" value={terms.notional} onChange={(v) => setTerms({ ...terms, notional: v })} token="USDC" sub="The multiplier applies to this. You pay only the premium." />
      <Choice label="Multiplier" value={terms.lev} options={LEVERAGES.map((l) => [l, `${l}×`] as [number, string])} onChange={(v) => setTerms({ ...terms, lev: v })} />
      <Choice label={`Cap on the move ${terms.up ? "up" : "down"}`} value={terms.cap} options={capsFor(market).map((c) => [c, `${terms.up ? "+" : "−"}${c}%`] as [number, string])} onChange={(v) => setTerms({ ...terms, cap: v })} />
      <Choice label="Expiry" value={terms.tenor} options={TENORS} onChange={(v) => setTerms({ ...terms, tenor: v })} />
      <NeedUsdc h={holdings} />
      <Rows
        rows={[
          ["Premium, the most you can lose", quote ? `${premium.toFixed(4)} USDC` : quoting ? "quoting…" : "–"],
          ["Pays up to", quote ? `${n7(quote.max_payout).toFixed(4)} USDC` : "–"],
          ["Starts from", quote ? priceStr(px(quote.spot)) : "–"],
          ["Swing it was priced at", quote ? `${(quote.vol_bps / 100).toFixed(0)}% a year` : "–"],
        ]}
      />
      {quoteError && <p className="tx-line err" role="alert">{quoteError}</p>}
      <TxLine s={tx} art="/art/more/note-capsule.webp" />
    </Shell>
  );
}

// ------------------------------------------------------------------ vault

export function VaultTicket({ vault, holdings, onDone }: { vault?: VaultState; holdings?: Holdings; onDone?: () => void }) {
  const w = useWallet();
  const cta = useCta();
  const [side, setSide] = useState<"deposit" | "withdraw">("deposit");
  const [amt, setAmt] = useState("");
  const [tx, setTx] = useState<TxState>({ phase: "idle" });
  const sp = vault ? n7(vault.share_price) : NaN;
  const a = Number(amt) || 0;
  const usdcBal = holdings ? n7(holdings.usdc) : undefined;
  const lp = holdings ? n7(holdings.lpShares) : undefined;
  const receive = side === "deposit" ? a / sp : a * sp;
  const free = vault ? n7(vault.free) : NaN;
  const run = async () => {
    if (!w.signer || !w.address) return;
    setTx({ phase: "busy", text: "Simulating, then signing…" });
    try {
      const n = await Notes.connect(NET, w.signer);
      const r = side === "deposit" ? await n.deposit(w.address, toUnits(a.toFixed(7))) : await n.withdraw(w.address, toUnits(a.toFixed(7)));
      setTx({ phase: "ok", text: side === "deposit" ? `Deposited, got ${num(n7(r.result), 4)} vault shares` : `Withdrew ${num(n7(r.result), 4)} USDC`, tx: r.txHash });
      setAmt("");
      w.refresh();
      onDone?.();
    } catch (e) {
      setTx({ phase: "err", text: (e as Error).message });
    }
  };
  const c = cta({
    label: side === "deposit" ? "Deposit USDC" : "Withdraw USDC",
    amount: a,
    balance: side === "deposit" ? usdcBal : lp,
    unit: side === "deposit" ? "USDC" : "vault shares",
    disabled: !vault ? "Reading the vault…" : side === "withdraw" && receive > free ? "That USDC is locked behind open notes" : undefined,
    busy: tx.phase === "busy",
    run,
  });
  return (
    <Shell aria="Deposit to or withdraw from the writer vault" seg={<Seg2 value={side} a={["deposit", "Deposit"]} b={["withdraw", "Withdraw"]} onChange={(v) => { setSide(v); setAmt(""); setTx({ phase: "idle" }); }} label="Deposit or withdraw" />} cta={c} foot="Only free USDC can leave; locked USDC backs open notes until they settle">
      <Well id="vault-pay" label="You pay" value={amt} onChange={setAmt} token={side === "deposit" ? "USDC" : "Vault shares"} sub={side === "deposit" ? (usdcBal !== undefined ? `You have ${num(usdcBal, 2)}` : undefined) : lp !== undefined ? `You have ${num(lp, 4)}` : undefined} />
      <Seam flipped={side === "withdraw"} />
      <Well id="vault-get" label="You get, about" value={a > 0 && Number.isFinite(receive) ? receive.toFixed(4) : ""} readOnly token={side === "deposit" ? "Vault shares" : "USDC"} sub={`share price ${Number.isFinite(sp) ? sp.toFixed(7) : "…"} USDC`} />
      <Pct max={(side === "deposit" ? usdcBal : lp) ?? 0} set={setAmt} />
      <NeedUsdc h={holdings} />
      <Rows
        rows={[
          ["Withdrawable now (vault)", Number.isFinite(free) ? `${num(free, 2)} USDC` : "…"],
          ["Locked behind open notes", vault ? `${num(n7(vault.locked), 2)} USDC` : "…"],
          ["Your position", lp !== undefined && Number.isFinite(sp) ? `${num(lp * sp, 4)} USDC` : w.address ? "…" : "connect a wallet"],
        ]}
      />
      <TxLine s={tx} art="/art/more/premium-coins.webp" />
    </Shell>
  );
}
