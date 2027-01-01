/**
 * The trading contract as the page sees it: markets and pool, the visitor's own orders and positions, and what they can
 * do with them. Nobody's order depends on our server: when it stays silent the page brings the price itself.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  askJob,
  firstTick,
  lineOf,
  mostNow,
  poolWorth,
  rpcServer,
  Trade,
  TRADE,
  tradeJob,
  TradeState,
  TradeWhy,
  worthAt,
  type Sent,
  type Tick,
  type TickPrice,
  type TradeAsk,
  type TradeBook,
  type TradeJob,
  type TradeMarket,
  type TradePool,
  type TradePosition,
} from "@mochlos/sdk";
import { Address, scValToNative, xdr, type rpc } from "@stellar/stellar-sdk";
import { NET } from "./chain";
import { n7, px } from "./format";
import { why } from "./net";
import { invalidate, useLive } from "./store";
import { fetchTick, now, recent, TRADE_ID } from "./ticks";
import { blankMarket, MIN_LEV, type Market } from "./trade";
import { useWallet } from "./wallet";

// ---------------------------------------------------------------- markets and pool

export interface Desk {
  pool: TradePool;
  markets: Record<string, { market: TradeMarket; book: TradeBook }>;
}
async function readDesk(): Promise<Desk> {
  const t = await Trade.connect(NET);
  const [pool, markets] = await Promise.all([t.pool(), t.markets()]);
  return { pool, markets: Object.fromEntries(markets.map((m) => [m.market.ticker, m])) };
}
export const useDesk = () => useLive(TRADE_ID ? "trade-desk" : null, readDesk, 20_000);

/** The market with the contract's settings, once they are known. */
export function withRules(m: Market, d?: Desk): Market {
  const c = d?.markets[m.id]?.market;
  return c ? { ...m, read: true, max: Math.floor(c.max_leverage / 100), spreadBps: c.spread_bps, toleranceBps: c.tolerance_bps } : m;
}
const SAVED = `mochlos:markets:${TRADE_ID}`;
/** The list of the last visit, so that a page has its markets before the contract has answered. */
const saved: Market[] | undefined = (() => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SAVED) ?? "null");
    return Array.isArray(v) && v.length && v.every((m) => typeof m?.id === "string" && Number.isFinite(m?.max)) ? (v as Market[]) : undefined;
  } catch {
    return undefined;
  }
})();
/** Every market the contract lists, in its order, with its own maximum. Undefined until it has answered for the first time. */
export function useMarkets(): Market[] | undefined {
  const d = useDesk().data;
  return useMemo(() => {
    if (!d) return saved;
    const list = Object.keys(d.markets).map((id) => withRules(blankMarket(id), d)).filter((m) => m.max >= MIN_LEV);
    try {
      localStorage.setItem(SAVED, JSON.stringify(list));
    } catch {
      /* next time it is read again */
    }
    return list;
  }, [d]);
}
/** The largest stake the pool takes on a side now, in whole dollars. 0: that side is full. */
export function mostStake(d: Desk, id: string, long: boolean, lev: number): number {
  const m = d.markets[id];
  return m ? Math.floor(n7(mostNow(d.pool, m.market, m.book, long, Math.round(lev * 100)).stake)) : 0;
}

/** What the pool is worth at a tick, as the contract counts it. Undefined: a deposit, while something open has no price. */
export const poolAt = (d: Desk, tick: Tick | undefined, deposit: boolean) => poolWorth(d.pool, Object.values(d.markets), tick, now(), deposit);
/** What couldn't be paid out to an account that had no room for USDC at that moment. */
export const useOwed = (address?: string) => useLive(TRADE_ID && address ? `trade-owed:${address}` : null, async () => n7(await (await Trade.connect(NET)).owed(address!)), 60_000);
/** From when on other reporters' keys count, in unix seconds. 0: none are announced. */
export const useNewKeys = () => useLive(TRADE_ID ? "trade-keys" : null, async () => Number((await (await Trade.connect(NET)).keys()).from), 300_000);
export const useLp = (address?: string) => useLive(TRADE_ID && address ? `trade-lp:${address}` : null, async () => (await Trade.connect(NET)).lp(address!), CALM);

// ---------------------------------------------------------------- one trader's

const HURRY = 3_000;
const CALM = 15_000;
/** Something about it is about to change. */
export const moving = (p: TradePosition) => p.state === TradeState.Waiting || (p.state === TradeState.Open && p.closing_bps > 0);

