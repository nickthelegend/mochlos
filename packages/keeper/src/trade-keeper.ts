/**
 * The keeper of Mochlos Trade. At every tick it looks at all orders and open positions, straight from the ledger, and does
 * what the rules allow anybody to do: fill at the tick that was waited for, close at a take profit or stop loss, liquidate
 * past the line at two ticks, ask again or give back when a tick never came, and settle what somebody asked of a pool. It serves
 * either contract, the one with one pool for all tickers and the one with a pool for each. The
 * rules are `tradeJob` and `askJob` in the SDK, and the contract checks every step again: this keeper has no rights, and it can't choose a price.
 *
 * It has several accounts, because one account gets one transaction into a ledger. What waits for a free one is sorted:
 * liquidations and exits first, then closes, then the pool, then orders, and in each of these the largest first. So nobody can
 * hold up a large order or a liquidation with many small ones.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { askJob, askMissed, connectTrade, friendbot, keypairSigner, TESTNET, tradeJob, TradeState, tickFrom, trustUsdc, type Asker, type Tick, type TradeCalls, type TradeJob, type TradePosition } from "@mochlos/sdk";
import { REPO, setting } from "./env.js";

const FILE = setting("TRADE_KEEPER_KEYS") || resolve(REPO, ".keeper/trade-keeper.json");

/** Throwaway testnet accounts, made at the first start in a file that only its owner can read, never printed. */
export async function keeperAccounts(n: number): Promise<Keypair[]> {
  mkdirSync(dirname(FILE), { recursive: true });
  const had = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as string[]) : [];
  // more accounts than last time: the old ones stay
  if (had.length < n) {
    while (had.length < n) had.push(Keypair.random().secret());
    writeFileSync(FILE, JSON.stringify(had) + "\n", { mode: 0o600 });
    chmodSync(FILE, 0o600);
  }
  const keys = had.slice(0, n).map((s) => Keypair.fromSecret(s));
  for (const k of keys) {
    if ((await fetch(`${TESTNET.horizonUrl}/accounts/${k.publicKey()}`)).status === 404) await friendbot(TESTNET, k.publicKey());
    // rewards are paid in USDC, which an account must agree to hold first
    await trustUsdc(TESTNET, keypairSigner(k, TESTNET.passphrase));
  }
  return keys;
}

export interface Done {
  at: string;
  /** The position's number, or the account that asked something of the pool. */
  id: string;
  what: TradeJob["do"] | "settle" | "announce";
  ticker: string;
  /** What came of it. */
  outcome?: string;
  tx?: string;
  error?: string;
  /** Seconds from the tick to the ledger's answer. */
  took?: number;
}

/** Something to do that waits for a free account. The lowest `turn` goes first, in the same turn the largest. */
interface Todo {
  ticker?: string;
  id: bigint | string;
  turn: number;
  size: bigint;
  work: (t: TradeCalls) => Promise<void>;
}
/** Liquidations and exits stop a loss, a close is somebody's money. Orders and the rest can wait for a ledger or two. */
export function turnOf(p: TradePosition, job: TradeJob): number {
  if (job.do === "liquidate" || job.do === "trigger") return 0;
  return p.state === TradeState.Open ? 1 : 3;
}
const POOL_TURN = 2;
/** One request at a time per person and pool. */
const askId = ({ lp, ticker }: Asker) => (ticker ? `${lp} ${ticker}` : lp);
/** With eight accounts two are never busy with orders: a liquidation, an exit or a close always finds one. */
const kept = (accounts: number) => Math.min(2, Math.floor(accounts / 4));

/** How often the reporters' keys are compared with the stock feed's. */
const ANNOUNCE = 3_600_000;
/** An account isn't forgotten earlier: the network's machines may be some ledgers apart. */
const REMEMBERED = 60_000;
/** The contract goes by the time of the last ledger, which is some seconds behind ours. */
const LEDGER_BEHIND = 5;
const FINISHED = [TradeState.Closed, TradeState.Liquidated, TradeState.Back];

export class TradeKeeper {
  private readonly ticks = new Map<number, Tick>();
  private live = new Set<bigint>();
  private next = 1n;
  private readonly busy = new Set<bigint | string>();
  /** Who asked something of which pool, and since when we know. */
  private readonly asking = new Map<string, { who: Asker; since: number }>();
  private asked?: string;
  private readonly free: TradeCalls[];
  private todo: Todo[] = [];
  private looks = 0;
  looked?: number;
  error?: string;
  /** When announced keys can take over, in seconds; 0 while none are announced. */
  newKeys?: number;
  private announced = 0;
  readonly done: Done[] = [];

