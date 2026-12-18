/** Component 7: keeper / activity log with a Hyperliquid-style tab strip, plus the per-fund crank bar. */
import { useState } from "react";
import { Fund } from "@mochlos/sdk";
import type { EventKind, LogRow } from "../lib/events";
import { NET, type FundView } from "../lib/chain";
import { n7, utc } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { stateLabel, stateTone } from "./BandGauge";
import { fundName } from "./FundPlate";
import { Chip, TxLink } from "./primitives";
import { ErrorLine } from "./StateCard";
import { Btn, Indicator, TapButton } from "../motion/kit";

type Tab = "all" | "rebalance" | "ripcord" | "settle" | "wind" | "flows" | "notes" | "deploy";

const TABS: { id: Tab; label: string; match: (k: EventKind) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  { id: "rebalance", label: "Rebalance", match: (k) => k === "ROUTINE" || k === "KEEPER" },
  { id: "ripcord", label: "Ripcord", match: (k) => k === "RIPCORD" },
  { id: "settle", label: "Settle", match: (k) => k === "SETTLE" },
  { id: "wind", label: "Wind-down", match: (k) => k === "WIND-DOWN" || k === "UNWIND" },
  { id: "flows", label: "Mint / redeem", match: (k) => k === "MINT" || k === "REDEEM" },
  { id: "notes", label: "Notes + vault", match: (k) => k === "NOTE BUY" || k === "VAULT" },
  { id: "deploy", label: "Deploy log", match: (k) => k === "SETUP" },
];

const EMPTY: Record<Tab, string> = {
  all: "Nothing on chain yet for this view.",
  rebalance: "No rebalances yet. The first one lands when a fund leaves its band.",
  ripcord: "No ripcord pulled yet. It only fires past the ripcord leverage.",
  settle: "No note settled yet. Anyone can settle a note once it expires.",
  wind: "No fund has been wound down.",
  flows: "No mints or redeems yet.",
  notes: "No notes bought and no vault moves yet.",
  deploy: "No deployment log bundled with this build.",
};

const kindClass = (k: EventKind) =>
  k === "ROUTINE" || k === "KEEPER" ? "k-routine" : k === "RIPCORD" ? "k-ripcord" : k === "SETTLE" ? "k-settle" : k === "WIND-DOWN" || k === "UNWIND" ? "k-wind" : k === "SETUP" ? "k-setup" : "k-flow";

const targetLabel = (t: string) => (t === "XLM3L" ? "3× XLM" : t === "XLM2S" ? "−2× XLM" : t === "GOLD2L" ? "2× Gold" : t === "notes" ? "Notes" : t === "setup" ? "Deploy" : t);