export function useMine(address?: string, checking = false) {
  const [every, setEvery] = useState(CALM);
  const live = useLive(TRADE_ID && address ? `trade-mine:${address}` : null, async () => (await Trade.connect(NET)).positionsOf(address!), every);
  const fast = checking || !!live.data?.some(moving);
  useEffect(() => setEvery(fast ? HURRY : CALM), [fast]);
  return live;
}
/** What ended. Read again at once when one leaves the list of open ones. */
export function usePast(address?: string, mine?: TradePosition[]) {
  const live = useLive(TRADE_ID && address ? `trade-past:${address}` : null, async () => (await Trade.connect(NET)).pastOf(address!), CALM);
  const { reload } = live;
  const open = mine?.map((p) => p.id).join();
  const was = useRef(open);
  useEffect(() => {
    if (was.current && was.current !== open) void reload();
    was.current = open;
  }, [open, reload]);
  return live;
}

export interface Standing {
  /** What it would bring now in all, against all that was put in. Every fee is in it. */
  result: number;
  part: number;
  left: number;
  liq: number;
  /** How far the liquidation price is from here, and how much of the way from the opening is left. */
  away: number;
  health: number;
}
/** What an open position is worth at this price. */
export function standing(p: TradePosition, now_: TickPrice): Standing {
  // where only two exchanges have a price, closing pays the worse one, and a liquidation has to be past the better one
  const price = now_.toOpen(p.long);
  const at = Math.floor(now()); // the contract counts whole seconds
  const w = worthAt(p, now_.toClose(p.long), at);
  const line = lineOf(p, at);
  const put = n7(p.put);
  const result = n7(w.left) + n7(p.paid) - put;
  const away = Math.abs(px(price) - px(line)) / px(price);
  const whole = Math.abs(px(p.entry) - px(line)) || 1;
  const past = p.long ? price <= line : price >= line;
  return { result, part: result / put, left: n7(w.left), liq: px(line), away: past ? 0 : away, health: past ? 0 : Math.min(1, Math.abs(px(price) - px(line)) / whole) };
}

export const sideOf = (p: Pick<TradePosition, "long">) => (p.long ? "Long" : "Short");
export const levOf = (p: Pick<TradePosition, "leverage">) => `${p.leverage / 100}×`;
/** Why it is over, in the words of the person it belonged to. */
export const WHY: Record<TradeWhy, string> = {
  [TradeWhy.Running]: "",
  [TradeWhy.Limit]: "The price had moved too far",
  [TradeWhy.NoTick]: "No price came in time",
  [TradeWhy.Full]: "The pool had no room",
  [TradeWhy.Exits]: "Already past take profit or stop loss",
  [TradeWhy.Cancelled]: "Cancelled",
  [TradeWhy.Asked]: "Closed",
  [TradeWhy.Take]: "Take profit",
  [TradeWhy.Stop]: "Stop loss",
  [TradeWhy.MaxWin]: "Won the most it can",
  [TradeWhy.Line]: "Liquidated",
  [TradeWhy.Refund]: "No price for 7 days, stake back as it was",
  [TradeWhy.Stopped]: "New positions were stopped",
  [TradeWhy.Locked]: "That money is locked behind open positions",
};

// ---------------------------------------------------------------- receipts

export interface Receipt {
  open?: string;
  /** The transaction that ended it, or gave the order back. */
  end?: string;
}
const DAY = 17_280;
const SCAN = 10_000;
const found = new Map<string, { upto: number; of: Map<string, Receipt> }>();
const topic = (v: string) => xdr.ScVal.scvSymbol(v).toXDR("base64");

