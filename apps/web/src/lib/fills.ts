/** What really traded in our contract, by anybody: read from its events, the newest first. */
import { rpcServer, type TradePosition } from "@mochlos/sdk";
import { scValToNative, xdr, type rpc } from "@stellar/stellar-sdk";
import { useMemo } from "react";
import { NET } from "./chain";
import { connect } from "./desk";
import { n7, px } from "./format";
import { useLive } from "./store";
import { TRADE_ID } from "./ticks";

export interface Fill {
  key: string;
  ticker: string;
  /** Opening a long and closing a short buy. */
  buy: boolean;
  /** "Opened" or "Closed", with the side of the position. */
  open: boolean;
  long: boolean;
  price: number;
  /** Dollars. */
  size: number;
  /** Unix seconds of the tick it filled at. */
  at: number;
  tx: string;
}
const DAY = 17_280;
const SCAN = 10_000;
const topic = (v: string) => xdr.ScVal.scvSymbol(v).toXDR("base64");
const known = new Map<string, Fill>();
let upto = 0;
/** Which way a position went doesn't change, and a closing event doesn't say it. */
const ways = new Map<bigint, boolean>();

async function read(): Promise<Fill[]> {
  const server = rpcServer(NET);
  const { latestLedger: latest, oldestLedger: oldest } = await server.getHealth();
  const filters: rpc.Api.EventFilter[] = ["trade_open", "trade_close"].map((name) => ({ type: "contract", contractIds: [TRADE_ID!], topics: [[topic("mochlos"), topic(name), "*"]] }));
  const from = upto || Math.max(oldest + 50, latest - 7 * DAY);
  const slices: Promise<rpc.Api.EventResponse[]>[] = [];
  for (let s = from; s <= latest; s += SCAN) slices.push(server.getEvents({ startLedger: s, endLedger: Math.min(s + SCAN, latest + 1), filters, limit: 1000 }).then((r) => r.events));
  const events = (await Promise.all(slices)).flat().map((e) => ({ e, open: String(scValToNative(e.topic[1])) === "trade_open", v: scValToNative(e.value) as { id: bigint; ticker: string; long?: boolean; size: bigint; entry?: bigint; price?: bigint; at: bigint } }));
  for (const { v } of events) if (v.long !== undefined) ways.set(v.id, v.long);
  const ask = [...new Set(events.map(({ v }) => v.id).filter((id) => !ways.has(id)))];
  if (ask.length) for (const p of await (await connect()).positionsAt(ask)) ways.set(p.id, p.long);
  for (const { e, open, v } of events) {
    const long = ways.get(v.id);
    if (long === undefined) continue;
    known.set(e.id, { key: e.id, ticker: String(v.ticker), open, long, buy: open === long, price: px(open ? v.entry : v.price), size: n7(v.size), at: Number(v.at), tx: e.txHash });
  }
  upto = latest;
  return [...known.values()].sort((a, b) => b.at - a.at || (a.key < b.key ? 1 : -1));
}
export const useFills = () => useLive(TRADE_ID ? "trade-fills" : null, read, 12_000);

/** All fees the contract ever took from positions, and since when, from its own records of every position. */
export interface Earned {
  fees: number;
  /** Unix seconds of the first position. */
  since: number;
  count: number;
  /** Dollars of all positions when they opened. */
  size: number;
  /** The sum after each position: [unix seconds, dollars]. */
  line: [number, number][];
}
/** What ended in each contract: it never changes again. */
const ended = new Map<string, Map<bigint, TradePosition>>();
async function readAll(contract: string): Promise<TradePosition[]> {
  const t = await connect(undefined, contract), over = ended.get(contract) ?? new Map<bigint, TradePosition>();
  ended.set(contract, over);
  const ids = Array.from({ length: Number(await t.nextId()) - 1 }, (_, i) => BigInt(i + 1)).filter((id) => !over.has(id));
  const live: TradePosition[] = [];
  for (const p of ids.length ? await t.positionsAt(ids) : []) Number(p.ended) ? over.set(p.id, p) : live.push(p);
  return [...over.values(), ...live].filter((p) => p.opened > 0n).sort((a, b) => last(a) - last(b));
}
const last = (p: TradePosition) => Number(p.ended) || Number(p.opened);
function earnedOf(all: TradePosition[]): Earned {
  let fees = 0;
  const line = all.map((p): [number, number] => [last(p), (fees += n7(p.fees))]);
  return {
    fees,
    line,
    since: all.length ? Math.min(...all.map((p) => Number(p.opened))) : 0,
    count: all.length,
    size: all.reduce((a, p) => a + (n7(p.put) * p.leverage) / 100, 0),
  };
}
/** Of one market, or of all in this contract. */
export function useEarned(contract = TRADE_ID, ticker?: string): Earned | undefined {
  const all = useLive(contract ? `trade-earned:${contract}` : null, () => readAll(contract!), 30_000).data;
  return useMemo(() => all && earnedOf(ticker ? all.filter((p) => p.ticker === ticker) : all), [all, ticker]);
}
