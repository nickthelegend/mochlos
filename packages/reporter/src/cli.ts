// pnpm --filter @mochlos/reporter start                one price for every five-minute slot, until it is stopped
//   ... start --health 5262                            answers on http://localhost:5262/health
//   ... start --keys                                   prints the reporters' public keys and stops
//   ... start --look                                   prints what the three exchanges show right now, sends nothing
// STOCK_FEED: the contract, else deployments/testnet.json. STOCK_KEYS: the key file. STOCK_LOG: a file for one JSON line per slot.
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { parseArgs } from "node:util";
import { spendable, topUp } from "@mochlos/sdk";
import deployment from "../../../deployments/testnet.json" with { type: "json" };
import { Feed, SLOT, slotOf, type Prices } from "./feed.js";
import { reporterKeys } from "./keys.js";
import { attempt, lookAround, missing, type Round } from "./reporter.js";
import { EXCHANGES, TICKERS, type Ticker } from "./sources.js";

/** Seconds into the slot. The later ones only happen while a ticker has no price. */
const TRIES = [8, 35, 75, 135, 215];
/** Test XLM: the most for one round and for one day (UTC), and when to fetch more from the faucet. */
const MOST = { round: 1, day: 60 };
const LOW = 200;

const { values: said } = parseArgs({ options: { health: { type: "string" }, keys: { type: "boolean" }, look: { type: "boolean" } } });
const now = () => Date.now() / 1000;
const clock = (s: number) => new Date(s * 1000).toISOString().slice(11, 16);
const say = (text: string) => console.log(`${new Date().toISOString().slice(0, 19)}Z ${text}`);
const usd = (p: bigint | undefined) => (p === undefined ? "-" : (Number(p) / 1e14).toFixed(2));

if (said.look) {
  const looked = await lookAround();
  for (const t of TICKERS) console.log(t.padEnd(5), EXCHANGES.map((e) => (typeof looked[e] === "string" ? "-" : usd(looked[e].prices[t])).padStart(9)).join(""), missing(t, slotOf(now()), looked, undefined) ?? "");
  for (const e of EXCHANGES) console.log(e, typeof looked[e] === "string" ? looked[e] : new Date(looked[e].at * 1000).toISOString());
  process.exit(0);
}
const keys = await reporterKeys();
if (said.keys) {
  // the raw public key, as the contract wants it
  console.log(JSON.stringify(EXCHANGES.map((e) => [e, Buffer.from(keys.reporters[e].rawPublicKey()).toString("hex")])));
  process.exit(0);
}
const id = process.env.STOCK_FEED || (deployment as Record<string, string>).stockFeed;
if (!id) {
  console.error("There is no stockFeed in deployments/testnet.json yet, and STOCK_FEED isn't set.");
  process.exit(1);
}

const feed = new Feed(id);
const last: Prices = {};
const at: Partial<Record<Ticker, number>> = {};
const spent = { day: "", xlm: 0 };
let xlm = 0;
let trouble: string | undefined;
let latest: Round | undefined;
let stop = false;
let wake = () => {};
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => ((stop = true), wake()));
const until = (t: number) =>
  new Promise<void>((r) => {
    const timer = setTimeout(r, Math.max(0, t - now()) * 1000);
    wake = () => (clearTimeout(timer), r());
  });

