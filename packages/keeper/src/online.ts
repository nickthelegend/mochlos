/**
 * For the chat online, where strangers ask and we pay: limits for each visitor and for everyone, and a ceiling in dollars.
 * MOCHLOS_SITE (the page's own address) turns it on. On your own computer none of this applies.
 */
import { timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { IncomingHttpHeaders } from "node:http";
import { isIP } from "node:net";

/** Questions of one visitor in 60 minutes and in 24 hours, and of all visitors in a day (UTC). */
export const PER_HOUR = 10;
export const PER_DAY = 30;
export const ALL_DAY = 200;
/** How much of a conversation goes to Claude: the last messages, and the start of each. */
export const KEPT = { messages: 8, letters: 1500 };
/** What the chat may cost in a day (UTC). It stands here and not in a setting on purpose. */
export const CEILING_USD = 1;

export const FULL = "The chat is full for today. Come back tomorrow.";

const NANO = 1e9;
/** Nano-dollars a token: input and output, up to 100,000 input tokens and above. platform.claude.com, Dec 23 2026. */
const PRICES: Record<string, { usual: [number, number]; long: [number, number] }> = {
  "claude-haiku-5-5": { usual: [100, 500], long: [500, 2500] },
};
export const priced = (model: string) => model in PRICES;

/** The price of one call in nano-dollars. */
export function cost(model: string, input: number, output: number): number {
  const p = PRICES[model];
  if (!p) throw new Error(`no price is known for ${model}`);
  const [i, o] = input > 100_000 ? p.long : p.usual;
  return input * i + output * o;
}

/** The most a call can cost before it is made: no token is shorter than a byte, and the answer ends at max_tokens. */
export const most = (call: { model: string; max_tokens: number }) => cost(call.model, Buffer.byteLength(JSON.stringify(call)) + 1000, call.max_tokens);

const today = (now: number) => new Date(now).toISOString().slice(0, 10);

/** What the day has cost and how many questions it had, kept in a file so a restart does not start again at zero. */
export class Ledger {
  private day: string;
  private nano = 0;
  private asked = 0;
  /** a call didn't fit in what is left of the dollar */
  private over = false;
  constructor(
    private file: string,
    private now = Date.now,
  ) {
    this.day = today(now());
    if (existsSync(file)) {
      // a file nobody can read stops the server: guessing zero would open the purse again
      const was = JSON.parse(readFileSync(file, "utf8")) as { day: string; nano: number; asked: number };
      if (!/^\d{4}-\d\d-\d\d$/.test(was.day) || !(was.nano >= 0) || !(was.asked >= 0)) throw new Error(`${file} is damaged`);
      if (was.day >= this.day) ({ day: this.day, nano: this.nano, asked: this.asked } = was);
    }
    this.save();
  }
  private save() {
    writeFileSync(`${this.file}.new`, JSON.stringify({ day: this.day, nano: this.nano, asked: this.asked }) + "\n", { flush: true });
    renameSync(`${this.file}.new`, this.file);
  }
  private turn() {
    const day = today(this.now());
    if (day > this.day) [this.day, this.nano, this.asked, this.over] = [day, 0, 0, false];
  }
  get usd() {
    this.turn();
    return this.nano / NANO;
  }
  get full() {
    this.turn();
    return this.over || this.asked >= ALL_DAY || this.nano >= CEILING_USD * NANO;
  }
  question() {
    this.turn();
    this.asked++;
    this.save();
  }
  /** Books the most a call can cost before it is made. The function it gives back puts the real price in its place. */
  book(nano: number): (real: number) => void {
    this.turn();
    this.over = this.nano + nano > CEILING_USD * NANO;
    if (this.over) throw new Full();
    this.nano += nano;
    this.save();
    const { day } = this;
    return (real) => {
      if (day !== this.day) return;
      this.nano += real - nano;
      this.save();
    };
  }
}
export class Full extends Error {}

/** Questions of the last 24 hours by visitor, in memory only. ALL_DAY keeps it small. */
export class Visitors {
  private asked = new Map<string, number[]>();
  constructor(private now = Date.now) {}
  /** Why this visitor has to wait, or null. */
  wait(who: string): string | null {
    const now = this.now();
    for (const [w, at] of this.asked) {
      const left = at.filter((t) => t > now - 86_400_000);
      if (left.length) this.asked.set(w, left);
      else this.asked.delete(w);
    }
    const at = this.asked.get(who) ?? [];
    if (at.length >= PER_DAY) return `You asked ${PER_DAY} questions today. Come back tomorrow.`;
    const hour = at.filter((t) => t > now - 3_600_000);
    if (hour.length < PER_HOUR) return null;
    const minutes = Math.ceil((hour[hour.length - PER_HOUR]! + 3_600_000 - now) / 60_000);
    return `You asked ${PER_HOUR} questions this hour. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
  }
  count(who: string) {
    this.asked.set(who, [...(this.asked.get(who) ?? []), this.now()]);
  }
}

/** One visitor's address. A home gets a whole IPv6 /64 and can use any address in it, so that counts as one. */
export function network(ip: string): string | null {
  const v = isIP(ip);
  if (v !== 6) return v ? ip : null;
  const v4 = /^::ffff:([\d.]+)$/i.exec(ip);
  if (v4) return v4[1]!;
  const [left = "", right] = ip.split("%")[0]!.toLowerCase().split("::");
  const l = left ? left.split(":") : [];
  const r = right ? right.split(":") : [];
  const all = right === undefined ? l : [...l, ...Array<string>(Math.max(0, 8 - l.length - r.length)).fill("0"), ...r];
  return `${all.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

/**
 * Who is asking, or null when the request did not come through Vercel. Vercel writes x-vercel-forwarded-for itself, but
 * anyone can send that header straight to this server. So Vercel also adds a secret (`gate`) that a visitor never sees,
 * and without it no address is believed.
 */
export function visitor(headers: IncomingHttpHeaders, gate: string): string | null {
  const shown = Buffer.from(String(headers["x-mochlos-gate"] ?? ""));
  const real = Buffer.from(gate);
  if (shown.length !== real.length || !timingSafeEqual(shown, real)) return null;
  return network(String(headers["x-vercel-forwarded-for"] ?? "").trim());
}