/** The transactions behind a trader's positions, from the contract's events of the last week. */
async function readReceipts(owner: string): Promise<Map<string, Receipt>> {
  const server = rpcServer(NET);
  const { latestLedger: latest, oldestLedger: oldest } = await server.getHealth();
  const known = found.get(owner) ?? { upto: Math.max(oldest + 50, latest - 7 * DAY), of: new Map<string, Receipt>() };
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [TRADE_ID!], topics: [[topic("mochlos"), "*", new Address(owner).toScVal().toXDR("base64")]] }];
  const slices: Promise<rpc.Api.EventResponse[]>[] = [];
  for (let s = known.upto; s <= latest; s += SCAN) slices.push(server.getEvents({ startLedger: s, endLedger: Math.min(s + SCAN, latest + 1), filters, limit: 1000 }).then((r) => r.events));
  const of = new Map(known.of);
  for (const e of (await Promise.all(slices)).flat()) {
    const name = String(scValToNative(e.topic[1]));
    const key = { trade_open: "open", trade_close: "end", trade_back: "end" }[name] as keyof Receipt | undefined;
    if (!key) continue;
    const id = String((scValToNative(e.value) as { id: bigint }).id);
    of.set(id, { ...of.get(id), [key]: e.txHash });
  }
  found.set(owner, { upto: latest, of });
  return of;
}
/** What one account put into the pool, less what it took out, in USDC. Only when the events still tell of every share it has. */
async function readPut(owner: string): Promise<number | null> {
  const server = rpcServer(NET);
  const [{ latestLedger: latest, oldestLedger: oldest }, lp] = await Promise.all([server.getHealth(), Trade.connect(NET).then((t) => t.lp(owner))]);
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [TRADE_ID!], topics: [[topic("mochlos"), topic("trade_pool"), new Address(owner).toScVal().toXDR("base64")]] }];
  const slices: Promise<rpc.Api.EventResponse[]>[] = [];
  for (let s = Math.max(oldest + 50, latest - 7 * DAY); s <= latest; s += SCAN) slices.push(server.getEvents({ startLedger: s, endLedger: Math.min(s + SCAN, latest + 1), filters, limit: 1000 }).then((r) => r.events));
  const abs = (v: bigint) => (v < 0n ? -v : v);
  let usdc = 0n, shares = 0n;
  for (const e of (await Promise.all(slices)).flat()) {
    const v = scValToNative(e.value) as { usdc: bigint; shares: bigint };
    usdc += v.usdc;
    shares += v.usdc > 0n ? abs(v.shares) : -abs(v.shares);
  }
  return shares === lp.shares ? n7(usdc) : null;
}
export const usePut = (owner?: string) => useLive(TRADE_ID && owner ? `trade-put:${owner}` : null, () => readPut(owner!), 30_000);

/** `when` changes with the positions, so a receipt is looked up as soon as there can be a new one. */
export function useReceipts(owner: string | undefined, when: string) {
  const live = useLive(TRADE_ID && owner ? `trade-tx:${owner}` : null, () => readReceipts(owner!), 0);
  const { reload } = live;
  useEffect(() => {
    // the event is there a moment after the state
    const t = window.setTimeout(() => void reload(), 1_500);
    return () => window.clearTimeout(t);
  }, [when, reload]);
  return live.data;
}

// ---------------------------------------------------------------- what a trader does

export interface Acts {
  /** What is on its way, such as "open" or "close:12". */
  busy?: string;
  /** What went wrong, and with what. */
  error?: { key: string; text: string };
  clear: () => void;
  /** Resolves to what the contract answered, or to undefined when it didn't work; `error` says why. */
  run: <T>(key: string, job: (t: Trade, me: string) => Promise<Sent<T>>) => Promise<Sent<T> | undefined>;
}
export function useActs(): Acts {
  const w = useWallet();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<Acts["error"]>();
  const { signer, address } = w;
  const run = useCallback(
    async <T,>(key: string, job: (t: Trade, me: string) => Promise<Sent<T>>): Promise<Sent<T> | undefined> => {
      if (!signer || !address) return undefined;
      setBusy(key);
      setError(undefined);
      try {
        return await job(await Trade.connect(NET, signer), address);
      } catch (e) {
        setError({ key, text: why(e) });
        return undefined;
      } finally {
        setBusy(undefined);
        for (const k of ["trade-", "holdings:"]) invalidate(k);
      }
    },
    [signer, address],
  );
  return { busy, error, run, clear: useCallback(() => setError(undefined), []) };
}

