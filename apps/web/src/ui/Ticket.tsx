/**
 * Component 3: the MintTicket family. One shell (segmented 48 px, two wells with the dial-knob seam,
 * % chips, fee rows, a CTA that overlaps the card's bottom edge) used three ways:
 * FundTicket (mint / redeem shares), NoteTicket (buy a capped note), VaultTicket (LP deposit / withdraw).
 * Every write is a real Soroban transaction through @mochlos/sdk, signed by Freighter or the burner.
 */
import { useState, type ReactNode } from "react";
import { Fund, Notes, toUnits, type NoteQuote, type NoteTerms, type VaultState } from "@mochlos/sdk";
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
        {s.text} <TxLink hash={s.tx} />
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
    if (w.wrongNetwork) return { text: "Switch Freighter to Testnet", onClick: undefined, disabled: true };
    if (opts.busy) return { text: "Signing and sending…", onClick: undefined, disabled: true };
    if (opts.disabled) return { text: opts.disabled, onClick: undefined, disabled: true };
    if (!(opts.amount > 0)) return { text: "Enter an amount", onClick: undefined, disabled: true };
    if (opts.balance !== undefined && opts.amount > opts.balance + 1e-9) return { text: `Not enough ${opts.unit}`, onClick: undefined, disabled: true };
    return { text: opts.label, onClick: opts.run, disabled: false };
  };
}

function Shell({ seg, children, cta, foot, aria }: { seg: ReactNode; children: ReactNode; cta: { text: string; onClick?: () => void; disabled: boolean }; foot: ReactNode; aria: string }) {
  return (
    <section className="ticket" aria-label={aria}>
      {seg}
      {children}
      <div className="ticket-foot">{foot}</div>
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
      No testnet USDC in this wallet.{" "}
      <button type="button" className="link-btn" onClick={() => w.getUsdc("300")} disabled={w.connecting}>
        {w.connecting ? "Swapping…" : "Get testnet USDC (swap 300 XLM on the DEX)"}
      </button>
    </p>
  );
}

// ------------------------------------------------------------------ fund

