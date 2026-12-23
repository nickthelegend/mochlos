/**
 * Mochlos keeper for the command line: one pass over every fund and every open
 * note. The job list and the calls live in the SDK (`scan`, `runJob`), so this
 * keeper and the one in the browser do exactly the same thing.
 * Every action is a real testnet transaction, logged with its hash.
 *
 * It minds its money: a turn whose fee is more than its pay is left for later, unless the fund is over its band or at
 * the ripcord, or a note is due. Its own account gets more test XLM when a step needs it, up to four times.
 */
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { amount, FeeError, fromUnits, jobWorth, runJob, scan, TESTNET, trustUsdc, txUrl, xlm, type JobAction, type Signer } from "@mochlos/sdk";
import { REPO } from "./env.js";

export interface KeeperAction {
  at: string;
  target: string;
  check: string;
  action: JobAction | "error";
  detail: string;
  /** USDC the contract quoted for the call. */
  bounty?: number;
  tx?: string;
  /** Open, but its fee is more than it pays. */
  skipped?: boolean;
  /** The network fee could not be paid, so the pass stopped here. */
  paused?: boolean;
}

const LOG = resolve(REPO, "deployments/keeper-log.jsonl");

function log(a: KeeperAction, persist: boolean) {
  if (persist && a.action !== "none") appendFileSync(LOG, JSON.stringify(a) + "\n");
  if (a.tx) appendFileSync(resolve(REPO, "deployments/testnet-txs.jsonl"), JSON.stringify({ label: `keeper ${a.action} ${a.target}`, hash: a.tx, at: a.at }) + "\n");
}

/** Reads every fund and open note and returns what a keeper would do (no transactions). */
export async function inspect() {
  return (await scan(TESTNET)).map((j) => ({
    target: j.target,
    action: j.action === "rebalance" || j.action === "ripcord" ? "level" : j.action,
    why: j.why,
    bounty_usdc: j.bounty,
    leverage: j.snap && fromUnits(j.snap.leverage),
    band: j.fund?.band,
    emergency_line: j.fund?.ripcord,
    nav: j.snap && fromUnits(j.snap.nav),
    expiry: j.note && Number(j.note.expiry),
    error: j.error,
  }));
}

export async function runOnce(signer: Signer, opts: { dryRun?: boolean; persist?: boolean } = {}): Promise<KeeperAction[]> {
  const persist = opts.persist ?? true;
  const actions: KeeperAction[] = [];
  const jobs = await scan(TESTNET);
  // the funds pay in USDC, which an account must agree to hold first
  if (!opts.dryRun && jobs.some((j) => j.fund && j.action !== "none")) await trustUsdc(TESTNET, signer);
  for (const j of jobs) {
    const a: KeeperAction = { at: new Date().toISOString(), target: j.target, check: j.why, action: "none", detail: "nothing to do" };
    if (j.error) Object.assign(a, { action: "error", detail: j.error });
    else if (j.action !== "none") {
      try {
        const w = await jobWorth(TESTNET, signer, j);
        if (!w.go || opts.dryRun) {
          const sum = `pays ${amount(w.pay, 4, "$")}, fee ${xlm(w.cost.fee)} XLM (${amount(w.fee, 4, "$")})`;
          const even = w.breakEven ? `, breaks even with $${Math.ceil(w.breakEven).toLocaleString("en-US")} in the fund` : "";
          Object.assign(a, { detail: `${w.go ? `would ${j.action}` : "left for later"}: ${sum}${even}`, skipped: !w.go || undefined });
          actions.push(a);
          continue;
        }
        const r = await runJob(TESTNET, signer, j);
        Object.assign(a, { action: j.action, detail: r.outcome, tx: r.txHash, bounty: j.bounty || undefined });
      } catch (e) {
        Object.assign(a, { action: "error", detail: (e as Error).message, paused: e instanceof FeeError || undefined });
      }
    }
    actions.push(a);
    log(a, persist);
    if (a.paused) break;
  }
  return actions;
}

export function describe(a: KeeperAction) {
  return `[${a.action}] ${a.target}: ${a.check} -> ${a.detail}${a.bounty ? `, earned ${amount(a.bounty)} USDC` : ""}${a.tx ? ` ${txUrl(TESTNET, a.tx)}` : ""}`;
}