  private constructor(private readonly reader: TradeCalls, private readonly hands: TradeCalls[], private readonly say: (d: Done) => void) {
    this.free = [...hands];
  }

  static async start(contract: string, keys: Keypair[], say: (d: Done) => void) {
    const hands = await Promise.all(keys.map((k) => connectTrade(TESTNET, keypairSigner(k, TESTNET.passphrase), contract)));
    return new TradeKeeper(await connectTrade(TESTNET, undefined, contract), hands, say);
  }

  get open() {
    return this.live.size;
  }
  /** Jobs without a free account right now. */
  get waiting() {
    return this.todo.length;
  }

  /** A new tick is there: look at everything once. */
  async tick(t: Tick) {
    // Drop queued work before the first asynchronous ledger read. tradeJob will
    // rebuild it without any pre-pause prices for the affected markets.
    this.todo = this.todo.filter(job => !job.ticker || t.shares?.[job.ticker]?.pausedSince === undefined);
    this.ticks.set(t.at, t);
    for (const at of this.ticks.keys()) if (at < t.at - 120) this.ticks.delete(at);
    await this.look();
    await this.announce();
  }

  /**
   * Once an hour, and at the start: the contract compares its keys with the stock feed's. Keys that come and go there may not
   * leave an announcement behind that somebody puts in force a day later.
   */
  async announce(now = Date.now()) {
    if (now - this.announced < ANNOUNCE) return;
    const hand = this.free.pop();
    if (!hand) return;
    // after a failure in five minutes
    this.announced = now - ANNOUNCE + 300_000;
    const d: Done = { at: new Date(now).toISOString(), id: "", what: "announce", ticker: "" };
    try {
      d.tx = (await hand.announce()).txHash;
      const from = Number((await this.reader.keys()).from), before = this.newKeys;
      this.newKeys = from;
      this.announced = now;
      if (from === (before ?? 0)) return;
      d.outcome = from ? `other keys, they can count from ${new Date(from * 1000).toISOString()}` : "dropped";
    } catch (e) {
      d.error = (e as Error).message;
    } finally {
      this.free.push(hand);
      this.go();
    }
    this.tell(d);
  }

  async look() {
    const mine = ++this.looks;
    try {
      const todo: Todo[] = [];
      for (const p of await this.positions()) {
        if (FINISHED.includes(p.state)) {
          this.live.delete(p.id);
          continue;
        }
        this.live.add(p.id);
        const job = tradeJob(p, [...this.ticks.values()], Date.now() / 1000 - LEDGER_BEHIND);
        if (job) todo.push({ id: p.id, ticker: p.ticker, turn: turnOf(p, job), size: p.size, work: (t) => this.work(t, p, job) });
      }
      // what is urgent doesn't wait for the look at the pool
      if (mine === this.looks) this.plan(todo);
      const asks = await this.asks();
      if (asks.length && mine === this.looks) this.plan([...this.todo, ...asks]);
      this.looked = Date.now();
      this.error = undefined;
    } catch (e) {
      this.error = `Could not look: ${(e as Error).message}`;
    }
  }

  /** All that were going on, and those that are new. The numbers have no gaps, so the first one that isn't there is the end. */
  private async positions(): Promise<TradePosition[]> {
    const known = [...this.live];
    for (const all: TradePosition[] = []; ; ) {
      const step = this.next === 1n ? 150n : 20n;
      const fresh = Array.from({ length: Number(step) }, (_, i) => this.next + BigInt(i));
      const got = await this.reader.positionsAt([...known.splice(0), ...fresh]);
      all.push(...got);
      const last = got.at(-1)?.id ?? 0n;
      if (last < this.next) return all;
      this.next = last + 1n;
      if (last < fresh.at(-1)!) return all;
    }
  }

