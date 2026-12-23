/**
 * The contracts' own event history. Soroban RPC scans 10,000 ledgers per call and
 * keeps about a week, so a range is read in parallel slices, and anything older
 * comes from the snapshot in deployments/events.jsonl (scripts/snapshot-events.ts).
 */
import { rpc, scValToNative } from "@stellar/stellar-sdk";
import { notesContracts, oldNotes } from "./both-notes.js";
import { fromUnits } from "./format.js";
import { funds } from "./fund.js";
import type { MochlosNetwork } from "./network.js";
import { rpcServer } from "./read.js";

/** First ledger of the first deployment. */
export const FIRST_LEDGER = 6_300_330;
const SCAN = 10_000;
/** The RPC takes at most five contract ids per filter. */
const IDS_PER_FILTER = 5;

export type ChainEventKind = "mint" | "redeem" | "rebalance" | "ripcord" | "unwind" | "wind-down" | "note-buy" | "note-settle" | "note-owed" | "note-refund" | "owed-paid" | "vault";

/** One event, amounts already in USDC / shares / multiples. Plain JSON, so it can be stored. */
export interface ChainEvent {
  id: string;
  ledger: number;
  /** ISO time the ledger closed. */
  at: string;
  tx: string;
  kind: ChainEventKind;
  /** Fund key, or "notes". */
  target: string;
  /** From the first notes contract, which sells nothing any more. */
  first?: true;
  /** Who minted, redeemed, cranked, bought or deposited. */
  account?: string;
  usdc?: number;
  shares?: number;
  navPerShare?: number;
  levBefore?: number;
  levAfter?: number;
  bounty?: number;
  /** What opened a crank on a version 2 fund: "schedule" or "band". */
  trigger?: string;
  noteId?: number;
  market?: string;
  maxPayout?: number;
  on?: boolean;
}

const n7 = (v: unknown) => fromUnits(BigInt(v as bigint));

function decode(ev: rpc.Api.EventResponse, targets: Map<string, string>, first?: string): ChainEvent | null {
  const topics = ev.topic.map((t) => scValToNative(t) as unknown);
  if (topics[0] !== "mochlos") return null;
  const v = scValToNative(ev.value) as Record<string, unknown>;
  const base = { id: ev.id, ledger: ev.ledger, at: ev.ledgerClosedAt, tx: ev.txHash, target: targets.get(ev.contractId?.toString() ?? "") ?? "unknown", ...(ev.contractId?.toString() === first && { first: true as const }) };
  const account = typeof topics[2] === "string" ? topics[2] : undefined;
  switch (topics[1]) {
    case "mint":
      return { ...base, kind: "mint", account, usdc: n7(v.usdc_in), shares: n7(v.shares), navPerShare: n7(v.nav_per_share), levAfter: n7(v.leverage) };
    case "redeem":
      return { ...base, kind: "redeem", account, usdc: n7(v.usdc_out), shares: n7(v.shares), navPerShare: n7(v.nav_per_share), levAfter: n7(v.leverage) };
    case "rebalance": {
      const why = String(topics[2]);
      const kind = why === "ripcord" ? "ripcord" : why === "unwind" ? "unwind" : "rebalance";
      return { ...base, kind, account: v.caller ? String(v.caller) : undefined, levBefore: n7(v.leverage_before), levAfter: n7(v.leverage_after), bounty: n7(v.bounty), trigger: why };
    }
    case "winddown":
      return { ...base, kind: "wind-down", on: v.on !== false };
    case "note_buy":
      return { ...base, kind: "note-buy", account, noteId: Number(v.id), market: String(v.market), usdc: n7(v.premium), maxPayout: n7(v.max_payout) };
    case "note_settle":
      return { ...base, kind: "note-settle", account, noteId: Number(v.id), usdc: n7(v.payout) };
    case "note_owed":
      return { ...base, kind: "note-owed", account, noteId: Number(v.id), usdc: n7(v.usdc) };
    case "note_refund":
      return { ...base, kind: "note-refund", account, noteId: Number(v.id), usdc: n7(v.usdc) };
    case "owed_paid":
      return { ...base, kind: "owed-paid", account, usdc: n7(v.usdc) };
    case "vault":
      return { ...base, kind: "vault", account, usdc: n7(v.usdc) };
    default:
      return null;
  }
}

/** Every Mochlos event from `from` (clamped to what the RPC still keeps) to the latest ledger, newest first. */
export async function readEvents(net: MochlosNetwork, from = FIRST_LEDGER): Promise<{ events: ChainEvent[]; latest: number }> {
  const server = rpcServer(net);
  const health = await server.getHealth();
  const { latestLedger: latest, oldestLedger: oldest } = health;
  const targets = new Map(funds(net).map((f) => [f.id, f.key]));
  for (const id of notesContracts(net)) targets.set(id, "notes");
  const ids = [...targets.keys()];
  const filters: rpc.Api.EventFilter[] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_FILTER) filters.push({ type: "contract", contractIds: ids.slice(i, i + IDS_PER_FILTER) });

  const slice = async (start: number, end: number) => {
    const out: rpc.Api.EventResponse[] = [];
    let page = await server.getEvents({ startLedger: start, endLedger: end, filters, limit: 1000 });
    out.push(...page.events);
    while (page.events.length === 1000) {
      page = await server.getEvents({ cursor: page.cursor, filters, limit: 1000 });
      out.push(...page.events.filter((e) => e.ledger < end));
    }
    return out;
  };
  const slices: Promise<rpc.Api.EventResponse[]>[] = [];
  // a little inside the window: the oldest ledger can fall out while we ask
  for (let s = Math.max(from, oldest + 50); s <= latest; s += SCAN) slices.push(slice(s, Math.min(s + SCAN, latest + 1)));
  const raw = (await Promise.all(slices)).flat();
  const events = raw.map((e) => decode(e, targets, oldNotes(net))).filter((e): e is ChainEvent => e !== null);
  return { events: events.sort((a, b) => (a.id < b.id ? 1 : -1)), latest };
}
