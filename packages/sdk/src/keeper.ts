/**
 * The keeper's job list, shared by the command line keeper and the one in the
 * browser. Every job is a permissionless contract call: any funded account can send it.
 */
import { notesContractOf, notesContracts, oldNotes } from "./both-notes.js";
import type { Sent, Signer } from "./chain.js";
import { readEvents } from "./events.js";
import { amount, fromUnits } from "./format.js";
import { Fund, funds, type CrankView, type FundInfo, type FundSnapshot } from "./fund.js";
import type { NetworkCost } from "./fees.js";
import { REFLECTOR, type MochlosNetwork } from "./network.js";
import { Notes, type Note } from "./notes.js";
import { PriceFeed } from "./oracle.js";
import { rpcServer } from "./read.js";

export type JobAction = "rebalance" | "ripcord" | "unwind" | "settle" | "refund" | "none";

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
  if (!snap.fresh) return { ...base, action: "none", bounty: 0, why: "No fresh price, so it waits" };
  const at = `at ${x(snap.leverage)}, target ${Math.abs(info.target)}x`;
  switch (crank.due) {
    case "ripcord":
      return { ...base, action: "ripcord", why: `Past its emergency line, ${at}` };
    case "band":
      return { ...base, action: "rebalance", why: `Outside its band, ${at}` };
    case "schedule":
      return { ...base, action: "rebalance", why: `Drifted, ${at}` };
    default:
      return { ...base, action: "none", bounty: 0, why: `On target, ${x(snap.leverage)}` };
  }
}

/** How long after its end the second contract lets a note without a price be refunded, and a minute for the ledger's clock. */
const REFUND_AFTER = 7 * 86_400 + 60;

/**
 * What can be done about an open note. `last`: when its feed's newest price is from (Unix seconds), undefined when there is none or
 * the feed fails. `old`: it is in the first contract, which knows no refund.
 */
export function noteDue(expiry: number, last: number | undefined, now: number, old: boolean): Pick<Job, "action" | "why"> {
  if (expiry > now) return { action: "none", why: "Not expired yet" };
  // a note settles on the first price at or after its expiry
  if (last !== undefined && last >= Math.ceil(expiry / 300) * 300) return { action: "settle", why: "Expired: anyone can settle it" };
  if (!old && now >= expiry + REFUND_AFTER) return { action: "refund", why: "No price for 7 days: anyone can send the premium back" };
  return { action: "none", why: "Expired, waiting for its price" };
}

/** The open notes of one contract. One that can't be read doesn't stop the work on the other. */
async function noteJobs(net: MochlosNetwork, contract: string): Promise<Job[]> {
  const old = contract === oldNotes(net);
  let notes: Notes, ids: (number | bigint)[];
  try {
    notes = await Notes.connect(net, undefined, contract);
    ids = await notes.openNotes();
  } catch (e) {
    const target = `notes ${contract.slice(0, 4)}…${contract.slice(-4)}`;
    return [{ id: `notes-${contract}`, target, label: "Notes", action: "none", bounty: 0, why: "Could not read the open notes", error: (e as Error).message }];
  }
  return Promise.all(
    ids.map(async (raw): Promise<Job> => {
      const id = BigInt(raw), now = Date.now() / 1000;
      const base = { id: `note-${id}`, target: `note ${id}`, label: `Note #${id}`, bounty: 0 };
      try {
        const note = await notes.note(id), expiry = Number(note.expiry);
        let last: number | undefined;
        if (expiry <= now)
          try {
            const p = await (await PriceFeed.of(net, note.market)).last();
            last = p ? Number(p.timestamp) : undefined;
          } catch (e) {
            // a feed that is gone for good is no reason to keep the premium
            if (noteDue(expiry, undefined, now, old).action !== "refund") throw e;
          }
        return { ...base, note, ...noteDue(expiry, last, now, old) };
      } catch (e) {
        return { ...base, action: "none", why: "Could not read this note", error: (e as Error).message };
      }
    }),
  );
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
  const [f, n] = await Promise.all([Promise.all(fundJobs), Promise.all(notesContracts(net).map((c) => noteJobs(net, c)))]);
  return [...f, ...n.flat()];
}

