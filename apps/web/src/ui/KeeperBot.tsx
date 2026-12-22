/** The keeper in this tab: one button, the lever it is levelling, and what each call paid. */
import type { FundInfo } from "@mochlos/sdk";
import { useMemo } from "react";
import { LIVE_FUNDS, useFunds, type FundView } from "../lib/chain";
import { lastCrank, useChainEvents } from "../lib/events";
import { ago, n7 } from "../lib/format";
import { useKeeper, type Run } from "../lib/keeper";
import { useNow } from "../lib/motion";
import { useWallet } from "../lib/wallet";
import { AnimatePresence, Btn, motion, SPRING } from "../motion/kit";
import { FundGlyph, fundName, fundTitle } from "./FundPlate";
import { Lever } from "./Lever";
import { Num, TxLink } from "./primitives";

const open = (v: FundView) => v.crank && v.crank.due !== "none";

/** The fund on the bench: what the keeper is cranking, else the one furthest from its target. */
export function useBench(views?: FundView[]) {
  const k = useKeeper();
  return useMemo(() => {
    if (k.focus) return k.focus;
    const v = [...(views ?? [])].filter((f) => f.info.version === 2 && f.snap && f.crank).sort((a, b) => b.crank!.drift_bps - a.crank!.drift_bps)[0];
    return v ? { info: v.info, value: Math.abs(n7(v.snap!.leverage)) } : undefined;
  }, [k.focus, views]);
}

export function KeeperBench({ focus }: { focus?: { info: FundInfo; value: number } }) {
  const info = focus?.info ?? LIVE_FUNDS[0];
  return (
    <div className="bench">
      <Lever value={focus?.value} target={Math.abs(info.target)} long={info.long} label={`${fundName(info)} at ${focus ? focus.value.toFixed(2) : "…"} times, target ${Math.abs(info.target)}`} marks={{ lo: info.band.map(Math.abs).sort()[0], hi: info.band.map(Math.abs).sort()[1], ripcord: Math.abs(info.ripcord) }} />
      <div className="bench-cap">
        <FundGlyph info={info} size={40} />
        <span>
          <strong>{fundName(info)}</strong>
          <Num value={focus?.value} digits={3} prefix={info.long ? "" : "−"} suffix="×" />
        </span>
      </div>
    </div>
  );
}

function useStatus() {
  const k = useKeeper();
  const w = useWallet();
  const now = useNow(1000);
  switch (k.phase) {
    case "wallet":
      return w.steps.find((s) => s.state === "doing")?.label ?? "Getting a wallet ready…";
    case "scanning":
      return "Reading every fund and note…";
    case "sending":
      return k.runs[0]?.state === "sending" ? `Sending ${k.runs[0].job.action} on ${k.runs[0].job.fund ? fundName(k.runs[0].job.fund) : k.runs[0].job.label}…` : "Next one…";
    case "waiting":
      return `All level. Next look in ${Math.max(0, Math.ceil(((k.next ?? now) - now) / 1000))} s`;
    default:
      return undefined;
  }
}

/** The start / stop control with the running total. */
export function KeeperControl() {
  const k = useKeeper();
  const w = useWallet();
  const funds = useFunds();
  const status = useStatus();
  const events = useChainEvents();
  const waiting = funds.data?.filter(open) ?? [];
  const pay = waiting.reduce((a, v) => a + n7(v.crank!.bounty), 0);
  const paid = events.data.reduce((a, e) => a + (e.bounty ?? 0), 0);
  const paying = waiting.filter((v) => v.crank!.bounty > 0n).length;
  const on = k.phase !== "off";
  const mine = on || k.runs.length > 0;
  const count = (n: number) => `${n} fund${n === 1 ? "" : "s"}`;
  const say = !funds.data
    ? "Reading the funds…"
    : `${paying ? `${count(paying)} will pay for a crank right now.` : waiting.length ? `Nothing pays this minute. ${count(waiting.length)} from the first version can still be levelled, without a bounty.` : "Every fund is level this minute."} ${w.address ? `Sends from your ${w.name}.` : "No wallet needed: it makes a testnet burner."}`;
  return (
    <div className="kbot-ctl">
      <div className="kbot-total">
        <span>{mine ? "Earned in this tab" : pay > 0 || !funds.data ? "Waiting to be earned" : "Paid to keepers so far"}</span>
        <strong>
          <Num value={mine ? k.earned : funds.data ? pay || paid : undefined} digits={4} /> <small>USDC</small>
        </strong>
      </div>
      <Btn type="button" className={`btn ${on ? "btn-ghost" : "btn-primary"} btn-lg`} onClick={on ? k.stop : k.start}>
        {on ? "Stop the keeper" : "Run the keeper"}
      </Btn>
      <p className="kbot-status" role="status">
        {status ?? say}
      </p>
      {k.error && (
        <p className="error-line" role="alert">
          {k.error}
        </p>
      )}
    </div>
  );
}

function RunRow({ r }: { r: Run }) {
  return (
    <motion.li layout initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={SPRING} className={`run is-${r.state}`}>
      {r.job.fund ? <FundGlyph info={r.job.fund} size={36} /> : <img className="logo" src="/art/more/note-settled.webp" alt="" width={36} height={36} />}
      <span className="run-what">
        <strong>{r.job.fund ? fundTitle(r.job.fund) : r.job.label}</strong>
        <span>{r.state === "sending" ? "Sending…" : r.state === "error" ? r.text : r.after !== undefined ? `${r.before!.toFixed(3)}× to ${r.after.toFixed(3)}×` : r.text}</span>
      </span>
      <span className={`run-pay num ${r.bounty ? "" : "is-none"}`}>{r.bounty ? `+${r.bounty.toFixed(4)}` : r.state === "done" ? "no bounty" : ""}</span>
      <span className="run-tx">{r.tx && <TxLink hash={r.tx}>receipt</TxLink>}</span>
    </motion.li>
  );
}

/** Calls this tab has sent; before the first one, the last cranks on chain. */
export function KeeperRuns({ limit = 6 }: { limit?: number }) {
  const k = useKeeper();
  const events = useChainEvents();
  const now = useNow(30_000);
  if (k.runs.length)
    return (
      <ul className="runs" aria-label="Calls this keeper has sent">
        <AnimatePresence initial={false}>
          {k.runs.slice(0, limit).map((r) => (
            <RunRow key={r.id} r={r} />
          ))}
        </AnimatePresence>
      </ul>
    );
  const last = lastCrank(events.data);
  if (!last) return null;
  return (
    <p className="runs-last">
      Last crank on chain {ago(last.at, now)}: {last.detail}. <TxLink hash={last.tx}>receipt</TxLink>
    </p>
  );
}
