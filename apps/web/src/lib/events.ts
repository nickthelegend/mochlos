/**
 * The activity log: live contract events from Soroban RPC (mint, redeem,
 * rebalance, ripcord, wind-down, note buys and settlements, vault moves)
 * plus the repo's own deployment and keeper logs, bundled at build time.
 */
import { rpc, scValToNative } from "@stellar/stellar-sdk";
import { FUNDS, NET } from "./chain";
import { useLive } from "./store";

/** First ledger of the current deployment (fund + notes contracts went live after it). */
export const DEPLOY_LEDGER = 6_300_330;

export type EventKind =
  | "ROUTINE"
  | "RIPCORD"
  | "UNWIND"
  | "WIND-DOWN"
  | "SETTLE"
  | "MINT"
  | "REDEEM"
  | "NOTE BUY"
  | "VAULT"
  | "SETUP"
  | "KEEPER";

export interface LogRow {
  id: string;
  at: Date;
  kind: EventKind;
  /** Fund key (XLM3L…), "notes" or "setup". */
  target: string;
  detail: string;
  levBefore?: number;
  levAfter?: number;
  bounty?: number;
  navPerShare?: number;
  leverage?: number;
  account?: string;
  tx: string;
  source: "chain" | "log";
}

const n7 = (v: unknown) => Number(BigInt(v as bigint)) / 1e7;
const short = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);

function fundKey(contractId: string) {
  return FUNDS.find((f) => f.id === contractId)?.key ?? (contractId === NET.d.notes ? "notes" : contractId.slice(0, 6));
}

export async function readChainEvents(): Promise<LogRow[]> {
  const server = new rpc.Server(NET.rpcUrl);
  const latest = await server.getLatestLedger();
  const ids = [...FUNDS.map((f) => f.id), NET.d.notes];
  const out: LogRow[] = [];
  let cursor: string | undefined;
  let start = DEPLOY_LEDGER;
  for (let page = 0; page < 12; page++) {
    let res: rpc.Api.GetEventsResponse;
    try {
      res = cursor
        ? await server.getEvents({ cursor, filters: [{ type: "contract", contractIds: ids }], limit: 200 })
        : await server.getEvents({ startLedger: start, filters: [{ type: "contract", contractIds: ids }], limit: 200 });
    } catch (e) {
      // the RPC only keeps a window of ledgers; start inside it
      const m = /ledger range: (\d+) - (\d+)/i.exec((e as Error).message);
      if (!cursor && m && page === 0) {
        start = Number(m[1]);
        continue;
      }
      throw e;
    }
    for (const ev of res.events) {
      const topics = ev.topic.map((t) => {
        try {
          return scValToNative(t);
        } catch {
          return null;
        }
      });
      if (topics[0] !== "mochlos") continue;
      const v = scValToNative(ev.value) as Record<string, unknown>;
      const target = fundKey(ev.contractId?.toString() ?? "");
      const base = { id: ev.id, at: new Date(ev.ledgerClosedAt), target, tx: ev.txHash, source: "chain" as const };
      switch (topics[1]) {
        case "mint":
          out.push({ ...base, kind: "MINT", account: String(topics[2]), detail: `${n7(v.usdc_in).toFixed(2)} USDC in · ${n7(v.shares).toFixed(2)} shares`, navPerShare: n7(v.nav_per_share), leverage: n7(v.leverage) });
          break;
        case "redeem":
          out.push({ ...base, kind: "REDEEM", account: String(topics[2]), detail: `${n7(v.shares).toFixed(2)} shares · ${n7(v.usdc_out).toFixed(2)} USDC out`, navPerShare: n7(v.nav_per_share), leverage: n7(v.leverage) });
          break;
        case "rebalance": {
          const kind = String(topics[2]) === "ripcord" ? "RIPCORD" : String(topics[2]) === "unwind" ? "UNWIND" : "ROUTINE";
          const before = n7(v.leverage_before);
          const after = n7(v.leverage_after);
          const bounty = n7(v.bounty);
          out.push({
            ...base,
            kind,
            account: String(v.caller ?? ""),
            levBefore: before,
            levAfter: after,
            bounty: bounty || undefined,
            leverage: after,
            detail: `${String(topics[2])} · ${before.toFixed(2)}× → ${after.toFixed(2)}×${bounty ? ` · bounty ${bounty.toFixed(4)} USDC` : ""}`,
          });
          break;
        }
        case "winddown":
          out.push({ ...base, kind: "WIND-DOWN", detail: v && (v as { on?: boolean }).on === false ? "wind-down off" : "wind-down on" });
          break;
        case "note_buy":
          out.push({ ...base, kind: "NOTE BUY", account: String(topics[2]), detail: `note #${String(v.id)} · ${String(v.market)} · premium ${n7(v.premium).toFixed(4)} USDC · max payout ${n7(v.max_payout).toFixed(2)} locked` });
          break;
        case "note_settle":
          out.push({ ...base, kind: "SETTLE", account: String(topics[2]), detail: `note #${String(v.id)} · paid ${n7(v.payout).toFixed(4)} USDC` });
          break;
        case "vault": {
          const usdc = n7(v.usdc);
          out.push({ ...base, kind: "VAULT", account: String(topics[2]), detail: `${usdc >= 0 ? "deposit" : "withdraw"} ${Math.abs(usdc).toFixed(2)} USDC · LP ${short(String(topics[2]))}` });
          break;
        }
      }
    }
    if (res.events.length < 200) break;
    cursor = res.cursor;
    if (res.latestLedger && res.events.at(-1) && res.events.at(-1)!.ledger >= latest.sequence) break;
  }
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}