export function FundTicket({ view, holdings, borrowApr, onDone }: { view: FundView; holdings?: Holdings; borrowApr?: number; onDone?: () => void }) {
  const w = useWallet();
  const cta = useCta();
  const [side, setSide] = useState<"mint" | "redeem">("mint");
  const [amt, setAmt] = useState("");
  const [tx, setTx] = useState<TxState>({ phase: "idle" });
  const { info, snap, cfg } = view;
  const nav = snap ? n7(snap.nav_per_share) : NaN;
  const a = Number(amt) || 0;
  const usdcBal = holdings ? n7(holdings.usdc) : undefined;
  const shareBal = holdings ? n7(holdings.shares[info.key] ?? 0n) : undefined;
  const receive = side === "mint" ? a / nav : a * nav;
  const wind = snap?.wind_down;
  const stale = snap && !snap.fresh;
  const borrowed = side === "mint" ? (info.long ? a * (Math.abs(info.target) - 1) : a * Math.abs(info.target)) : 0;
  const run = async () => {
    if (!w.signer || !w.address) return;
    setTx({ phase: "busy", text: "Simulating, then signing…" });
    try {
      const f = await Fund.connect(NET, info, w.signer);
      if (side === "mint") {
        const minShares = toUnits(((receive * 0.98) || 0).toFixed(7));
        const r = await f.mint(w.address, toUnits(a.toFixed(7)), minShares);
        setTx({ phase: "ok", text: `Minted ${num(n7(r.result), 4)} ${info.key} at NAV ${usd(nav, 4)}`, tx: r.txHash });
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
    label: side === "mint" ? `Mint ${info.key}` : `Redeem ${info.key}`,
    amount: a,
    balance: side === "mint" ? usdcBal : shareBal,
    unit: side === "mint" ? "USDC" : "shares",
    disabled: !snap ? "Reading the fund…" : stale ? "Oracle stale: the fund won't act" : side === "mint" && wind ? "Winding down: no new mints" : undefined,
    busy: tx.phase === "busy",
    run,
  });
  return (
    <Shell
      aria={`Mint or redeem ${fundName(info)}`}
      seg={<Seg2 value={side} a={["mint", "Mint"]} b={["redeem", "Redeem"]} onChange={(v) => { setSide(v); setAmt(""); setTx({ phase: "idle" }); }} label="Mint or redeem" disabledA={!!wind} />}
      cta={c}
      foot={side === "mint" ? "One transaction · mints at NAV from the same Reflector read" : "One transaction · redeems at NAV, works in wind-down too"}
    >
      <Well id={`pay-${info.key}`} label="You pay" value={amt} onChange={setAmt} token={side === "mint" ? "USDC" : info.key} sub={side === "mint" ? `Balance ${usdcBal !== undefined ? num(usdcBal, 2) : "–"} USDC` : `Balance ${shareBal !== undefined ? num(shareBal, 4) : "–"} shares`} />
      <Seam flipped={side === "redeem"} />
      <Well id={`get-${info.key}`} label="You receive (estimate)" value={a > 0 && Number.isFinite(receive) ? receive.toFixed(4) : ""} readOnly token={side === "mint" ? info.key : "USDC"} sub={`at NAV ${Number.isFinite(nav) ? usd(nav, 4) : "…"} per share`} />
      <Pct max={(side === "mint" ? usdcBal : shareBal) ?? 0} set={setAmt} digits={side === "mint" ? 2 : 4} />
      <NeedUsdc h={holdings} />
      {side === "mint" && (
        <div className="exposure">
          <div className="exp-head">
            <span>
              {info.long ? "Long" : "Short"} {info.asset} exposure
            </span>
            <span className="mono">{usd(a * Math.abs(info.target))}</span>
          </div>
          <div className="exp-bar" aria-hidden="true">
            <span className="exp-eq" style={{ width: `${(1 / (info.long ? Math.abs(info.target) : Math.abs(info.target) + 1)) * 100}%` }} />
          </div>
          <div className="exp-cap mono">
            <span>Your equity {usd(a)}</span>
            <span>Fund borrows {usd(borrowed)}</span>
          </div>
        </div>
      )}
      <Rows
        rows={[
          ["NAV / share", Number.isFinite(nav) ? usd(nav, 6) : "…"],
          ["Slippage guard", side === "mint" ? "min shares = 98% of estimate" : "min USDC = 98% of estimate"],
          ["Swap leg", "Mochlos desk at the Reflector price"],
          ["Borrow APR", borrowApr !== undefined ? `${pct(borrowApr)} · ${info.long ? "USDC" : "XLM"} · Blend` : "…"],
          ["Oracle max age", cfg ? `${Number(cfg.max_age)} s` : "…"],
        ]}
      />
      <TxLine s={tx} art="/art/more/fund-token.webp" />
    </Shell>
  );
}

// ------------------------------------------------------------------ notes

export const LEVERAGES = [1, 2, 3, 5];
export const CAPS = [2, 5, 10, 20];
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

export function termsOf(market: "XLM" | "GOLD", t: TermsState): NoteTerms | null {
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

export function NoteTicket({ market, terms, setTerms, quote, quoteError, quoting, holdings, onDone }: { market: "XLM" | "GOLD"; terms: TermsState; setTerms: (t: TermsState) => void; quote?: NoteQuote; quoteError?: string; quoting: boolean; holdings?: Holdings; onDone?: () => void }) {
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
    <Shell aria={`Buy a capped ${market} note`} seg={<Seg2 value={terms.up ? "up" : "down"} a={["up", "Up"]} b={["down", "Down"]} onChange={(v) => setTerms({ ...terms, up: v === "up", cap: v === "down" ? Math.min(terms.cap, 20) : terms.cap })} label="Direction" />} cta={c} foot="Payout locked in the writer vault before you sign">
      <Well id={`notional-${market}`} label="Notional" value={terms.notional} onChange={(v) => setTerms({ ...terms, notional: v })} token="USDC" sub="leverage applies to this amount; you pay only the premium" />
      <Choice label="Multiplier" value={terms.lev} options={LEVERAGES.map((l) => [l, `${l}×`] as [number, string])} onChange={(v) => setTerms({ ...terms, lev: v })} />
      <Choice label={`Cap on the move ${terms.up ? "up" : "down"}`} value={terms.cap} options={CAPS.map((c) => [c, `${terms.up ? "+" : "−"}${c}%`] as [number, string])} onChange={(v) => setTerms({ ...terms, cap: v })} />
      <Choice label="Expiry" value={terms.tenor} options={TENORS} onChange={(v) => setTerms({ ...terms, tenor: v })} />
      <NeedUsdc h={holdings} />
      <Rows
        rows={[
          ["Premium", quote ? `${premium.toFixed(4)} USDC` : quoting ? "quoting…" : "–"],
          ["Max payout locked", quote ? `${n7(quote.max_payout).toFixed(4)} USDC` : "–"],
          ["Strike (Reflector now)", quote ? priceStr(px(quote.spot)) : "–"],
          ["Vol used", quote ? `${(quote.vol_bps / 100).toFixed(2)}% (realised ${(quote.realised_vol_bps / 100).toFixed(2)}%, ${quote.history_points} pts)` : "–"],
          ["Max loss", quote ? `${premium.toFixed(4)} USDC` : "–"],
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
      <Well id="vault-pay" label="You pay" value={amt} onChange={setAmt} token={side === "deposit" ? "USDC" : "Vault shares"} sub={side === "deposit" ? `Balance ${usdcBal !== undefined ? num(usdcBal, 2) : "–"} USDC` : `Your LP shares ${lp !== undefined ? num(lp, 4) : "–"}`} />
      <Seam flipped={side === "withdraw"} />
      <Well id="vault-get" label="You receive (estimate)" value={a > 0 && Number.isFinite(receive) ? receive.toFixed(4) : ""} readOnly token={side === "deposit" ? "Vault shares" : "USDC"} sub={`share price ${Number.isFinite(sp) ? sp.toFixed(7) : "…"} USDC`} />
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
