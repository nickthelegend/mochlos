import { PAST_DAY, PAST_RUN, type PastStep } from "../lib/pastRun";
import { useState, type ReactNode } from "react";
import { amount, txUrl } from "@mochlos/sdk";
import { NET } from "../lib/chain";
import { useTicker } from "../lib/motion";
import { IconCheck, IconCopy, IconExternal } from "./icons";
import { Btn as KitBtn, BtnA, BtnLink, Indicator, TapButton, useGroupId, usePulse } from "../motion/kit";

/** A number in 0xProto with its decimals faded (m71-02 take). Counts up on first value. */
export function Num({ value, digits = 2, prefix = "", suffix = "", tick = true, className = "" }: { value?: number; digits?: number; prefix?: string; suffix?: string; tick?: boolean; className?: string }) {
  const t = useTicker(tick ? value : undefined);
  const v = tick ? t : value;
  if (value === undefined || !Number.isFinite(value)) return <span className={`num ${className}`}>–</span>;
  if (value > 0 && value < 10 ** -digits) return <span className={`num ${className}`}>{amount(value, digits, prefix) + suffix}</span>;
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

export function Chip({ children, tone = "plain", dot = false }: { children: ReactNode; tone?: "plain" | "teal" | "down" | "warn" | "sand"; dot?: boolean }) {
  return (
    <span className={`chip chip-${tone}`}>
      {dot && <span className="dot" aria-hidden="true" />}
      {children}
    </span>
  );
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

export function TxLink({ hash, children }: { hash: string; children?: ReactNode }) {
  return (
    <a className="tx-link" href={txUrl(NET, hash)} target="_blank" rel="noreferrer" aria-label={`Transaction ${hash.slice(0, 8)} on stellar.expert`}>
      <span className={children ? undefined : "mono"}>{children ?? `${hash.slice(0, 6)}…${hash.slice(-4)}`}</span>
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

/** Shown instead of a step nobody can pay for today: the same step, really done, on another day. */
export function PastRun({ step }: { step: PastStep }) {
  const p = PAST_RUN[step];
  return (
    <span className="past-run">
      Past run, {PAST_DAY}: <TxLink hash={p.tx}>{p.say}</TxLink>
    </span>
  );
}
