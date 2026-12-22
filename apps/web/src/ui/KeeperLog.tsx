/** Component 7: keeper / activity log with a Hyperliquid-style tab strip, plus the per-fund crank bar. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Fund } from "@mochlos/sdk";
import type { EventKind, LogRow } from "../lib/events";
import { fundByKey, NET, type FundView } from "../lib/chain";
import { n7, utc } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { fundState } from "./BandGauge";
import { FundGlyph, fundName, fundPath, fundTitle } from "./FundPlate";
import { Num, Shimmer, TxLink } from "./primitives";
import { ErrorLine } from "./StateCard";
import { Btn, Indicator, TapButton } from "../motion/kit";

type Tab = "all" | "rebalance" | "ripcord" | "settle" | "wind" | "flows" | "notes" | "deploy";

const TABS: { id: Tab; label: string; match: (k: EventKind) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  { id: "rebalance", label: "Cranks", match: (k) => k === "ROUTINE" },
  { id: "ripcord", label: "Ripcord", match: (k) => k === "RIPCORD" },
  { id: "settle", label: "Settled", match: (k) => k === "SETTLE" },
  { id: "wind", label: "Wind-down", match: (k) => k === "WIND-DOWN" || k === "UNWIND" },
  { id: "flows", label: "Bought / redeemed", match: (k) => k === "MINT" || k === "REDEEM" },
  { id: "notes", label: "Notes and vault", match: (k) => k === "NOTE BUY" || k === "VAULT" },
  { id: "deploy", label: "Setup", match: (k) => k === "SETUP" },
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
  k === "ROUTINE" ? "k-routine" : k === "RIPCORD" ? "k-ripcord" : k === "SETTLE" ? "k-settle" : k === "WIND-DOWN" || k === "UNWIND" ? "k-wind" : k === "SETUP" ? "k-setup" : "k-flow";

function targetLabel(t: string) {
  const f = fundByKey(t);
  if (!f) return t === "notes" ? "Notes" : t === "setup" ? "Deploy" : t;
  return f.version === 1 ? (
    <>
      {fundName(f)} <small>first version</small>
    </>
  ) : (
    fundName(f)
  );
}
const KIND_TEXT: Record<EventKind, string> = { ROUTINE: "Crank", RIPCORD: "Ripcord", UNWIND: "Unwind", "WIND-DOWN": "Wind-down", SETTLE: "Settled", MINT: "Bought", REDEEM: "Redeemed", "NOTE BUY": "Note sold", VAULT: "Vault", SETUP: "Setup" };

export function KeeperLog({ rows, loading, error, retry, limit, compact = false, initial = "all" }: { rows: LogRow[]; loading?: boolean; error?: Error; retry?: () => void; limit?: number; compact?: boolean; initial?: Tab }) {
  const [tab, setTab] = useState<Tab>(initial);
  const [more, setMore] = useState(false);
  // only kinds that really happened get a tab
  const tabs = TABS.filter((t) => t.id === "all" || rows.some((r) => t.match(r.kind)));
  const def = tabs.find((t) => t.id === tab) ?? tabs[0];
  const filtered = rows.filter((r) => def.match(r.kind));
  const cap = limit ?? (more ? 200 : 6);
  const shown = filtered.slice(0, cap);
  // a log about one contract does not repeat its name on every row
  const one = new Set(rows.map((r) => r.target)).size === 1;
  return (
    <section className={`card klog ${compact ? "compact" : ""} ${one ? "one-target" : ""}`} aria-label="Keeper and activity log">
      {!compact && tabs.length > 2 && (
        <div className="tabstrip" role="tablist" aria-label="Filter the log">
          {tabs.map((t) => (
            <TapButton key={t.id} role="tab" type="button" aria-selected={def.id === t.id} className={def.id === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
              {def.id === t.id && <Indicator group="klog-tab" />}
              {t.label}
              <span className="count">{rows.filter((r) => t.match(r.kind)).length}</span>
            </TapButton>
          ))}
        </div>
      )}
      <div className="klog-table" role="table" aria-label="Log rows">
        <div className="klog-row klog-headrow" role="row">
          <span role="columnheader">Time</span>
          <span role="columnheader" className="t-target">Where</span>
          <span role="columnheader">What</span>
          <span role="columnheader">Detail</span>
          <span role="columnheader">Proof</span>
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
              <span className={`kind ${kindClass(r.kind)}`}>{KIND_TEXT[r.kind]}</span>
            </span>
            <span role="cell" className="t-detail">
              {r.detail}
            </span>
            <span role="cell" className="t-tx">
              <TxLink hash={r.tx}>receipt</TxLink>
            </span>
          </div>
        ))}
      </div>
      <ErrorLine error={error} retry={retry} />
      {!limit && filtered.length > 6 && (
        <Btn type="button" className="btn btn-quiet btn-sm klog-more" onClick={() => setMore(!more)}>
          {more ? "Fewer" : `All ${filtered.length}`}
        </Btn>
      )}
    </section>
  );
}

/** What this fund needs now (crank, ripcord, unwind or nothing), what it pays, and the call itself. */
export function useCrank(view: FundView, onDone?: () => unknown) {
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; tx?: string }>();
  const { info, snap, state, crank } = view;
  useEffect(() => setMsg(undefined), [info.key]);
  const action = state === "wind-down" ? (snap && snap.debt > 0n ? "unwind" : null) : crank?.due === "ripcord" ? "ripcord" : crank && crank.due !== "none" ? "rebalance" : null;
  const pay = crank ? n7(crank.bounty) : 0;
  const run = async () => {
    if (!action) return;
    const signer = w.signer ?? (await w.startBurner());
    if (!signer) {
      setMsg({ ok: false, text: "The burner could not be funded. Try again in a minute." });
      return;
    }
    setBusy(true);
    setMsg(undefined);
    try {
      const f = await Fund.connect(NET, info, signer);
      const r = action === "ripcord" ? await f.ripcord(signer.publicKey) : action === "unwind" ? await f.unwind(signer.publicKey) : await f.rebalance(signer.publicKey);
      await onDone?.(); // the new reading and the receipt arrive together
      setMsg({ ok: true, text: action === "unwind" ? "Debt unwound" : "Levelled", tx: r.txHash });
      w.refresh();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return { action, pay, msg, run, busy: busy || w.connecting };
}

/** One fund on the keeper page: its lever reading, what a crank would pay, and the call itself. */
export function CrankBar({ view, onDone }: { view: FundView; onDone?: () => void | Promise<void> }) {
  const { info, snap } = view;
  const { action, pay, msg, run, busy } = useCrank(view, onDone);
  const st = fundState(view);
  return (
    <div className={`crank ${action ? "is-open" : ""}`}>
      <Link to={fundPath(info.key)} className="crank-name">
        <FundGlyph info={info} size={44} />
        <span>
          <strong>{fundTitle(info)}</strong>
          <span className={`crank-state tone-${st.tone}`}>{st.text}</span>
        </span>
      </Link>
      <span className="crank-lev">
        {snap ? <Num value={Math.abs(n7(snap.leverage))} digits={3} prefix={info.long ? "" : "−"} suffix="×" /> : view.error ? "can't read" : <Shimmer w={80} h={20} />}
        <small>target {Math.abs(info.target)}×</small>
      </span>
      <span className="crank-pay">
        {action && pay > 0 ? (
          <>
            <b className="num">{pay.toFixed(4)}</b> USDC
          </>
        ) : action ? (
          "pays nothing"
        ) : (
          ""
        )}
      </span>
      {action || busy ? (
        <Btn type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run()}>
          {busy ? "Sending…" : action === "ripcord" ? "Pull ripcord" : action === "unwind" ? "Unwind" : "Crank"}
        </Btn>
      ) : (
        <span className="crank-idle">{snap ? "Nothing to do" : ""}</span>
      )}
      {msg && (
        <p className={msg.ok ? "ok-line" : "error-line"} role={msg.ok ? "status" : "alert"}>
          {msg.text} {msg.tx && <TxLink hash={msg.tx}>receipt</TxLink>}
        </p>
      )}
    </div>
  );
}
