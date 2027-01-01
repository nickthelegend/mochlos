/**
 * The trading contract as the page sees it: markets and pool, the visitor's own orders and positions, and what they can
 * do with them. Nobody's order depends on our server: when it stays silent the page brings the price itself.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  askJob,
  connectTrade,
  firstTick,
  lineOf,
  mostNow,
  poolWorth,
  rpcServer,
  Trade,
  TRADE,
  tradeJob,
  TradeState,
  TradePools,
  TradeWhy,
  worthAt,
  type DeskMarket,
  type MyPool,
  type NetworkCost,
  type PoolMoney,
  type Sent,
  type Signer,
  type Tick,
  type TickPrice,
  type TradeAsk,
  type TradeJob,
  type TradeCalls,
  type TradePosition,
} from "@mochlos/sdk";
import { Address, scValToNative, xdr, type rpc } from "@stellar/stellar-sdk";
import { NET } from "./chain";
import { n7, px } from "./format";
import { why } from "./net";
import { invalidate, useLive } from "./store";
import { LINE, now, ONE_LINE, POOLS, TRADE_ID, type TickLine } from "./ticks";
import { blankMarket, MIN_LEV, type Market } from "./trade";
import { useWallet } from "./wallet";

// ---------------------------------------------------------------- markets and pool

/** The contract this page trades in, whichever of the two it is. */
export const connect = (signer?: Signer, id = TRADE_ID) => connectTrade(NET, signer, id);

export interface Desk {
  /** Nobody can open a position now. */
  stopped: boolean;
  /** Each market with what is open on it, and the pool behind it: its own, or the one of all markets. */
  markets: Record<string, DeskMarket>;
}
async function readDesk(id: string): Promise<Desk> {
  const t = await connect(undefined, id);
  const [markets, stopped] = await Promise.all([t.desk(), t.stopped()]);
  return { stopped, markets: Object.fromEntries(markets.map((m) => [m.market.ticker, m])) };
}
export const useDesk = (id = TRADE_ID) => useLive(id ? `trade-desk:${id}` : null, () => readDesk(id!), 20_000);

/** One pool: the contract it is in, the ticks that are signed for that, and its market. Without a market it is behind all of them. */
export interface Place {
  id?: string;
  line: TickLine;
  ticker?: string;
}
/** The pool behind all markets. */
export const ONE: Place = { id: NET.d.trade, line: ONE_LINE };
/** The pool behind this market, on this page. */
export const placeOf = (ticker: string): Place => (POOLS ? { id: TRADE_ID, line: LINE, ticker } : ONE);
/** Names what is read of a pool for somebody. */
const at = (p: Place, what: string, who?: string) => (p.id && who ? `trade-${what}:${p.id}:${p.ticker ?? ""}:${who}` : null);

/** A pool's money and the markets it is behind. */
export interface Behind {
  pool: PoolMoney;
  markets: DeskMarket[];
}
export function behind(d: Desk | undefined, ticker?: string): Behind | undefined {
  const all = Object.values(d?.markets ?? {}), markets = ticker ? all.filter((m) => m.market.ticker === ticker) : all;
  return markets[0] && { pool: markets[0].pool, markets };
}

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
  return m ? Math.floor(n7(mostNow(m.pool, m.market, m.book, long, Math.round(lev * 100)).stake)) : 0;
}

/** What the pool is worth at a tick, as the contract counts it. Undefined: a deposit, while something open has no price. */
export const poolAt = (b: Behind, tick: Tick | undefined, deposit: boolean) => poolWorth(b.pool, b.markets, tick, now(), deposit);
/** What couldn't be paid out to an account that had no room for USDC at that moment. */
export const useOwed = (address?: string) => useLive(TRADE_ID && address ? `trade-owed:${address}` : null, async () => n7(await (await connect()).owed(address!)), 60_000);
/** From when on other reporters' keys count, in unix seconds. 0: none are announced. */
export const useNewKeys = () => useLive(TRADE_ID ? "trade-keys" : null, async () => Number((await (await connect()).keys()).from), 300_000);
export const useLp = (p: Place, address?: string) => useLive(at(p, "lp", address), async () => (await poolCalls(p)).lp(address!), CALM);
/** Every pool somebody has shares in or asked something of. */
export const useMyPools = (address?: string) =>
  useLive<MyPool[]>(
    POOLS && TRADE_ID && address ? `trade-mypools:${address}` : null,
    async () => {
      const t = await connect();
      return t instanceof TradePools ? t.mine(address!) : [];
    },
    CALM,
  );