export interface Done extends Sent<bigint> {
  /** Leverage after a crank, or USDC for the owner of a note. */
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
  if (job.action === "settle" || job.action === "refund") return (await Notes.connect(net, signer, notesContractOf(net, job.note!.id))).h.cost(job.action, { id: job.note!.id });
  if (job.action === "none" || !job.fund) throw new Error(`${job.target}: nothing to do`);
  return (await Fund.connect(net, job.fund, signer)).h.cost(job.action, { caller: signer.publicKey });
}

export interface Worth {
  cost: NetworkCost;
  /** The network fee in dollars, at Reflector's prices. */
  fee: number;
  /** What the fund pays for the turn, in dollars. */
  pay: number;
  /** Dollars the fund would have to hold for the pay to cover the fee, with today's drift. Undefined: the turn pays nothing. */
  breakEven?: number;
  /** The fund is in danger, or somebody is waiting for their money: it has to be done whatever it costs. */
  needed: boolean;
  /** A keeper that minds its money sends it. */
  go: boolean;
}

/** Leverage above the band is a fund on its way to Blend's line. Below it a fund only moves too little. */
const inDanger = (job: Job) => job.action === "ripcord" || job.action === "unwind" || (!!job.snap && !!job.fund && Math.abs(fromUnits(job.snap.leverage)) > Math.max(...job.fund.band.map(Math.abs)));

/** What sending `job` from `signer` earns and costs right now. The fee is the simulation's, a little above what the network keeps. */
export async function jobWorth(net: MochlosNetwork, signer: Signer, job: Job): Promise<Worth> {
  const feed = async (ticker: string) => {
    const p = await (await PriceFeed.connect(net, REFLECTOR.external, ticker)).last();
    if (!p) throw new Error(`Reflector has no ${ticker} price`);
    return Number(p.price) / 1e14;
  };
  const [cost, xlmUsd, usdcUsd] = await Promise.all([jobCost(net, signer, job), feed("XLM"), feed("USDC")]);
  return worth(job, cost, xlmUsd, usdcUsd);
}

/** `jobWorth` without the reads. Prices in dollars. */
export function worth(job: Job, cost: NetworkCost, xlmUsd: number, usdcUsd: number): Worth {
  const fee = fromUnits(cost.fee) * xlmUsd;
  const pay = job.bounty * usdcUsd;
  const size = job.snap ? fromUnits(job.snap.nav) : 0;
  const needed = job.action === "settle" || job.action === "refund" || inDanger(job);
  // the pay is a share of the trade, and the trade a share of the fund, so it grows with the fund; the fee does not
  return { cost, fee, pay, breakEven: pay > 0 && size > 0 ? (size * fee) / pay : undefined, needed, go: needed || pay >= fee };
}

/** Settles or refunds a note, and says whether its owner has the money or is owed it. */
async function endNote(net: MochlosNetwork, signer: Signer, { id, owner }: Note, how: "settle" | "refund"): Promise<Done> {
  const notes = await Notes.connect(net, signer, notesContractOf(net, id));
  const before = await notes.owed(owner);
  const r = await notes[how](id);
  const usdc = BigInt(r.result);
  if (!usdc) return { ...r, outcome: "the price did not move its way, so it paid nothing" };
  const what = how === "settle" ? "" : " of premium";
  const booked = (await notes.owed(owner)) > before;
  return { ...r, outcome: booked ? `booked ${amount(fromUnits(usdc))} USDC${what} for the holder, whose account can't receive USDC yet` : `paid the holder ${amount(fromUnits(usdc))} USDC${what}` };
}

/** Sends the job's transaction from `signer` and waits for it to land. */
export async function runJob(net: MochlosNetwork, signer: Signer, job: Job): Promise<Done> {
  if (job.action === "settle" || job.action === "refund") return endNote(net, signer, job.note!, job.action);
  if (job.action === "none" || !job.fund) throw new Error(`${job.target}: nothing to do`);
  const f = await Fund.connect(net, job.fund, signer);
  if (job.action === "ripcord") {
    const r = await f.ripcord(signer.publicKey);
    return { ...r, outcome: `bounty ${amount(fromUnits(BigInt(r.result)))} USDC` };
  }
  const r = job.action === "unwind" ? await f.unwind(signer.publicKey) : await f.rebalance(signer.publicKey);
  return { ...r, outcome: `leverage now ${x(BigInt(r.result))}` };
}
