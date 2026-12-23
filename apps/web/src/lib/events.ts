/**
 * The activity log. Contract events come from Soroban RPC through the SDK, on top
 * of the snapshot in deployments/events.jsonl (the RPC forgets after about a week).
 * The deployment log is bundled at build time.
 */
import { amount, FIRST_LEDGER, readEvents, type ChainEvent, type ChainEventKind } from "@mochlos/sdk";
import { NET } from "./chain";
import { useLive } from "./store";

export type EventKind = "ROUTINE" | "RIPCORD" | "UNWIND" | "WIND-DOWN" | "SETTLE" | "BOOKED" | "MINT" | "REDEEM" | "NOTE BUY" | "VAULT" | "SETUP";

export interface LogRow {
  id: string;
  at: Date;
  kind: EventKind;
  /** Fund key (XLM3L…), "notes" or "setup". */
  target: string;
  /** From the first notes contract. */
  first?: true;
  detail: string;
  levBefore?: number;
  levAfter?: number;
  bounty?: number;
  navPerShare?: number;
  leverage?: number;
  account?: string;
  noteId?: number;
  tx: string;
}

const KIND: Record<ChainEventKind, EventKind> = {
  mint: "MINT",
  redeem: "REDEEM",
  rebalance: "ROUTINE",
  ripcord: "RIPCORD",
  unwind: "UNWIND",
  "wind-down": "WIND-DOWN",
  "note-buy": "NOTE BUY",
  "note-settle": "SETTLE",
  "note-owed": "BOOKED",
  "note-refund": "SETTLE",
  "owed-paid": "SETTLE",
  vault: "VAULT",
};

const usdc = (v = 0, digits = 2) => `${amount(v, digits)} USDC`;

const signed = (v: number) => v.toFixed(2).replace("-", "−");

function detail(e: ChainEvent): string {
  switch (e.kind) {
    case "mint":
      return `${usdc(e.usdc)} in, ${amount(e.shares!, 2)} shares out`;
    case "redeem":
      return `${amount(e.shares!, 2)} shares in, ${usdc(e.usdc)} out`;
    case "rebalance":
    case "ripcord":
    case "unwind":
      return `${signed(e.levBefore!)}× to ${signed(e.levAfter!)}×${e.bounty ? `, bounty ${usdc(e.bounty, 4)}` : ""}`;
    case "wind-down":
      return e.on ? "Wind-down on" : "Wind-down off";
    case "note-buy":
      return `Note #${e.noteId} on ${e.market}: premium ${usdc(e.usdc, 4)}, ${usdc(e.maxPayout)} locked`;
    case "note-settle":
      return `Note #${e.noteId} paid ${e.usdc ? usdc(e.usdc, 4) : "nothing"}`;
    case "note-owed":
      return `Note #${e.noteId}: ${usdc(e.usdc, 4)} waits for its owner, who can't receive USDC yet`;
    case "note-refund":
      return `Note #${e.noteId}: no price for 7 days, ${usdc(e.usdc, 4)} premium back`;
    case "owed-paid":
      return `${usdc(e.usdc, 4)} that waited, paid to its owner`;
    case "vault":
      return `${e.usdc! >= 0 ? "Deposit" : "Withdrawal"} of ${usdc(Math.abs(e.usdc!))}`;
  }
}

const row = (e: ChainEvent): LogRow => ({
  id: e.id,
  at: new Date(e.at),
  kind: KIND[e.kind],
  target: e.target,
  first: e.first,
  detail: detail(e),
  levBefore: e.levBefore,
  levAfter: e.levBefore === undefined ? undefined : e.levAfter,
  bounty: e.bounty || undefined,
  navPerShare: e.navPerShare,
  leverage: e.levAfter,
  account: e.account,
  noteId: e.noteId,
  tx: e.tx,
});

const raw = import.meta.glob("../../../../deployments/*.jsonl", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

function lines<T>(name: string): T[] {
  const key = Object.keys(raw).find((k) => k.endsWith(`/${name}`));
  return key
    ? raw[key]
        .split("\n")
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l) as T)
    : [];
}

/** Events that were already on chain when this build was made. */
const SNAPSHOT = lines<ChainEvent>("events.jsonl");
const SNAPSHOT_LEDGER = SNAPSHOT.reduce((m, e) => Math.max(m, e.ledger), FIRST_LEDGER - 1);

export async function readChainEvents(): Promise<LogRow[]> {
  const { events } = await readEvents(NET, SNAPSHOT_LEDGER + 1);
  return sorted([...events, ...SNAPSHOT].map(row));
}

const sorted = (rows: LogRow[]) => rows.sort((a, b) => b.at.getTime() - a.at.getTime());
const FROM_BUILD = sorted(SNAPSHOT.map(row));

/** Live events on top of the snapshot; the snapshot shows at once while the RPC answers. */
export function useChainEvents() {
  const live = useLive("events", readChainEvents, 45_000);
  return { ...live, data: live.data ?? FROM_BUILD };
}

/** The newest crank that moved leverage by a visible amount. */
export function lastCrank(rows: LogRow[] | undefined, target?: string) {
  return rows?.find((r) => r.levBefore !== undefined && r.levAfter !== undefined && r.kind !== "UNWIND" && (!target || r.target === target));
}

/** The crank on one 3× fund that had the most to put back. */
export function biggestCrank(rows: LogRow[] | undefined, fund: string) {
  const drift = (r: LogRow) => Math.abs(Math.abs(r.levBefore!) - 3);
  return rows?.filter((r) => r.target === fund && r.levBefore !== undefined && r.levAfter !== undefined && r.kind !== "UNWIND").sort((a, b) => drift(b) - drift(a))[0];
}

/** deployments/testnet-txs.jsonl: every deploy and setup transaction. */
export const DEPLOY_LOG: LogRow[] = lines<{ label: string; hash: string; at: string }>("testnet-txs.jsonl")
  .map((r, i) => ({ id: `deploy-${i}`, at: new Date(r.at), kind: "SETUP" as const, target: "setup", detail: r.label, tx: r.hash }))
  .reverse();

export function mergeLogs(chain: LogRow[] | undefined, extra: LogRow[]): LogRow[] {
  const seen = new Set((chain ?? []).map((r) => r.tx));
  return sorted([...(chain ?? []), ...extra.filter((r) => !seen.has(r.tx))]);
}
