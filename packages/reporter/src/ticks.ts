/**
 * Ticks for Mochlos Trade (contracts/trade): every ten seconds each reporter signs what its exchange shows. Nothing is sent to
 * Stellar; whoever opens, closes or liquidates brings the signed words along, and the contract checks them.
 *
 * All three always sign, also when their exchange has nothing: then without a price. So the contract knows that nobody left
 * a report out. A price that isn't there is never replaced by an older one.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Keypair } from "@stellar/stellar-sdk";
import { HISTORY_BPS, HISTORY_SECONDS, priceIn, tickMessage, type Median, type Tick, type TickHistory, type TickJson } from "@mochlos/sdk";
import { ask as plain, EXCHANGES, look, TICKERS, type Ask, type Shown, type Exchange, type Ticker } from "./sources.js";
import { SplitGuard } from "./splits.js";
import type { Prices } from "./feed.js";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export const TICK = 10;
/** An exchange that needs longer than this signs a tick without prices. */
const PATIENCE = 4_000;
/**
 * Hundredths of a percent: a book wider than this has no price here. The five-minute feed takes twice as much. Whoever puts one
 * small offer into a wide book moves its middle.
 */
export const WIDEST = 100;
const KEPT = 600;

export { tickMessage };

export type Signed = { by: string; prices: Prices; sig: string };
export const signTick = (contract: string, key: Keypair, by: string, at: number, prices: Prices): Signed => ({ by, prices, sig: Buffer.from(key.sign(tickMessage(contract, at, prices))).toString("hex") });

/** Two reporters want to know what a dollar coin costs at the same moment: that is asked once. */
export function once(ask: Ask): Ask {
  const asked = new Map<string, ReturnType<Ask>>();
  return (<T>(url: string, body?: unknown) => {
    if (body) return ask<T>(url, body);
    if (!asked.has(url)) asked.set(url, ask(url));
    return asked.get(url) as ReturnType<typeof ask<T>>;
  }) as Ask;
}

/**
 * An exchange that says "too many" is left alone: a minute, then twice as long each time, up to ten minutes, and from then
 * on it is asked half as often. Meanwhile its report has no prices. Both Solana servers count as one, so that a limit of the
 * first is never the reason to ask the second.
 */
export class Polite {
  private readonly left = new Map<string, { until: number; secs: number }>();
  /** `every`: asked only at every so many ticks. */
  constructor(private readonly every: Record<string, number> = {}, private readonly now = () => Date.now() / 1000) {}

  at(tick: number, ask: Ask = plain): Ask {
    return (async <T>(url: string, body?: unknown) => {
      const host = new URL(url).host, who = host.includes("solana") ? "solana" : host;
      const l = this.left.get(who), every = this.every[who] ?? 1;
      if (l && this.now() < l.until) throw new Error(`${who} said too many, it is left alone for ${Math.ceil(l.until - this.now())} s more`);
      if ((tick / TICK) % every) throw new Error(`${who} is asked every ${every * TICK} s only`);
      try {
        const answer = await ask<T>(url, body);
        this.left.delete(who);
        return answer;
      } catch (e) {
        // several questions go out at once: the first answer counts, not each of them
        if (/HTTP (403|418|429)/.test((e as Error).message) && !(this.now() < (this.left.get(who)?.until ?? 0))) {
          const secs = Math.min(600, (l?.secs ?? 30) * 2);
          this.left.set(who, { until: this.now() + secs, secs });
          this.every[who] = Math.min(30, every * 2);
        }
        throw e;
      }
    }) as Ask;
  }
}

export interface Made {
  tick: Tick;
  /** Why an exchange or one of its tickers has no price. */
  left: Record<string, string | Record<string, string>>;
}

/** Asks the three exchanges now and signs what they show, as the tick `at`. */
export async function makeTick(contract: string, keys: Record<Exchange, Keypair>, at: number, via: Ask = plain, patience = PATIENCE, guard = new SplitGuard()): Promise<Made> {
  const shared = once(via);
  const left: Made["left"] = {};
  const venues = await Promise.all(
    EXCHANGES.map(async (e) => {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error(`${e} took longer than ${patience / 1000} s`)), patience)));
      const shown = await Promise.race([look(e, shared, at, WIDEST), late])
        .catch((err: Error) => ((left[e] = err.message), { at, prices: {}, left: {} } as Shown))
        .finally(() => clearTimeout(timer));
      return shown;
    }),
  );
  const shares = guard.apply(at, venues);
  const reports = EXCHANGES.map((e, i) => {
    const s = venues[i];
    if (Object.keys(s.left).length) left[e] = s.left;
    return signTick(contract, keys[e], e, at, s.prices);
  });
  return { tick: { at, shares, reports: reports as Tick["reports"] }, left };
}

export const tickJson = (t: Tick): TickJson => ({ at: t.at, shares: t.shares, reports: t.reports.map((r) => ({ by: r.by, sig: r.sig, prices: Object.fromEntries(Object.entries(r.prices).map(([k, p]) => [k, String(p)])) })) });

