/**
 * Raydium's six pools without asking for them again and again: one WebSocket to Solana's public server, which says when an
 * account changes. A pool that nobody trades in keeps its price, so an account that wasn't mentioned is still as it was, but
 * only while the line is known to be alive. Solana's clock account changes with every block and is one of the subscriptions:
 * if it was silent for five seconds, nothing here counts any more.
 *
 * One line, never two. After a break it waits a minute, then twice as long each time, up to half an hour. Meanwhile the ticks
 * ask as they did before.
 */
import { SOLANA_KEYS, type Account, type Ask } from "./sources.js";

const HTTP = "https://api.mainnet-beta.solana.com", LINE = "wss://api.mainnet-beta.solana.com";
const SILENCE = 5_000;
/** A line that never opened, or on which the clock was silent for this long, is given up. It may not say so itself. */
const DEAD = 30_000;
/** Every five minutes one ordinary question checks that no message was lost. */
const CHECK = 300_000;

interface Message {
  id?: number;
  result?: number;
  error?: { message: string };
  params?: { subscription: number; result: { context: { slot: number }; value: Account } };
}
/** The part of a WebSocket that is used here; the tests hand in one that replays recorded messages. */
export interface Line {
  send(text: string): void;
  close(): void;
  onopen: ((e: never) => void) | null;
  onmessage: ((e: { data: string }) => void) | null;
  onclose: ((e: { code: number; reason: string }) => void) | null;
  onerror: ((e: never) => void) | null;
}

export class Pools {
  private readonly have = new Map<string, { slot: number; account: Account }>();
  private heard = 0;
  private line?: Line;
  private wait = 60_000;
  private timer?: NodeJS.Timeout;
  private checked = 0;
  private watch?: NodeJS.Timeout;
  private stopped = false;
  private until = 0;
  /** Which way the last price came: told over the line, or asked for. */
  private way?: "line" | "question";

  /** `keys`: the accounts to follow, Solana's clock last. */
  constructor(private readonly ask: Ask, private readonly say: (text: string) => void, private readonly connect: () => Line = () => new WebSocket(LINE) as unknown as Line, private readonly now = () => Date.now(), private readonly keys = SOLANA_KEYS) {}

  start() {
    const subs = new Map<number, string>(), line = (this.line = this.connect());
    const began = this.now();
    let opened = 0;
    const end = (why: string) => {
      if (line !== this.line) return;
      this.line = line.onopen = line.onmessage = line.onclose = null as never;
      clearInterval(this.watch);
      line.close();
      this.have.clear();
      this.heard = this.checked = 0;
      if (this.stopped) return;
      if (opened && this.now() - opened > 600_000) this.wait = 60_000;
      this.say(`Solana's line ended (${why}${opened ? `, after ${Math.round((this.now() - opened) / 1000)} s` : ", before it was open"}), the next try is in ${this.wait / 1000} s`);
      this.until = this.now() + this.wait;
      this.timer = setTimeout(() => this.start(), this.wait);
      this.wait = Math.min(1_800_000, this.wait * 2);
    };
    this.watch = setInterval(() => this.now() - Math.max(began, this.heard) > DEAD && end("silent"), 5_000);
    line.onopen = () => {
      opened = this.now();
      this.keys.forEach((key, id) => line.send(JSON.stringify({ jsonrpc: "2.0", id, method: "accountSubscribe", params: [key, { encoding: "base64", commitment: "confirmed" }] })));
    };
    line.onmessage = ({ data }) => {
      const m = JSON.parse(data) as Message;
      if (m.id !== undefined) {
        if (m.result === undefined) return end(m.error?.message ?? "no answer");
        subs.set(m.result, this.keys[m.id]!);
        // from here on no change can slip through, so what the accounts hold now is asked once
        if (subs.size === this.keys.length) void this.read(end);
        return;
      }
      const key = m.params && subs.get(m.params.subscription);
      if (!key) return;
      if (key === this.keys.at(-1)) this.heard = this.now();
      this.keep(key, m.params!.result.context.slot, m.params!.result.value);
    };
    line.onerror = () => {};
    line.onclose = ({ code, reason }) => end(reason || String(code));
    this.end = end;
  }
  private end: (why: string) => void = () => {};
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.end("stopped");
  }

  private keep(key: string, slot: number, account: Account) {
    // a message can be older than what was read meanwhile
    if (slot >= (this.have.get(key)?.slot ?? 0)) this.have.set(key, { slot, account });
  }

  /** What all accounts hold now. Tells when a pool isn't what the messages said: then one was lost, and the line is ended. */
  private async read(end: (why: string) => void) {
    const line = this.line, first = !this.checked;
    this.checked = this.now();
    try {
      const { data } = await this.ask<{ result?: { context: { slot: number }; value: Account[] } }>(HTTP, { jsonrpc: "2.0", id: 1, method: "getMultipleAccounts", params: [this.keys, { encoding: "base64", commitment: "confirmed" }] });
      if (line !== this.line || !data.result) return;
      const { context, value } = data.result;
      const lost = this.keys.slice(0, -1).find((key, i) => {
        const h = this.have.get(key);
        return h && h.slot < context.slot - 50 && h.account.data[0] !== value[i]!.data[0];
      });
      this.keys.forEach((key, i) => this.keep(key, context.slot, value[i]!));
      if (first) this.say("Solana's line is up");
      else if (lost) end(`a change of ${lost} was never told`);
    } catch (e) {
      // without the first reading the line is worth nothing; a later one is only a check
      if (first) end(`its accounts couldn't be read: ${(e as Error).message}`);
      else this.say(`Solana's accounts couldn't be checked: ${(e as Error).message}`);
    }
  }

  get alive() {
    return this.now() - this.heard < SILENCE && this.keys.every((key) => this.have.has(key));
  }

  /** For the health answer: which way Raydium's price came last, and what the line does. */
  get state() {
    return { way: this.way, line: this.alive ? "alive" : this.line ? "starting" : "down", nextTry: this.line ? undefined : new Date(this.until).toISOString() };
  }

  /** Answers the question for Raydium's accounts from what is known here while the line is alive; else `ask` does. */
  before(ask: Ask): Ask {
    return (async <T>(url: string, body?: unknown) => {
      const wanted = (body as { method?: string; params?: [string[]] } | undefined)?.method === "getMultipleAccounts" ? (body as { params: [string[]] }).params[0] : undefined;
      if (!wanted) return ask<T>(url, body);
      this.way = this.alive && wanted.every((key) => this.have.has(key)) ? "line" : "question";
      if (this.way === "question") return ask<T>(url, body);
      if (this.now() - this.checked > CHECK) void this.read(this.end);
      return { data: { result: { value: wanted.map((key) => this.have.get(key)!.account) } } as T, date: Math.floor(this.now() / 1000) };
    }) as Ask;
  }
}
