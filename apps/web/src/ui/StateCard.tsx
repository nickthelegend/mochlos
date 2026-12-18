/** Component 9: one card for Setup required, empty, error, stale-oracle and loading states. */
import type { ReactNode } from "react";
import { Btn } from "../motion/kit";

export type StateKind = "setup" | "empty" | "error" | "stale" | "loading";

const ART: Record<StateKind, string> = {
  setup: "/art/ui/setup-lock.webp",
  empty: "/art/ui/empty-dome.webp",
  error: "/art/no-liq.webp",
  stale: "/art/ui/oracle-beacon.webp",
  loading: "/art/ui/dial-knob.webp",
};

const TAG: Record<StateKind, string> = {
  setup: "Setup required",
  empty: "Empty",
  error: "Error",
  stale: "Oracle stale",
  loading: "Loading",
};

export function StateCard({ kind, title, children, action, art, compact = false }: { kind: StateKind; title: ReactNode; children?: ReactNode; action?: ReactNode; art?: string; compact?: boolean }) {
  return (
    <div className={`state-card state-${kind} ${compact ? "compact" : ""}`} role={kind === "error" ? "alert" : "status"}>
      <img className="state-art" src={art ?? ART[kind]} alt="" width={120} height={120} loading="lazy" />
      <div className="state-body">
        <span className={`state-tag tag-${kind}`}>{TAG[kind]}</span>
        <h3 className="state-title">{title}</h3>
        {children && <div className="state-text">{children}</div>}
        {action && <div className="state-action">{action}</div>}
      </div>
    </div>
  );
}

/** Inline 56 px row variant for tables (stock markets, missing funds). */
export function StateRow({ kind, title, detail }: { kind: StateKind; title: ReactNode; detail: ReactNode }) {
  return (
    <div className={`state-row state-${kind}`}>
      <img src={ART[kind]} alt="" width={36} height={36} loading="lazy" />
      <span className="state-row-title">{title}</span>
      <span className={`state-tag tag-${kind}`}>{detail}</span>
    </div>
  );
}

export function ErrorLine({ error, retry }: { error?: Error | string; retry?: () => void }) {
  if (!error) return null;
  const msg = typeof error === "string" ? error : error.message;
  return (
    <div className="error-line" role="alert">
      <span>{msg}</span>
      {retry && (
        <Btn type="button" className="btn btn-ghost btn-sm" onClick={retry}>
          Retry
        </Btn>
      )}
    </div>
  );
}