/** The ticks of the last ten minutes, and everybody who listens. */
export class TickBook {
  private readonly made = new Map<number, Made>();
  private newest?: Made;
  // Full reports still expire after ten minutes. Six hours of 10s medians give 72 five-minute bars.
  private readonly prices: Map<string, Median[]>;
  private readonly listeners = new Set<ServerResponse>();
  /**
   * `more`: what else the health answer says. `tickers`: all there are. `mayMiss`: so many of them may be without a price before
   * the health answer is bad. `file`: where the medians of the charts are kept, so that a new start doesn't empty them.
   */
  constructor(private readonly most = 500, private readonly more: () => object = () => ({}), private readonly tickers: readonly string[] = TICKERS, private readonly mayMiss = 0, private readonly file?: string) {
    const had = file && existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, Median[]>) : {};
    this.prices = new Map(tickers.map((t) => [t, had[t] ?? []]));
  }
  /** Writes the medians of the charts down. */
  keep() {
    if (!this.file) return;
    writeFileSync(this.file + ".next", JSON.stringify(Object.fromEntries(this.prices)));
    renameSync(this.file + ".next", this.file);
  }

  add(m: Made) {
    const { tick } = m;
    // A late report still belongs to its order, even after the stream moved on.
    const end = Math.max(this.newest?.tick.at ?? 0, tick.at);
    if (tick.at < end - KEPT || this.made.has(tick.at)) return;
    this.made.set(tick.at, m);
    for (const at of this.made.keys()) if (at < end - KEPT) this.made.delete(at);
    for (const [id, points] of this.prices) {
      const quote = priceIn(tick, id, HISTORY_BPS);
      if (quote) {
        points.push([tick.at, Number(quote.price) / 1e14]);
        if (tick.at < end) points.sort(([a], [b]) => a - b);
      }
      while (points.length && (points.length > HISTORY_SECONDS / TICK || points[0][0] <= end - HISTORY_SECONDS)) points.shift();
    }
    if (tick.at < end) return;
    this.newest = m;
    const text = `event: tick\nid: ${m.tick.at}\ndata: ${JSON.stringify(tickJson(m.tick))}\n\n`;
    for (const l of this.listeners) l.write(text);
  }
  get latest(): Made | undefined {
    return this.newest;
  }
  /** Time of the newest tick in which at least two exchanges had this ticker. */
  last(t: string): number | undefined {
    const good = [...this.made.values()].filter(m => m.tick.reports.filter(r => r.prices[t] !== undefined).length > 1);
    return good.length ? Math.max(...good.map(m => m.tick.at)) : undefined;
  }
  health(now = Date.now() / 1000) {
    const ages = Object.fromEntries(this.tickers.map((t) => [t, this.last(t)])) as Record<string, number | undefined>;
    const old = this.tickers.filter((t) => now - (ages[t] ?? 0) > 60);
    const why = old.length > this.mayMiss ? `no tick with two exchanges for ${old.join(", ")} in the last minute` : undefined;
    return {
      code: why ? 503 : 200,
      body: { ok: !why, why, missing: this.mayMiss ? old : undefined, commit: process.env.COMMIT, latest: this.latest?.tick.at, lastGood: ages, shares: this.latest?.tick.shares, left: this.latest?.left, listening: this.listeners.size, ...this.more() },
    };
  }

  /** One chart, or the last three minutes across markets for /play. Display data, never proof for a fill. */
  history(market: string | null): TickHistory {
    const start = (this.latest?.tick.at ?? 0) - 180;
    const prices = Object.fromEntries([...this.prices].flatMap(([id, points]) =>
      market === null ? [[id, points.filter(([at]) => at >= start)]] : market === id ? [[id, points]] : []));
    return { tolerance: HISTORY_BPS, prices };
  }

  /** Public read-only tick routes. */
  answer(req: IncomingMessage, res: ServerResponse) {
    const say = (code: number, body: object, cache = "no-store") => res.writeHead(code, { "content-type": "application/json", "cache-control": cache, "access-control-allow-origin": "*" }).end(JSON.stringify(body));
    const url = new URL(req.url ?? "/", "http://localhost");
    const what = /\/ticks\/(latest|stream|health|history|\d{1,12})$/.exec(url.pathname)?.[1];
    if (req.method !== "GET" || !what) return say(404, { error: "not found" });
    if (what === "history") return say(200, this.history(url.searchParams.get("market")));
    if (what === "health") {
      const { code, body } = this.health();
      return say(code, body);
    }
    if (what === "stream") {
      if (this.listeners.size >= this.most) return say(503, { error: "too many are listening already" });
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", "access-control-allow-origin": "*", "x-accel-buffering": "no" });
      const now = this.latest;
      res.write(now ? `retry: 3000\nevent: tick\nid: ${now.tick.at}\ndata: ${JSON.stringify(tickJson(now.tick))}\n\n` : "retry: 3000\n\n");
      this.listeners.add(res);
      req.on("close", () => this.listeners.delete(res));
      return;
    }
    if (what === "latest") {
      const now = this.latest;
      return now && Date.now() / 1000 - now.tick.at < 30 ? say(200, tickJson(now.tick)) : say(503, { error: "no tick in the last 30 seconds" });
    }
    const m = this.made.get(Number(what));
    // a tick that is there never changes
    return m ? say(200, tickJson(m.tick), "public, max-age=600") : say(404, { error: "no such tick, or not yet" });
  }
}