/** Seconds that something may wait for our keeper before the page looks after it. */
const SILENT = 14;
const since = new Map<string, number>();
/** What a trader's own position is still waiting for although our keeper had the time to do it. */
export function leftUndone(p: TradePosition): TradeJob | undefined {
  const job = tradeJob(p, recent(), Math.floor(now()));
  // nobody has to liquidate themselves
  if (!job || job.do === "liquidate") return undefined;
  const key = `${p.id}:${p.asked}:${p.closing_bps}:${job.do}`;
  const from = since.get(key);
  if (from === undefined) since.set(key, now());
  return from !== undefined && now() - from >= SILENT ? job : undefined;
}
export function doIt(t: Trade, p: TradePosition, job: TradeJob, me: string): Promise<Sent<unknown>> {
  switch (job.do) {
    case "fill":
      return t.fill(p.id, job.tick, me);
    case "trigger":
      return t.trigger(p.id, job.tick, me);
    case "liquidate":
      return t.liquidate(p.id, job.first, job.second, me);
    case "cancel":
      return t.cancel(p.id);
    case "ask again":
      return t.askAgain(p.id);
    case "refund":
      return t.refund(p.id);
  }
}
/** With the test wallet the page does that by itself; any other wallet would have to ask first, so it gets a button. */
export function useHelper(list: TradePosition[] | undefined, acts: Acts) {
  const { isBurner } = useWallet();
  const turn = useRef({ list, acts });
  turn.current = { list, acts };
  const tried = useRef(new Map<bigint, number>());
  useEffect(() => {
    const t = window.setInterval(() => {
      const { list: mine = [], acts: a } = turn.current;
      for (const p of mine) {
        const first = firstTick(Number(p.asked));
        if (moving(p) && now() > first + 3 && now() < first + TRADE.window) void fetchTick(first);
        const job = leftUndone(p);
        if (!job || !isBurner || a.busy || now() - (tried.current.get(p.id) ?? 0) < 8) continue;
        tried.current.set(p.id, now());
        void a.run(`help:${p.id}`, (trade, me) => doIt(trade, p, job, me));
        return;
      }
    }, 2_000);
    return () => window.clearInterval(t);
  }, [isBurner]);
}

// ---------------------------------------------------------------- requests to the pool

/** What somebody asked of the pool and what waits for its tick. null: nothing. */
export const useAsk = (address?: string, waiting = false) => useLive(TRADE_ID && address ? `trade-ask:${address}` : null, async () => (await (await Trade.connect(NET)).ask(address!)) ?? null, waiting ? 3_000 : CALM);

/** How a request ended: the money moved, or it came back and why. */
export interface AskEnd {
  tx: string;
  deposit: boolean;
  usdc: number;
  shares: number;
  back?: TradeWhy;
}
/** Which request: by its transaction, or by the ledger time the contract keeps for it. */
export type AskOf = ({ tx: string } | { asked: bigint }) & Pick<TradeAsk, "usdc" | "shares" | "least">;
/**
 * From the contract's events of the last quarter of an hour: how this very request ended. Undefined: it hasn't yet. The event
 * server can be a moment behind, so an earlier request's ending must never pass for this one's. Nobody has two at a time.
 */
export async function askEnd(lp: string, of: AskOf): Promise<AskEnd | undefined> {
  const server = rpcServer(NET);
  const { latestLedger } = await server.getHealth();
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [TRADE_ID!], topics: [[topic("mochlos"), "*", new Address(lp).toScVal().toXDR("base64")]] }];
  const { events } = await server.getEvents({ startLedger: latestLedger - 180, filters, limit: 1000 });
  const abs = (v: bigint) => Math.abs(n7(v));
  let mine = false;
  for (const e of events) {
    const name = String(scValToNative(e.topic[1]));
    if ("asked" in of) mine = Date.parse(e.ledgerClosedAt) / 1000 >= Number(of.asked);
    else if (name === "trade_pool_ask") mine = e.txHash === of.tx;
    if (!mine || (name !== "trade_pool" && name !== "trade_pool_back")) continue;
    const v = scValToNative(e.value) as { usdc: bigint; shares: bigint; why?: number };
    return { tx: e.txHash, deposit: v.usdc > 0n, usdc: abs(v.usdc), shares: abs(v.shares), back: name === "trade_pool_back" ? (Number(v.why) as TradeWhy) : undefined };
  }
  return undefined;
}

/** A request whose tick went by and that nobody settled: the page can, like everybody. Asks for that tick if this page missed it. */
export function askUndone(a: TradeAsk, d: Desk): { tick?: Tick } | undefined {
  const first = firstTick(Number(a.asked));
  if (now() > first + 3 && now() < first + TRADE.window) void fetchTick(first);
  if (now() < first + SILENT) return undefined;
  const open = Object.values(d.markets).filter((m) => m.book.long.size + m.book.short.size > 0n);
  return askJob(a, open.map((m) => m.market.ticker), recent(), Math.floor(now()));
}
