/** Small parts every screen of the terminal is made of. */
import type { ReactNode } from "react";
import { txUrl } from "@mochlos/sdk";
import { NET } from "../lib/chain";
import { listing } from "../lib/listing";
import { External } from "./glyphs";

export const tone = (v?: number) => (v === undefined || !Number.isFinite(v) ? "text-t3" : v >= 0 ? "text-buy" : "text-sell");
/** 1.25K, 3.40M. */
export function compact(v: number | undefined, dp = 2) {
  if (v === undefined || !Number.isFinite(v)) return "--";
  const a = Math.abs(v);
  return a === 0 ? "0" : a >= 1e9 ? `${(v / 1e9).toFixed(dp)}B` : a >= 1e6 ? `${(v / 1e6).toFixed(dp)}M` : a >= 1e3 ? `${(v / 1e3).toFixed(dp)}K` : v.toFixed(dp);
}
export const fixed = (v: number | undefined, dp = 2) => (v === undefined || !Number.isFinite(v) ? "--" : v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp }));

/** Not markets, but held here: their files are in /logos too. */
const OTHERS = { USDC: 1, XLM: 1, BTC: 1, ETH: 1, GOLD: 1 };
/** A company's own logo, or the ticker in the issuer's colour. */
export function MarketMark({ id, size = 20 }: { id: string; size?: number }) {
  const l = listing(id);
  if (l.logo || id in OTHERS) return <img src={`/logos/${id.toLowerCase()}.svg`} alt="" width={size} height={size} className="shrink-0 rounded-full outline outline-1 -outline-offset-1 outline-white/10" style={{ width: size, height: size }} />;
  const text = id.replace(/\W/g, "").slice(0, 4);
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold leading-none text-white" style={{ width: size, height: size, background: l.disc ?? "#33363c", fontSize: size * (text.length > 3 ? 0.27 : text.length > 2 ? 0.33 : 0.42) }}>
      {text}
    </span>
  );
}

export function Row({ k, v }: { k: ReactNode; v: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-[14px] leading-6">
      <span className="text-t3">{k}</span>
      <span className="num text-t1">{v}</span>
    </div>
  );
}
export const Fact = ({ k, v }: { k: ReactNode; v: ReactNode }) => (
  <div className="flex items-center justify-between gap-3">
    <dt className="text-t3">{k}</dt>
    <dd className="text-right text-t1">{v}</dd>
  </div>
);

export function Tabs<T extends string>({ tabs, value, onChange, variant = "pill", className = "", label }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (t: T) => void; variant?: "pill" | "line" | "block"; className?: string; label: string }) {
  return (
    <div role="tablist" aria-label={label} className={`flex ${className}`}>
      {tabs.map((t) => {
        const on = t.id === value;
        const cls =
          variant === "block"
            ? `flex-1 h-full border-b-2 text-[14px] font-medium transition-colors ${on ? "border-accent text-t1" : "border-transparent text-t3 hover:text-t1"}`
            : variant === "line"
              ? `h-full shrink-0 border-b-2 px-3 text-[14px] font-medium whitespace-nowrap transition-colors ${on ? "border-accent text-t1" : "border-transparent text-t3 hover:text-t1"}`
              : `h-9 rounded-full px-3.5 text-[14px] font-medium whitespace-nowrap ${on ? "bg-raised text-t1" : "text-t3 hover:text-t2"}`;
        return (
          <button key={t.id} type="button" role="tab" aria-selected={on} className={cls} onClick={() => onChange(t.id)}>
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/** A box with its caption inside. */
export function Field({ label, unit, children, extra }: { label: ReactNode; unit?: ReactNode; children: ReactNode; extra?: ReactNode }) {
  return (
    <label className="fbox flex h-[68px] items-center gap-2 rounded-[14px] bg-raised px-4">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[13px] leading-[18px] text-t3">{label}</span>
        {children}
      </span>
      {extra}
      {unit ? <span className="text-[14px] text-t2">{unit}</span> : null}
    </label>
  );
}
export const INPUT = "num w-full bg-transparent font-medium leading-7 text-t1 outline-none placeholder:text-t4";
/** Digits and one point, two decimals: what the contract takes. */
export const moneyText = (v: string) => /^\d{0,7}(\.\d{0,2})?$/.test(v);

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className="grid h-11 w-[52px] shrink-0 place-items-center">
      <span className={`relative h-7 w-[48px] rounded-full transition-colors ${on ? "bg-accent" : "bg-hover"}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full transition-[left] ${on ? "left-6 bg-ink" : "left-1 bg-t2"}`} />
      </span>
    </button>
  );
}

export const Bad = ({ children }: { children: ReactNode }) => (
  <div role="alert" className="rounded-xl bg-sell/10 px-3.5 py-2.5 text-[14px] leading-5 text-sell">
    {children}
  </div>
);

/** The transaction behind a row; in a list the icon alone is enough. */
export const Receipt = ({ tx, children }: { tx: string; children?: ReactNode }) => (
  <a className="inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg text-t3 hover:bg-raised hover:text-accent max-lg:h-11 max-lg:min-w-11" href={txUrl(NET, tx)} target="_blank" rel="noreferrer" title="Open on stellar.expert" aria-label={children ? undefined : "Transaction on stellar.expert"}>
    {children} <External size={15} />
  </a>
);

export const Note = ({ children }: { children: ReactNode }) => <div className="grid min-h-[120px] place-items-center px-6 text-center text-[14px] text-t3">{children}</div>;

export function Table({ cols, children, min = 560 }: { cols: string[]; children?: ReactNode; min?: number }) {
  return (
    <table className="w-full text-[14px]" style={{ minWidth: min }}>
      <thead className="sticky top-0 z-[1] bg-panel">
        <tr className="h-9 text-left text-[13px] text-t3">
          {cols.map((c, i) => (
            <th key={i} className="px-3 font-normal whitespace-nowrap first:pl-5 last:pr-5">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}
export const TR = "num h-12 border-t border-line/60 [&>td]:px-3 [&>td]:whitespace-nowrap [&>td:first-child]:pl-5 [&>td:last-child]:pr-5";
export const Wait = ({ w = 64 }: { w?: number }) => <span className="inline-block h-4 animate-pulse rounded bg-hover align-middle" style={{ width: w }} aria-hidden="true" />;
