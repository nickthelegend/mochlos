/** The keeper in this tab: one button, the lever it is levelling, and what each call paid. */
import { accountUrl, Fund, type FundInfo } from "@mochlos/sdk";
import { useMemo } from "react";
import { isDue, onLever, whenDue } from "../lib/bench";
import { LIVE_FUNDS, NET, useFunds, type FundView } from "../lib/chain";
import { feeText, useCost } from "../lib/cost";
import { lastCrank, useChainEvents } from "../lib/events";
import { ago, n7, plus } from "../lib/format";
import { useKeeper, type Run } from "../lib/keeper";
import { useNow, useSize } from "../lib/motion";
import { useWallet } from "../lib/wallet";
import { AnimatePresence, Btn, motion, SPRING } from "../motion/kit";
import { AssetLogo, fundName, fundTitle } from "./FundPlate";
import { Num, PastRun, TxLink } from "./primitives";
import { Rig } from "./Rig";
import { TOPPING_UP } from "./Ticket";

/** The fund on the bench: what the keeper is cranking, else one that is due, else the one furthest from its target. */
export function useBench(views?: FundView[]) {
  const k = useKeeper();
  const now = useNow(30_000);
  return useMemo(() => {
    if (k.focus) return { ...k.focus, wait: undefined };
    const v = onLever(views ?? []);
    return v ? { info: v.info, value: Math.abs(n7(v.snap!.leverage)), wait: whenDue(v, now) } : undefined;
  }, [k.focus, views, now]);
}

export function KeeperBench({ focus }: { focus?: { info: FundInfo; value: number; wait?: string } }) {
  const info = focus?.info ?? LIVE_FUNDS[0];
  const [ref, box] = useSize<HTMLDivElement>();
  const target = Math.abs(info.target);
  const beam = Math.min(860, box.w);
  const leg = beam * 0.44;
  return (
    <div className="kbench" ref={ref}>
      <div className="kbench-in" style={{ width: beam, paddingBottom: leg + 34, paddingTop: beam * 0.21 }}>
        <Rig lev={info.target} drift={focus ? focus.value / target - 1 : 0} width={beam} scale={beam * 0.00055} leg={leg} floor label={`${fundName(info)} at ${focus ? focus.value.toFixed(2) : "…"} times, target ${target}`} />
      </div>
      <p className={`kbench-say ${info.long ? "" : "is-short"}`}>
        <AssetLogo id={info.assetId} size={40} />
        {fundName(info)}
        <b>
          <Num value={focus?.value} digits={3} prefix={info.long ? "" : "−"} suffix="×" />
        </b>
        {focus?.wait && <small>{focus.wait}</small>}
      </p>
    </div>
  );
}

function useStatus() {
  const k = useKeeper();
  const w = useWallet();
  const now = useNow(1000);
  if (k.phase !== "off" && w.toppingUp) return TOPPING_UP;
  switch (k.phase) {
    case "wallet":
      return w.steps.find((s) => s.state === "doing")?.label ?? "Making a test wallet…";
    case "scanning":
      return "Looking…";
    case "sending":
      if (k.runs[0]?.state !== "sending") return "Next one…";
      return k.runs[0].job.fund ? `Levelling ${fundName(k.runs[0].job.fund)}…` : `Settling ${k.runs[0].job.label.toLowerCase()}…`;
    case "waiting":
      return `${k.left ? "Fee beats the pay." : "All level."} Looks again in ${Math.min(60, Math.max(0, Math.ceil(((k.next ?? now) - now) / 1000)))} s`;
    default:
      return undefined;
  }
}

/** The start / stop control with the running total. */
export function KeeperControl() {
  const k = useKeeper();
  const funds = useFunds();
  const status = useStatus();
  const events = useChainEvents();
  const waiting = funds.data?.filter(isDue) ?? [];
  const pay = waiting.reduce((a, v) => a + n7(v.crank!.bounty), 0);
  const paid = events.data.reduce((a, e) => a + (e.bounty ?? 0), 0);
  const paying = waiting.filter((v) => v.crank!.bounty > 0n).length;
  const on = k.phase !== "off";
  const mine = on || k.runs.length > 0;
  const w = useWallet();
  // what the first round would take in network fees, all open funds together
  const price = useCost(!on && waiting.length ? `all:${w.address ?? ""}:${waiting.map((v) => `${v.info.key}${v.snap?.leverage}`).join()}` : null, async () => {
    const caller = w.address ?? NET.readAccount;
    const each = await Promise.all(waiting.map(async (v) => (await Fund.connect(NET, v.info, w.signer)).h.cost(v.crank!.due === "ripcord" ? "ripcord" : "rebalance", { caller })));
    return { fee: each.reduce((a, c) => a + c.fee, 0n), max: each.reduce((a, c) => a + c.max, 0n), topUps: each.some((c) => c.topUps === undefined) ? undefined : Math.max(...each.map((c) => c.topUps!)) };
  });
  const say = !funds.data ? (funds.error ? "" : "Reading the funds…") : paying ? `${paying} fund${paying === 1 ? "" : "s"} to level` : waiting.length ? `${waiting.length} to level, unpaid` : "All level";
  return (
    <div className="kbot-ctl">
      <div className="kbot-total">
        <span>{mine ? "Earned" : pay > 0 || !funds.data ? "You earn" : "Paid so far"}</span>
        <strong>
          <Num value={mine ? k.earned : funds.data ? pay || paid : undefined} digits={4} /> <small>USDC</small>
        </strong>
        {!on && waiting.length > 0 && <span className="kbot-fee num">{price.tooDear ? price.error : `Network fee ${feeText(price)}`}</span>}
        {!on && price.tooDear && <PastRun step="level" />}
      </div>
      <Btn type="button" className={`btn ${on ? "btn-ghost" : "btn-primary"} btn-lg`} disabled={!on && (price.busy || price.tooDear)} onClick={on ? k.stop : k.start}>
        {on ? "Stop" : "Level them all"}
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
      {r.job.fund ? <AssetLogo id={r.job.fund.assetId} size={40} /> : <img className="logo" src="/art/more/note-settled.webp" alt="" width={40} height={40} />}
      <span className="run-what">
        <strong>{r.job.fund ? fundTitle(r.job.fund) : r.job.label}</strong>
        <span>{r.state === "sending" ? "Sending…" : r.state === "error" ? r.text : r.after !== undefined ? `${r.before!.toFixed(3)}× to ${r.after.toFixed(3)}×` : r.text}</span>
      </span>
      <span className={`run-pay num ${r.bounty ? "" : "is-none"}`}>{r.bounty ? plus(r.bounty) : r.state === "done" ? "unpaid" : ""}</span>
      <span className="run-tx">{r.tx && <TxLink hash={r.tx}>receipt</TxLink>}</span>
    </motion.li>
  );
}

/** Calls this tab has sent; before the first one, the last cranks on chain. */
export function KeeperRuns({ fund, limit = 6 }: { fund: string; limit?: number }) {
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
  const last = lastCrank(events.data, fund);
  if (!last) return null;
  return (
    <p className="runs-last">
      Levelled <TxLink hash={last.tx}>{ago(last.at, now)}</TxLink>
      {last.account === NET.d.keeper && " by our keeper"}
    </p>
  );
}

/** The one we run on a server (deploy/keeper). It leaves a fund to visitors for an hour. */
export const OurKeeper = () => (
  <p className="runs-last">
    After an hour,{" "}
    <a href={accountUrl(NET, NET.d.keeper)} target="_blank" rel="noreferrer" className="text-link">
      our keeper
    </a>{" "}
    does it.
  </p>
);
