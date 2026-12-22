import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { contractUrl, txUrl } from "@mochlos/sdk";
import { NET } from "../lib/chain";
import { useTicker } from "../lib/motion";
import { IconArrow, IconCheck, IconCopy, IconExternal } from "./icons";
import { Btn as KitBtn, BtnA, BtnLink, Indicator, TapButton, useGroupId, usePulse } from "../motion/kit";

/** A number in 0xProto with its decimals faded (m71-02 take). Counts up on first value. */
export function Num({ value, digits = 2, prefix = "", suffix = "", tick = true, className = "" }: { value?: number; digits?: number; prefix?: string; suffix?: string; tick?: boolean; className?: string }) {
  const t = useTicker(tick ? value : undefined);
  const v = tick ? t : value;
  if (value === undefined || !Number.isFinite(value)) return <span className={`num ${className}`}>–</span>;
  const shown = v ?? 0;
  const s = Math.abs(shown).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const [w, f] = s.split(".");
  return (
    <span className={`num ${className}`}>
      {shown < 0 ? "−" : ""}
      {prefix}
      {w}
      {f !== undefined && <span className="fade">.{f}</span>}
      {suffix}
    </span>
  );
}

export function Stamp({ children, tone = "ink" }: { children: ReactNode; tone?: "ink" | "down" | "gold" | "teal" | "setup" }) {
  return <span className={`stamp stamp-${tone}`}>{children}</span>;
}

export function Chip({ children, tone = "plain", dot = false }: { children: ReactNode; tone?: "plain" | "teal" | "down" | "warn" | "sand"; dot?: boolean }) {
  return (
    <span className={`chip chip-${tone}`}>
      {dot && <span className="dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

export function Label({ children }: { children: ReactNode }) {
  return <span className="label">{children}</span>;
}

export function Segmented<T extends string>({ value, options, onChange, label, size = "md" }: { value: T; options: { value: T; label: ReactNode; count?: number; disabled?: boolean }[]; onChange: (v: T) => void; label: string; size?: "md" | "lg" }) {
  const group = useGroupId("seg");
  return (
    <div className={`seg seg-${size}`} role="tablist" aria-label={label}>
      {options.map((o) => (
        <TapButton key={o.value} type="button" role="tab" aria-selected={o.value === value} className={o.value === value ? "on" : ""} disabled={o.disabled} onClick={() => onChange(o.value)}>
          {o.value === value && <Indicator group={group} />}
          {o.label}
          {o.count !== undefined && <span className="count">{o.count}</span>}
        </TapButton>
      ))}
    </div>
  );
}

export function Shimmer({ w = "60%", h = 14 }: { w?: string | number; h?: number }) {
  return <span className="shimmer" style={{ width: w, height: h }} aria-hidden="true" />;
}

export function ArrowDisc({ to, label }: { to: string; label: string }) {
  return (
    <Link className="arrow-disc" to={to} aria-label={label}>
      <IconArrow size={18} />
    </Link>
  );
}

export function TxLink({ hash, children }: { hash: string; children?: ReactNode }) {
  return (
    <a className="tx-link" href={txUrl(NET, hash)} target="_blank" rel="noreferrer" aria-label={`Transaction ${hash.slice(0, 8)} on stellar.expert`}>
      <span className={children ? undefined : "mono"}>{children ?? `${hash.slice(0, 6)}…${hash.slice(-4)}`}</span>
      <IconExternal size={14} />
    </a>
  );
}

export function AddrLink({ id, kind = "contract" }: { id: string; kind?: "contract" | "account" }) {
  const href = kind === "contract" ? contractUrl(NET, id) : `${NET.explorer}/account/${id}`;
  return (
    <a className="tx-link" href={href} target="_blank" rel="noreferrer" aria-label={`${id} on stellar.expert`}>
      <span className="mono">{`${id.slice(0, 4)}…${id.slice(-5)}`}</span>
      <IconExternal size={14} />
    </a>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const pulse = usePulse<HTMLButtonElement>(done);
  return (
    <TapButton
      ref={pulse}
      type="button"
      className="icon-btn"
      aria-label={done ? "Copied" : `${label} ${text}`}
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1200);
        });
      }}
    >
      {done ? <IconCheck size={16} /> : <IconCopy size={16} />}
      <span className="sr-only" aria-live="polite">
        {done ? "Copied" : ""}
      </span>
    </TapButton>
  );
}

export function Btn({ to, href, onClick, children, variant = "primary", size = "md", disabled, type = "button", full }: { to?: string; href?: string; onClick?: () => void; children: ReactNode; variant?: "primary" | "ghost" | "quiet" | "danger"; size?: "sm" | "md" | "lg"; disabled?: boolean; type?: "button" | "submit"; full?: boolean }) {
  const cls = `btn btn-${variant} btn-${size} ${full ? "btn-full" : ""}`;
  if (to) return <BtnLink className={cls} to={to}>{children}</BtnLink>;
  if (href)
    return (
      <BtnA className={cls} href={href} target="_blank" rel="noreferrer">
        {children}
      </BtnA>
    );
  return (
    <KitBtn className={cls} type={type} onClick={onClick} disabled={disabled}>
      {children}
    </KitBtn>
  );
}

/** Mono caption line under a stat value. */
export function Cap({ children }: { children: ReactNode }) {
  return <span className="cap">{children}</span>;
}

export function Stat({ label, children, cap }: { label: ReactNode; children: ReactNode; cap?: ReactNode }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{children}</span>
      {cap && <Cap>{cap}</Cap>}
    </div>
  );
}

export function SectionHead({ eyebrow, title, lede, id, aside }: { eyebrow?: string; title: ReactNode; lede?: ReactNode; id?: string; aside?: ReactNode }) {
  return (
    <header className={`section-head ${aside ? "with-aside" : ""}`}>
      {eyebrow && <span className="eyebrow">{eyebrow}</span>}
      <h2 id={id}>{title}</h2>
      {lede && <p className="lede">{lede}</p>}
      {aside && <div className="section-aside">{aside}</div>}
    </header>
  );
}