// ---------------------------------------------------------------- one trader's

const HURRY = 3_000;
const CALM = 15_000;
/** Something about it is about to change. */
export const moving = (p: TradePosition) => p.state === TradeState.Waiting || (p.state === TradeState.Open && p.closing_bps > 0);

export function useMine(address?: string, checking = false) {
  const [every, setEvery] = useState(CALM);
  const live = useLive(TRADE_ID && address ? `trade-mine:${address}` : null, async () => (await connect()).positionsOf(address!), every);
  const fast = checking || !!live.data?.some(moving);
  useEffect(() => setEvery(fast ? HURRY : CALM), [fast]);
  return live;
}
/** What ended. Read again at once when one leaves the list of open ones. */
export function usePast(address?: string, mine?: TradePosition[]) {
  const live = useLive(TRADE_ID && address ? `trade-past:${address}` : null, async () => (await connect()).pastOf(address!), CALM);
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
/** What one account put into the pool, less what it took out, and the shares that came of it, by the contract's events of the last week. */
async function readPut(p: Place, owner: string): Promise<{ usdc: bigint; shares: bigint }> {
  const server = rpcServer(NET);
  const { latestLedger: latest, oldestLedger: oldest } = await server.getHealth();
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [p.id!], topics: [[topic("mochlos"), topic("trade_pool"), new Address(owner).toScVal().toXDR("base64")]] }];
  const slices: Promise<rpc.Api.EventResponse[]>[] = [];
  for (let s = Math.max(oldest + 50, latest - 7 * DAY); s <= latest; s += SCAN) slices.push(server.getEvents({ startLedger: s, endLedger: Math.min(s + SCAN, latest + 1), filters, limit: 1000 }).then((r) => r.events));
  const abs = (v: bigint) => (v < 0n ? -v : v);
  let usdc = 0n, shares = 0n;
  for (const e of (await Promise.all(slices)).flat()) {
    const v = scValToNative(e.value) as { ticker?: string; usdc: bigint; shares: bigint };
    if (v.ticker !== p.ticker) continue;
    usdc += v.usdc;
    shares += v.usdc > 0n ? abs(v.shares) : -abs(v.shares);
  }
  return { usdc, shares };
}
/** In dollars. Null while the events don't tell of exactly the shares it has: some are older, or the newest isn't there yet. */
export const putFor = (put: { usdc: bigint; shares: bigint } | undefined, shares: bigint | undefined) => (!put || shares === undefined ? undefined : put.shares === shares ? n7(put.usdc) : null);
export const usePut = (p: Place, owner?: string) => useLive(at(p, "put", owner), () => readPut(p, owner!), 30_000);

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
  run: <T>(key: string, job: (t: TradeCalls, me: string) => Promise<Sent<T>>) => Promise<Sent<T> | undefined>;
}
export function useActs(): Acts {
  const w = useWallet();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<Acts["error"]>();
  const { signer, address } = w;
  const run = useCallback(
    async <T,>(key: string, job: (t: TradeCalls, me: string) => Promise<Sent<T>>): Promise<Sent<T> | undefined> => {
      if (!signer || !address) return undefined;
      setBusy(key);
      setError(undefined);
      try {
        return await job(await connect(signer), address);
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
  const job = tradeJob(p, LINE.recent(), Math.floor(now()));
  // nobody has to liquidate themselves
  if (!job || job.do === "liquidate") return undefined;
  const key = `${p.id}:${p.asked}:${p.closing_bps}:${job.do}`;
  const from = since.get(key);
  if (from === undefined) since.set(key, now());
  return from !== undefined && now() - from >= SILENT ? job : undefined;
}
export function doIt(t: TradeCalls, p: TradePosition, job: TradeJob, me: string): Promise<Sent<unknown>> {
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
        if (moving(p) && now() > first + 3 && now() < first + TRADE.window) void LINE.fetchTick(first);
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

export interface PoolCalls {
  lp(me: string): Promise<{ shares: bigint; since: bigint }>;
  ask(me: string): Promise<TradeAsk | undefined>;
  deposit(me: string, usdc: bigint, least: bigint): Promise<Sent<bigint>>;
  depositCost(me: string, usdc: bigint, least: bigint): Promise<NetworkCost>;
  withdraw(me: string, shares: bigint, least: bigint): Promise<Sent<bigint>>;
  withdrawCost(me: string, shares: bigint, least: bigint): Promise<NetworkCost>;
  settle(me: string, tick?: Tick): Promise<Sent<bigint>>;
}
/** What one can ask of this pool: the same whether its contract has one or many. */
export async function poolCalls(p: Place, signer?: Signer): Promise<PoolCalls> {
  const t = await connect(signer, p.id), k = p.ticker;
  if (t instanceof Trade)
    return {
      lp: (me) => t.lp(me),
      ask: (me) => t.ask(me),
      deposit: (me, usdc, least) => t.askDeposit(me, usdc, least),
      depositCost: (me, usdc, least) => t.askDepositCost(me, usdc, least),
      withdraw: (me, shares, least) => t.askWithdraw(me, shares, least),
      withdrawCost: (me, shares, least) => t.askWithdrawCost(me, shares, least),
      settle: (me, tick) => t.settleAsk(me, tick),
    };
  if (!k) throw new Error("This contract has a pool for each market: which one?");
  return {
    lp: (me) => t.lp(me, k),
    ask: (me) => t.ask(me, k),
    deposit: (me, usdc, least) => t.askDeposit(me, k, usdc, least),
    depositCost: (me, usdc, least) => t.askDepositCost(me, k, usdc, least),
    withdraw: (me, shares, least) => t.askWithdraw(me, k, shares, least),
    withdrawCost: (me, shares, least) => t.askWithdrawCost(me, k, shares, least),
    settle: (me, tick) => t.settleAsk(me, k, tick),
  };
}

/** What somebody asked of the pool and what waits for its tick. null: nothing. */
export const useAsk = (p: Place, address?: string, waiting = false) => useLive(at(p, "ask", address), async () => (await (await poolCalls(p)).ask(address!)) ?? null, waiting ? 3_000 : CALM);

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
 * server can be a moment behind, so an earlier request's ending must never pass for this one's. Nobody has two at a time in one pool.
 */
export async function askEnd(p: Place, lp: string, of: AskOf): Promise<AskEnd | undefined> {
  const server = rpcServer(NET);
  const { latestLedger } = await server.getHealth();
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [p.id!], topics: [[topic("mochlos"), "*", new Address(lp).toScVal().toXDR("base64")]] }];
  const { events } = await server.getEvents({ startLedger: latestLedger - 180, filters, limit: 1000 });
  const abs = (v: bigint) => Math.abs(n7(v));
  let mine = false;
  for (const e of events) {
    const name = String(scValToNative(e.topic[1]));
    const v = scValToNative(e.value) as { ticker?: string; usdc: bigint; shares: bigint; why?: number } | null;
    if (!v) continue;
    // somebody's trades and their other pools are in the same list
    if (p.ticker && v.ticker !== p.ticker) continue;
    if ("asked" in of) mine = Date.parse(e.ledgerClosedAt) / 1000 >= Number(of.asked);
    else if (name === "trade_pool_ask") mine = e.txHash === of.tx;
    if (!mine || (name !== "trade_pool" && name !== "trade_pool_back")) continue;
    return { tx: e.txHash, deposit: v.usdc > 0n, usdc: abs(v.usdc), shares: abs(v.shares), back: name === "trade_pool_back" ? (Number(v.why) as TradeWhy) : undefined };
  }
  return undefined;
}

/** A request whose tick went by and that nobody settled: the page can, like everybody. Asks for that tick if this page missed it. */
export function askUndone(p: Place, a: TradeAsk, b: Behind): { tick?: Tick } | undefined {
  const first = firstTick(Number(a.asked));
  if (now() > first + 3 && now() < first + TRADE.window) void p.line.fetchTick(first);
  if (now() < first + SILENT) return undefined;
  const open = b.markets.filter((m) => m.book.long.size + m.book.short.size > 0n);
  return askJob(a, open.map((m) => m.market.ticker), p.line.recent(), Math.floor(now()));
}
