/**
 * Mochlos keeper for the command line: one pass over every fund and every open
 * note. The job list and the calls live in the SDK (`scan`, `runJob`), so this
 * keeper and the one in the browser do exactly the same thing.
 * Every action is a real testnet transaction, logged with its hash.
 *
 * It minds its money: a turn whose fee is more than its pay is left for later, unless the fund is over its band or at
 * the ripcord, or a note is due. Its own account gets more test XLM when a step needs it, up to four times.
 *
 * With `leave` it is the last one to act, not the first: a fund inside its band stays free for others that long.
 */
import { appendFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { amount, FeeError, fromUnits, jobWorth, priced, runJob, scan, TESTNET, trustUsdc, txUrl, xlm, type Job, type JobAction, type Signer } from "@mochlos/sdk";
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
  /** When the note ends, Unix seconds. */
  ends?: number;
}

const LOG = resolve(REPO, "deployments/keeper-log.jsonl");
/** A keeper that runs as one file on a server has no repo to write in. */
const HAS_REPO = existsSync(LOG);

export function log(a: KeeperAction, persist: boolean) {
  if (persist && a.action !== "none") appendFileSync(LOG, JSON.stringify(a) + "\n");
  if (a.tx && HAS_REPO) appendFileSync(resolve(REPO, "deployments/testnet-txs.jsonl"), JSON.stringify({ label: `keeper ${a.action} ${a.target}`, hash: a.tx, at: a.at }) + "\n");
}

/** Reads every fund and open note and returns what a keeper would do (no transactions). */
export async function inspect() {
  return (await scan(TESTNET)).map((j) => ({
    target: j.target,
    action: j.action === "rebalance" || j.action === "ripcord" ? "level" : j.action,
    why: j.why,
    bounty_usdc: j.bounty,
    leverage: j.snap && priced(j.snap) ? fromUnits(j.snap.leverage) : undefined,
    band: j.fund?.band,
    emergency_line: j.fund?.ripcord,
    nav: j.snap && priced(j.snap) ? fromUnits(j.snap.nav) : undefined,
    expiry: j.note && Number(j.note.expiry),
    error: j.error,
  }));
}

/** Danger first, then people who wait for their money, then the rest. */
const rank = (j: Job) => (j.action === "ripcord" || j.action === "unwind" ? 0 : j.action === "settle" || j.action === "refund" ? 1 : j.crank?.due === "band" ? 2 : 3);
export const inOrder = (jobs: Job[]) => [...jobs].sort((a, b) => rank(a) - rank(b));

/** Until when (Unix seconds) this turn is left to somebody else, or undefined: a fund that drifted inside its band, `leave` seconds from when it is due. */
export function leftUntil(j: Job, leave: number, now = Date.now() / 1000): number | undefined {
  if (!leave || j.action !== "rebalance" || j.crank?.due !== "schedule") return undefined;
  const until = Number(j.crank.next) + leave;
  return until > now ? until : undefined;
}

/** The most XLM a keeper with `leave` puts into a turn that pays less than its fee. In stroops. */
const OWN_MONEY = 10_000_000n;

export interface RunOptions {
  dryRun?: boolean;
  persist?: boolean;
  /** Seconds a fund inside its band is left to others. */
  leave?: number;
  /** Asked before each call: true ends the pass. */
  over?: () => boolean;
}

export async function runOnce(signer: Signer, { dryRun, persist = HAS_REPO, leave = 0, over }: RunOptions = {}): Promise<KeeperAction[]> {
  const actions: KeeperAction[] = [];
  const jobs = inOrder(await scan(TESTNET));
  // the funds pay in USDC, which an account must agree to hold first
  if (!dryRun && jobs.some((j) => j.fund && j.action !== "none")) await trustUsdc(TESTNET, signer);
  for (const j of jobs) {
    if (over?.()) break;
    const until = leftUntil(j, leave);
    const a: KeeperAction = { at: new Date().toISOString(), target: j.target, check: j.why, action: "none", detail: "nothing to do", ends: j.note && Number(j.note.expiry) };
    if (j.error) Object.assign(a, { action: "error", detail: j.error });
    else if (until) Object.assign(a, { detail: `left to others until ${new Date(until * 1000).toISOString().slice(11, 16)} UTC`, skipped: true });
    else if (j.action !== "none") {
      try {
        const w = await jobWorth(TESTNET, signer, j);
        const go = w.go || (leave > 0 && w.cost.fee <= OWN_MONEY);
        if (!go || dryRun) {
          const sum = `pays ${amount(w.pay, 4, "$")}, fee ${xlm(w.cost.fee)} XLM (${amount(w.fee, 4, "$")})`;
          const even = w.breakEven ? `, breaks even with $${Math.ceil(w.breakEven).toLocaleString("en-US")} in the fund` : "";
          Object.assign(a, { detail: `${go ? `would ${j.action}` : "left for later"}: ${sum}${even}`, skipped: !go || undefined });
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

/** A pass that takes longer than this hangs. */
export const STUCK_MS = 600_000;
/** After this long without a finished pass the keeper is not well. Settling a dozen notes takes about a minute. */
const LATE_MS = 300_000;

/** What a keeper that loops knows about itself. */
export interface Shift {
  account: string;
  /** When it started, ms. */
  since: number;
  /** When its last pass ended, ms. */
  looked?: number;
  /** XLM its account can still spend. */
  xlm?: number;
  /** Transactions since it started. */
  sent: number;
  last?: { at: string; what: string; tx: string };
  /** Why it is not working at all. */
  error?: string;
  /** What went wrong with single funds or notes in the last pass. */
  trouble: string[];
  /** The notes it still watches, in both contracts. */
  notes?: { note: string; ends: string; now: string }[];
}

/** The notes that are open after a pass, the next one to end first. */
export const watched = (acts: KeeperAction[]): Shift["notes"] =>
  acts
    .filter((a) => a.ends && !a.tx)
    .sort((a, b) => a.ends! - b.ends!)
    .map((a) => ({ note: a.target, ends: new Date(a.ends! * 1000).toISOString(), now: a.check }));

/** The answer to /health: 200 while it works, 503 with the reason when it doesn't. */
export function health(s: Shift, now = Date.now()) {
  const error = s.error ?? (now - (s.looked ?? s.since) > LATE_MS ? "No pass has finished in the last five minutes." : undefined);
  const iso = (ms?: number) => ms && new Date(ms).toISOString();
  return {
    code: error ? 503 : 200,
    body: { service: "mochlos-keeper", ok: !error, error, account: s.account, xlm_left: s.xlm, looked: iso(s.looked), since: iso(s.since), sent: s.sent, last: s.last, trouble: s.trouble, notes: s.notes },
  };
}