export function useChainEvents() {
  return useLive("events", readChainEvents, 45_000);
}

// ---------------------------------------------------------------- repo logs (build time)

const raw = import.meta.glob("../../../../deployments/*.jsonl", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

function lines(name: string): Record<string, unknown>[] {
  const key = Object.keys(raw).find((k) => k.endsWith(`/${name}`));
  if (!key) return [];
  return raw[key]
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => {
      try {
        return JSON.parse(l) as Record<string, unknown>;
      } catch {
        return null;
      }
    })
    .filter((x): x is Record<string, unknown> => x !== null);
}

/** deployments/testnet-txs.jsonl: every deploy and setup transaction. */
export const DEPLOY_LOG: LogRow[] = lines("testnet-txs.jsonl")
  .filter((r) => typeof r.hash === "string")
  .map((r, i) => ({
    id: `deploy-${i}`,
    at: new Date(String(r.at)),
    kind: String(r.label).startsWith("keeper") ? ("KEEPER" as const) : ("SETUP" as const),
    target: "setup",
    detail: String(r.label),
    tx: String(r.hash),
    source: "log" as const,
  }))
  .reverse();

/** deployments/keeper-log.jsonl: keeper passes that sent a transaction (absent until the keeper first acts). */
export const KEEPER_LOG: LogRow[] = lines("keeper-log.jsonl")
  .filter((r) => typeof r.tx === "string" && r.tx)
  .map((r, i) => {
    const action = String(r.action);
    const kind: EventKind = action === "ripcord" ? "RIPCORD" : action === "settle" ? "SETTLE" : action === "unwind" ? "UNWIND" : "ROUTINE";
    return { id: `keeper-${i}`, at: new Date(String(r.at)), kind, target: String(r.target), detail: `${String(r.check)} · ${String(r.detail)}`, tx: String(r.tx), source: "log" as const };
  })
  .reverse();

/** Live chain rows first; logged keeper rows that the chain window already holds are dropped. */
export function mergeLogs(chain: LogRow[] | undefined, extra: LogRow[]): LogRow[] {
  const seen = new Set((chain ?? []).map((r) => r.tx));
  return [...(chain ?? []), ...extra.filter((r) => !seen.has(r.tx))].sort((a, b) => b.at.getTime() - a.at.getTime());
}