  /** Deposits into the pools and withdrawals from them. */
  private async asks(): Promise<Todo[]> {
    const { who, cursor } = await this.reader.askedSince(this.asked);
    this.asked = cursor;
    for (const w of who) this.asking.set(askId(w), { who: w, since: Date.now() });
    if (!this.asking.size) return [];
    const todo: Todo[] = [], now = Date.now() / 1000 - LEDGER_BEHIND;
    const [markets, all] = await Promise.all([this.reader.desk(), Promise.all([...this.asking].map(async ([id, { who, since }]) => ({ id, who, since, a: await this.reader.askOf(who) })))]);
    for (const { id, who, since, a } of all) {
      if (this.busy.has(id)) continue;
      // a ticker's pool needs the price of that ticker, the one for all tickers needs them all
      const behind = markets.filter((m) => !who.ticker || m.market.ticker === who.ticker), pool = behind[0]!.pool;
      const open = behind.filter((m) => m.book.long.size + m.book.short.size > 0n).map((m) => m.market.ticker);
      // settled, or a missed withdrawal: that one is up to its owner
      if (!a || (askMissed(a, now) && a.shares > 0n && open.length)) {
        if (Date.now() - since > REMEMBERED) this.asking.delete(id);
        continue;
      }
      const job = askJob(a, open, [...this.ticks.values()], now);
      const size = a.usdc || (a.shares * pool.usdc) / (pool.shares || 1n);
      if (job) todo.push({ id, turn: POOL_TURN, size, work: (t) => this.settle(t, who, job.tick) });
    }
    return todo;
  }

  /** What there is to do by the newest look; it replaces what an older one saw. */
  private plan(todo: Todo[]) {
    this.todo = todo.sort((a, b) => a.turn - b.turn || (a.size > b.size ? -1 : a.size < b.size ? 1 : 0));
    this.go();
  }

  /** Every free account takes the first thing in line, and again as soon as it is through. Never two for the same position. */
  private go() {
    while (this.free.length) {
      const i = this.todo.findIndex((x) => !this.busy.has(x.id));
      if (i < 0 || (this.todo[i]!.turn > POOL_TURN && this.free.length <= kept(this.hands.length))) return;
      const [x] = this.todo.splice(i, 1), hand = this.free.pop()!;
      this.busy.add(x!.id);
      void x!.work(hand).finally(() => {
        this.busy.delete(x!.id);
        // what is still in line for it was seen before this
        this.todo = this.todo.filter((y) => y.id !== x!.id);
        this.free.push(hand);
        this.go();
      });
    }
  }

  private async settle(t: TradeCalls, who: Asker, tick: Tick | undefined) {
    const d: Done = { at: new Date().toISOString(), id: who.lp, what: "settle", ticker: who.ticker ?? "" };
    try {
      const sent = await t.settleOf(who, tick);
      d.tx = sent.txHash;
      d.outcome = String(sent.result);
      if (tick) d.took = Math.round(Date.now() / 100 - tick.at * 10) / 10;
    } catch (e) {
      d.error = (e as Error).message;
    }
    this.tell(d);
  }

  private async work(t: TradeCalls, p: TradePosition, job: TradeJob) {
    const d: Done = { at: new Date().toISOString(), id: String(p.id), what: job.do, ticker: p.ticker };
    const to = t.h.signerKey!;
    try {
      const sent =
        job.do === "fill" ? await t.fill(p.id, job.tick, to)
        : job.do === "trigger" ? await t.trigger(p.id, job.tick, to)
        : job.do === "liquidate" ? await t.liquidate(p.id, job.first, job.second, to)
        : job.do === "cancel" ? await t.cancel(p.id)
        : job.do === "refund" ? await t.refund(p.id)
        : await t.askAgain(p.id);
      d.tx = sent.txHash;
      d.outcome = sent.result === undefined ? undefined : String(sent.result);
      const tick = "tick" in job ? job.tick : "second" in job ? job.second : undefined;
      if (tick) d.took = Math.round(Date.now() / 100 - tick.at * 10) / 10;
    } catch (e) {
      d.error = (e as Error).message;
    }
    this.tell(d);
  }

  private tell(d: Done) {
    this.done.push(d);
    if (this.done.length > 50) this.done.shift();
    this.say(d);
  }
}

/** Reads our server's stream of ticks for as long as it runs; `on` gets each one. Comes back when the line breaks. */
export async function follow(url: string, on: (t: Tick) => void, signal: AbortSignal): Promise<void> {
  const r = await fetch(`${url}/stream`, { signal, headers: { accept: "text/event-stream" } });
  if (!r.ok || !r.body) throw new Error(`the ticks said HTTP ${r.status}`);
  let text = "";
  const words = new TextDecoder();
  for await (const part of r.body as unknown as AsyncIterable<Uint8Array>) {
    text += words.decode(part, { stream: true });
    for (let end = text.indexOf("\n\n"); end >= 0; end = text.indexOf("\n\n")) {
      const data = /^data: (.*)$/m.exec(text.slice(0, end))?.[1];
      text = text.slice(end + 2);
      if (data) on(tickFrom(JSON.parse(data)));
    }
  }
}