/** Good while every ticker has a price younger than the 15 minutes after which the notes and the funds refuse it. */
function health() {
  const old = TICKERS.filter((t) => now() - (at[t] ?? 0) > 900);
  const why = old.length ? `no price for ${old.join(", ")} in the last 15 minutes` : undefined;
  const body = {
    ok: !why,
    why,
    trouble,
    feed: id,
    commit: process.env.COMMIT,
    slot: latest && new Date(latest.slot * 1000).toISOString(),
    prices: Object.fromEntries(TICKERS.map((t) => [t, last[t] === undefined ? null : { usd: usd(last[t]), slot: new Date((at[t] ?? 0) * 1000).toISOString() }])),
    exchanges: latest && Object.fromEntries(EXCHANGES.map((e) => [e, typeof latest!.looked[e] === "string" ? latest!.looked[e] : { at: new Date(latest!.looked[e].at * 1000).toISOString(), left: latest!.looked[e].left }])),
    without: latest?.without,
    tx: latest?.tx,
    xlm: Math.floor(xlm),
    spentToday: Number(spent.xlm.toFixed(3)),
  };
  return { code: why ? 503 : 200, body };
}
if (said.health) {
  const server = createServer((req, res) => {
    const known = req.method === "GET" && new URL(req.url ?? "/", "http://localhost").pathname.endsWith("/health");
    const { code, body } = known ? health() : { code: 404, body: { error: "not found" } };
    res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
  });
  // Traefik keeps a quiet connection for 90 s. Hanging up before it does gives a visitor a 502.
  server.keepAliveTimeout = server.headersTimeout = server.requestTimeout = 120_000;
  server.listen(Number(said.health));
}

for (const t of TICKERS) {
  const p = await feed.last(t);
  if (p) [last[t], at[t]] = [p.price, Number(p.timestamp)];
}
say(`feed ${id}, paid by ${keys.payer.publicKey()}`);

async function tryOnce(slot: number): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  if (spent.day !== day) Object.assign(spent, { day, xlm: 0 });
  xlm = Number(await spendable(feed.server, keys.payer.publicKey())) / 1e7;
  if (xlm < LOW) {
    say(`${xlm.toFixed(0)} XLM left, getting more from the faucet`);
    await topUp(feed.server, keys.payer.publicKey(), BigInt(LOW) * 10_000_000n);
  }
  const left = MOST.day - spent.xlm;
  if (left <= 0) throw new Error(`today's ${MOST.day} XLM are spent`);
  const r = (latest = await attempt(feed, keys, slot, last, Math.min(MOST.round, left)));
  spent.xlm += r.xlm;
  for (const t of TICKERS) if (r.stored[t] !== undefined) at[t] = slot;
  const missed = Object.entries(r.without);
  if (r.tx) say(`${clock(slot)} ${TICKERS.filter((t) => r.stored[t] !== undefined).map((t) => `${t} ${usd(r.stored[t])}`).join("  ")}  ${r.xlm.toFixed(4)} XLM ${r.tx}`);
  else if (!missed.length) say(`${clock(slot)} was stored already`);
  for (const [t, why] of missed) say(`${clock(slot)} NO PRICE for ${t}: ${why}`);
  for (const e of EXCHANGES) {
    const shown = r.looked[e];
    if (typeof shown === "string") say(`${clock(slot)} ${e} is out: ${shown}`);
    else for (const [t, why] of Object.entries(shown.left)) say(`${clock(slot)} ${e} has no ${t}: ${why}`);
  }
  if (process.env.STOCK_LOG && r.tx) appendFileSync(process.env.STOCK_LOG, JSON.stringify(r, (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v)) + "\n");
  return !missed.length;
}

while (!stop) {
  const slot = slotOf(now());
  // an answer that never comes must not end the reporter's work: whoever started it starts it again
  const stuck = setTimeout(() => (console.error("Nothing has answered for ten minutes. Stopping, so that it can be started again."), process.exit(1)), 600_000);
  for (const [i, wait] of TRIES.entries()) {
    if (stop || now() > slot + SLOT - 15) break;
    if (now() > slot + (TRIES[i + 1] ?? SLOT)) continue; // late: the next try is due already
    await until(slot + wait);
    if (stop) break;
    try {
      const done = await tryOnce(slot);
      trouble = undefined;
      if (done) break;
    } catch (e) {
      trouble = (e as Error).message;
      say(`${clock(slot)} NOTHING STORED: ${trouble}`);
    }
  }
  clearTimeout(stuck);
  if (!stop) await until(slot + SLOT);
}
say("stopped");
process.exit(0);