export function KeeperLog({ rows, loading, error, retry, limit, compact = false, initial = "all" }: { rows: LogRow[]; loading?: boolean; error?: Error; retry?: () => void; limit?: number; compact?: boolean; initial?: Tab }) {
  const [tab, setTab] = useState<Tab>(initial);
  const [more, setMore] = useState(false);
  const def = TABS.find((t) => t.id === tab)!;
  const filtered = rows.filter((r) => def.match(r.kind));
  const cap = limit ?? (more ? 200 : 12);
  const shown = filtered.slice(0, cap);
  return (
    <section className={`card klog ${compact ? "compact" : ""}`} aria-label="Keeper and activity log">
      {!compact && (
        <div className="tabstrip" role="tablist" aria-label="Filter the log">
          {TABS.map((t) => (
            <TapButton key={t.id} role="tab" type="button" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
              {tab === t.id && <Indicator group="klog-tab" />}
              {t.label}
              <span className="count">{rows.filter((r) => t.match(r.kind)).length}</span>
            </TapButton>
          ))}
        </div>
      )}
      <div className="klog-table" role="table" aria-label="Log rows">
        <div className="klog-row klog-headrow" role="row">
          <span role="columnheader">Time</span>
          <span role="columnheader">Target</span>
          <span role="columnheader">Type</span>
          <span role="columnheader">Detail</span>
          <span role="columnheader">Transaction</span>
        </div>
        {loading &&
          shown.length === 0 &&
          Array.from({ length: compact ? 3 : 6 }, (_, i) => (
            <div className="klog-row" role="row" key={`s${i}`}>
              <span className="shimmer" style={{ width: "80%", height: 12 }} />
              <span className="shimmer" style={{ width: "60%", height: 12 }} />
              <span className="shimmer" style={{ width: "50%", height: 12 }} />
              <span className="shimmer" style={{ width: "90%", height: 12 }} />
              <span className="shimmer" style={{ width: "40%", height: 12 }} />
            </div>
          ))}
        {!loading && shown.length === 0 && (
          <p className="klog-empty">
            <img src="/art/more/log-tape.webp" alt="" width={40} height={40} loading="lazy" decoding="async" />
            {EMPTY[tab]}
          </p>
        )}
        {shown.map((r) => (
          <div className="klog-row" role="row" key={r.id}>
            <span role="cell" className="mono t-time">
              {utc(r.at)}
            </span>
            <span role="cell" className="t-target">
              {targetLabel(r.target)}
            </span>
            <span role="cell">
              <span className={`kind ${kindClass(r.kind)}`}>{r.kind}</span>
            </span>
            <span role="cell" className="t-detail">
              {r.levBefore !== undefined ? (
                <span className="mono">
                  {r.levBefore.toFixed(2)}× → {r.levAfter?.toFixed(2)}×{r.bounty ? ` · bounty ${r.bounty.toFixed(4)} USDC` : ""}
                </span>
              ) : (
                r.detail
              )}
              {r.source === "log" && <span className="src">repo log</span>}
            </span>
            <span role="cell">
              <TxLink hash={r.tx} />
            </span>
          </div>
        ))}
      </div>
      <ErrorLine error={error} retry={retry} />
      {!limit && filtered.length > 12 && (
        <Btn type="button" className="btn btn-quiet btn-sm klog-more" onClick={() => setMore(!more)}>
          {more ? "Show fewer" : `Show all ${filtered.length}`}
        </Btn>
      )}
    </section>
  );
}

/** One crank bar per fund: live state, and a real permissionless rebalance / ripcord / unwind call. */
export function CrankBar({ view, onDone }: { view: FundView; onDone?: () => void }) {
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; tx?: string }>();
  const { info, snap, state } = view;
  const action = state === "ripcord" ? "ripcord" : state === "relever" || state === "delever" ? "rebalance" : state === "wind-down" && snap && snap.debt > 0n ? "unwind" : null;
  const reason =
    state === "in-band" ? "In band, nothing to do" : state === "stale" ? "Oracle stale: the fund will not act" : state === "empty" ? "No shares yet" : state === "wind-down" ? "Wound down" : !state ? "Reading…" : "";
  const run = async () => {
    if (!action) return;
    if (!w.signer || !w.address) {
      w.openPanel(true);
      return;
    }
    setBusy(true);
    setMsg(undefined);
    try {
      const f = await Fund.connect(NET, info, w.signer);
      const r = action === "ripcord" ? await f.ripcord(w.address) : action === "unwind" ? await f.unwind(w.address) : await f.rebalance(w.address);
      setMsg({ ok: true, text: `${action} sent`, tx: r.txHash });
      onDone?.();
      w.refresh();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="crank">
      <img src="/art/ui/keeper-crank.webp" alt="" width={48} height={48} loading="lazy" />
      <div className="crank-name">
        <strong>{fundName(info)}</strong>
        <span className="mono muted">{snap ? `${n7(snap.leverage).toFixed(3)}× live` : view.error ? "can't read" : "reading…"}</span>
      </div>
      <Chip tone={stateTone(state)} dot>
        {stateLabel(state)}
      </Chip>
      <div className="crank-act">
        <Btn type="button" className="btn btn-primary btn-sm" disabled={!action || busy} onClick={run} title={action ? undefined : reason}>
          {busy ? "Sending…" : action === "ripcord" ? "Pull ripcord" : action === "unwind" ? "Unwind" : "Crank"}
        </Btn>
        {!action && <span className="crank-why">{reason}</span>}
      </div>
      {msg && (
        <p className={msg.ok ? "ok-line" : "error-line"} role={msg.ok ? "status" : "alert"}>
          {msg.text} {msg.tx && <TxLink hash={msg.tx} />}
        </p>
      )}
    </div>
  );
}
