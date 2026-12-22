/**
 * The keeper's job list, shared by the command line keeper and the one in the
 * browser. Every job is a permissionless contract call: any funded account can send it.
 */
import type { Sent, Signer } from "./chain.js";
import { readEvents } from "./events.js";
import { fromUnits } from "./format.js";
import { Fund, funds, type CrankView, type FundInfo, type FundSnapshot } from "./fund.js";
import type { NetworkCost } from "./fees.js";
import type { MochlosNetwork } from "./network.js";
import { Notes, type Note } from "./notes.js";
import { Reflector } from "./oracle.js";
import { rpcServer } from "./read.js";

export type JobAction = "rebalance" | "ripcord" | "unwind" | "settle" | "none";

export interface Job {
  id: string;
  /** Fund key or "note 12". */
  target: string;
  label: string;
  action: JobAction;
  /** Why it is (or is not) open, in plain words. */
  why: string;
  /** USDC the caller earns, as quoted by the contract; 0 when the call pays nothing. */
  bounty: number;
  fund?: FundInfo;
  snap?: FundSnapshot;
  crank?: CrankView;
  note?: Note;
  error?: string;
}

const x = (v: bigint) => `${Math.abs(fromUnits(v)).toFixed(2)}x`;

function fundJob(info: FundInfo, snap: FundSnapshot, crank: CrankView): Job {
  const base = { id: info.id, target: info.key, label: info.name, fund: info, snap, crank, bounty: fromUnits(crank.bounty) };
  if (snap.wind_down) {
    return snap.debt > 0n
      ? { ...base, action: "unwind", bounty: 0, why: "Winding down: its debt can be unwound" }
      : { ...base, action: "none", bounty: 0, why: "Wound down" };
  }
  if (!snap.fresh) return { ...base, action: "none", bounty: 0, why: "Reflector price is older than 15 minutes" };
  const at = `at ${x(snap.leverage)}, target ${Math.abs(info.target)}x`;
  switch (crank.due) {
    case "ripcord":
      return { ...base, action: "ripcord", why: `Past the ripcord, ${at}` };
    case "band":
      return { ...base, action: "rebalance", why: `Outside its band, ${at}` };
    case "schedule":
      return { ...base, action: "rebalance", why: `Drifted, ${at}` };
    default:
      return { ...base, action: "none", bounty: 0, why: `On target, ${x(snap.leverage)}` };
  }
}

/** Every fund and open note, with what can be done about it now. Reads only. */
export async function scan(net: MochlosNetwork): Promise<Job[]> {
  const fundJobs = funds(net).map(async (info): Promise<Job> => {
    try {
      const f = await Fund.connect(net, info);
      const [snap, crank] = await Promise.all([f.snapshot(), f.crank()]);
      return fundJob(info, snap, crank);
    } catch (e) {
      return { id: info.id, target: info.key, label: info.name, action: "none", bounty: 0, why: "Could not read this fund", fund: info, error: (e as Error).message };
    }
  });
  const notes = await Notes.connect(net);
  const ids = await notes.openNotes();
  const now = Date.now() / 1000;
  const noteJobs = ids.map(async (raw): Promise<Job> => {
    const id = BigInt(raw);
    const base = { id: `note-${id}`, target: `note ${id}`, label: `Note #${id}`, bounty: 0 };
    try {
      const note = await notes.note(id);
      if (Number(note.expiry) > now) return { ...base, note, action: "none", why: "Not expired yet" };
      // a note settles on the first Reflector price at or after its expiry
      const slot = Math.ceil(Number(note.expiry) / 300) * 300;
      const last = await (await Reflector.of(net, note.market)).last();
      if (!last || Number(last.timestamp) < slot) return { ...base, note, action: "none", why: "Expired, waiting for Reflector's price" };
      return { ...base, note, action: "settle", why: "Expired: anyone can settle it" };
    } catch (e) {
      return { ...base, action: "none", why: "Could not read this note", error: (e as Error).message };
    }
  });
  return Promise.all([...fundJobs, ...noteJobs]);
}

export interface Done extends Sent<bigint> {
  /** Leverage after a crank, or USDC paid to the owner of a settled note. */
  outcome: string;
}

export interface Receipt {
  /** Leverage around the crank, magnitude. */
  before: number;
  after: number;
  /** USDC the fund paid the caller. */
  bounty: number;
}

/** What a crank did, read back from the event the fund emitted. Null for calls that are not cranks. */
export async function receipt(net: MochlosNetwork, txHash: string): Promise<Receipt | null> {
  const { sequence } = await rpcServer(net).getLatestLedger();
  const { events } = await readEvents(net, sequence - 60);
  const e = events.find((x) => x.tx === txHash && x.levBefore !== undefined);
  return e ? { before: Math.abs(e.levBefore!), after: Math.abs(e.levAfter!), bounty: e.bounty ?? 0 } : null;
}

/**
 * What sending this job from `signer` would cost in network fees right now. The simulation runs from the signer's own
 * account, as the real call does: from any other account testnet also prices a signature record the call never writes.
 */
export async function jobCost(net: MochlosNetwork, signer: Signer, job: Job): Promise<NetworkCost> {
  if (job.action === "settle") return (await Notes.connect(net, signer)).h.cost("settle", { id: job.note!.id });
  if (job.action === "none" || !job.fund) throw new Error(`${job.target}: nothing to do`);
  return (await Fund.connect(net, job.fund, signer)).h.cost(job.action, { caller: signer.publicKey });
}

/** Sends the job's transaction from `signer` and waits for it to land. */
export async function runJob(net: MochlosNetwork, signer: Signer, job: Job): Promise<Done> {
  if (job.action === "settle") {
    const r = await (await Notes.connect(net, signer)).settle(job.note!.id);
    const paid = fromUnits(BigInt(r.result));
    return { ...r, outcome: paid > 0 ? `paid the holder ${paid.toFixed(4)} USDC` : "the price did not move its way, so it paid nothing" };
  }
  if (job.action === "none" || !job.fund) throw new Error(`${job.target}: nothing to do`);
  const f = await Fund.connect(net, job.fund, signer);
  if (job.action === "ripcord") {
    const r = await f.ripcord(signer.publicKey);
    return { ...r, outcome: `bounty ${fromUnits(BigInt(r.result)).toFixed(4)} USDC` };
  }
  const r = job.action === "unwind" ? await f.unwind(signer.publicKey) : await f.rebalance(signer.publicKey);
  return { ...r, outcome: `leverage now ${x(BigInt(r.result))}` };
}
