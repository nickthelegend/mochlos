/** Component 7: keeper / activity log with a Hyperliquid-style tab strip, plus the per-fund crank bar. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Fund } from "@mochlos/sdk";
import type { EventKind, LogRow } from "../lib/events";
import { fundByKey, NET, type FundView } from "../lib/chain";
import { feeText, useCost } from "../lib/cost";
import { n7, plus, utc } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { fundState } from "./BandGauge";
import { AssetLogo, fundName, fundPath } from "./FundPlate";
import { Num, PastRun, Shimmer, TxLink } from "./primitives";
import { TOPPING_UP } from "./Ticket";
import { IconCheck } from "./icons";
import { ErrorLine } from "./ErrorLine";
import { Btn, Indicator, TapButton } from "../motion/kit";
import { why } from "../lib/net";

type Tab = "all" | "rebalance" | "ripcord" | "settle" | "wind" | "flows" | "notes" | "deploy";

const TABS: { id: Tab; label: string; match: (k: EventKind) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  { id: "rebalance", label: "Levelled", match: (k) => k === "ROUTINE" },
  { id: "ripcord", label: "Emergency", match: (k) => k === "RIPCORD" },
  { id: "settle", label: "Settled", match: (k) => k === "SETTLE" || k === "BOOKED" },
  { id: "wind", label: "Wind-down", match: (k) => k === "WIND-DOWN" || k === "UNWIND" },
  { id: "flows", label: "Trades", match: (k) => k === "MINT" || k === "REDEEM" },
  { id: "notes", label: "Notes", match: (k) => k === "NOTE BUY" || k === "VAULT" },
  { id: "deploy", label: "Setup", match: (k) => k === "SETUP" },
];

const EMPTY: Record<Tab, string> = {
  all: "Nothing here yet.",
  rebalance: "Never levelled yet.",
  ripcord: "No emergency yet.",
  settle: "No note settled yet.",
  wind: "No fund wound down.",
  flows: "No trades yet.",
  notes: "No notes yet.",
  deploy: "No setup log in this build.",
};

const kindClass = (k: EventKind) =>
  k === "ROUTINE" ? "k-routine" : k === "RIPCORD" ? "k-ripcord" : k === "SETTLE" || k === "BOOKED" ? "" : k === "WIND-DOWN" || k === "UNWIND" ? "k-wind" : k === "SETUP" ? "k-setup" : "k-flow";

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
const KIND_TEXT: Record<EventKind, string> = { ROUTINE: "Levelled", RIPCORD: "Emergency", UNWIND: "Unwind", "WIND-DOWN": "Wind-down", SETTLE: "Settled", BOOKED: "Waits", MINT: "Bought", REDEEM: "Redeemed", "NOTE BUY": "Note sold", VAULT: "Vault", SETUP: "Setup" };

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
              {r.levBefore !== undefined && r.account === NET.d.keeper && <small> ours</small>}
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
  const price = useCost(action ? `${info.key}:${action}:${w.address ?? ""}:${snap?.leverage}` : null, async () =>
    (await Fund.connect(NET, info, w.signer)).h.cost(action!, { caller: w.address ?? NET.readAccount }),
  );
  const run = async () => {
    if (!action) return;
    const signer = w.signer ?? (await w.startBurner());
    if (!signer) {
      setMsg({ ok: false, text: "The test wallet could not be funded. Try again in a minute." });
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
      setMsg({ ok: false, text: why(e) });
    } finally {
      setBusy(false);
    }
  };
  return { action, pay, msg, run, busy: busy || w.connecting, doing: w.toppingUp ? TOPPING_UP : "Sending…", price };
}

/** One fund on the keeper page: its leverage, and the call that levels it with what it pays. */
export function CrankBar({ view, onDone }: { view: FundView; onDone?: () => void | Promise<void> }) {
  const { info, snap } = view;
  const { action, pay, msg, run, busy, doing, price } = useCrank(view, onDone);
  const st = fundState(view);
  return (
    <div className={`crank ${action ? "is-open" : ""}`}>
      <Link to={fundPath(info.key)} className="crank-name">
        <AssetLogo id={info.assetId} size={44} />
        <strong>{fundName(info)}</strong>
      </Link>
      <span className="crank-lev">{snap ? <Num value={Math.abs(n7(snap.leverage))} digits={2} prefix={info.long ? "" : "−"} suffix="×" /> : view.unpriced ? "–" : view.error ? <span className="err-text">Can't read</span> : <Shimmer w={80} h={28} />}</span>
      {action || busy ? (
        <Btn type="button" className="btn btn-ghost btn-md" disabled={busy || price.busy || price.tooDear} onClick={() => void run()}>
          {busy ? doing : action === "ripcord" ? "Pull it back" : action === "unwind" ? "Close it down" : "Level it"}
          {!busy && pay > 0 && <span className="num bnum-pay">{plus(pay)}</span>}
        </Btn>
      ) : (
        <span className={`crank-idle tone-${st.tone}`}>{snap || view.unpriced ? st.tone === "teal" ? <><IconCheck size={18} /> Level</> : st.text : ""}</span>
      )}
      {action && !busy && <span className="crank-fee num">{price.tooDear ? <PastRun step="level" /> : `Fee ${feeText(price)}`}</span>}
      {msg && (
        <p className={msg.ok ? "ok-line" : "error-line"} role={msg.ok ? "status" : "alert"}>
          {msg.text} {msg.tx && <TxLink hash={msg.tx}>receipt</TxLink>}
        </p>
      )}
    </div>
  );
}
