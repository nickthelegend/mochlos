// The ticks of Trade's second version: 40 markets, five reporters, every ten seconds, on http://localhost:5265/perps/ticks/latest
//   node perps-ticks.mjs                        needs TRADE or deployments/testnet.json, and PERPS_KEYS
// A tick is signed for one contract. With a second one in deployments/testnet.json, the one with a pool for each market
// (`trade_pools`), the same prices are signed for that too, and stand under /perps/pools/ticks/. TRADE: only this one.
//   node perps-ticks.mjs keys                   makes the five keys if there are none, and says their public halves
//   node perps-ticks.mjs release NVDA 10        after a jump, see jumps.ts
// STATE: a folder for the guard's memory and the charts' medians.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import type { PerpExchange, Tick } from "@mochlos/sdk";
import deployment from "../../../deployments/testnet.json" with { type: "json" };
import { JumpGuard, release } from "./jumps.js";
import { Pools } from "./pools.js";
import { solanaKeys, type Ticker } from "./sources.js";
import { once, Polite, signTick, TICK, TickBook } from "./ticks.js";
import { PERPS, see, VENUES, type Seen } from "./venues.js";

const say = (text: string) => console.log(`${new Date().toISOString().slice(0, 19)}Z ${text}`);
const state = process.env.STATE, at = (name: string) => state && resolve(state, name);

/** One key for each reporter, which only sign. Made at the first start, in one file that only its owner can read, never printed. */
function reporterKeys(): Record<PerpExchange, Keypair> {
  const file = process.env.PERPS_KEYS || resolve(".keeper/perps-reporters.json");
  mkdirSync(dirname(file), { recursive: true });
  try {
    writeFileSync(file, JSON.stringify(Object.fromEntries(VENUES.map((v) => [v, Keypair.random().secret()]))) + "\n", { mode: 0o600, flag: "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; // the keys are there already: never written over
  }
  const secrets = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
  return Object.fromEntries(VENUES.map((v) => {
    try {
      return [v, Keypair.fromSecret(secrets[v]!)];
    } catch {
      throw new Error(`${file} has no usable key for ${v}`);
    }
  })) as Record<PerpExchange, Keypair>;
}

const [command, ticker, times] = process.argv.slice(2);
if (command === "keys") {
  console.log(JSON.stringify(Object.fromEntries(Object.entries(reporterKeys()).map(([v, k]) => [v, k.publicKey()]))));
  process.exit(0);
}
if (command === "release") {
  if (!state || !ticker || !PERPS.includes(ticker)) throw new Error("Which market, and where is STATE?");
  release(at("told.json")!, ticker, Number(times), Math.floor(Date.now() / 1000));
  console.log(`${ticker} goes on, one old share is ${times} of the new ones`);
  process.exit(0);
}

const d = deployment as Record<string, string>, contract = process.env.TRADE || d.trade;
if (!contract) throw new Error("TRADE isn't set, and there is no trade in deployments/testnet.json.");
const second = process.env.TRADE ? undefined : d.trade_pools;
const keys = reporterKeys();
const guard = new JumpGuard(PERPS, at("jumps.json"), at("told.json"));
const polite = new Polite({ solana: 3 });
const pools = new Pools(polite.at(0), say, undefined, undefined, solanaKeys(["GLD"] satisfies Ticker[]));
pools.start();
// 40 markets at five exchanges: now and then a thin one has no good book. Up to four of them are told, not an alarm.
const book = new TickBook(500, () => ({ raydium: pools.state, trade: contract }), PERPS, 4, at("medians.json"));
// it starts with the same charts, and only the first one writes them down
const pooled = second && new TickBook(500, () => ({ raydium: pools.state, trade: second }), PERPS, 4, at("medians.json"));
const server = createServer((req, res) => (pooled && /\/pools\/ticks\//.test(req.url ?? "") ? pooled : book).answer(req, res));
// Traefik keeps a quiet connection for 90 s. Hanging up before it does gives a visitor a 502.
server.keepAliveTimeout = server.headersTimeout = 120_000;
server.listen(Number(process.env.PORT ?? 5265));
say(`ticks for ${[contract, second].filter(Boolean).join(" and ")}, ${PERPS.length} markets`);

/** An exchange that needs longer than this signs a tick without prices. */
const PATIENCE = 4_500;
let missing = "";
async function tick(time: number) {
  const ask = once(pools.before(polite.at(time))), left: Record<string, string | Record<string, string>> = {};
  const seen = await Promise.all(VENUES.map(async (v): Promise<Seen> => {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error(`${v} took longer than ${PATIENCE / 1000} s`)), PATIENCE)));
    return Promise.race([see(v, ask, time), late])
      .catch((e: Error) => ((left[v] = e.message), { at: time, prices: {}, left: {} }))
      .finally(() => clearTimeout(timer));
  }));
  const shares = guard.apply(time, seen);
  VENUES.forEach((v, i) => {
    if (Object.keys(seen[i]!.left).length) left[v] = seen[i]!.left;
  });
  const signed = (id: string): Tick["reports"] => VENUES.map((v, i) => signTick(id, keys[v], v, time, seen[i]!.prices));
  book.add({ tick: { at: time, shares, reports: signed(contract) }, left });
  if (pooled) pooled.add({ tick: { at: time, shares, reports: signed(second!) }, left });
  if (time % 60 === 0) book.keep();
  // a turn that Solana isn't asked in says nothing new
  if (typeof left.RAYDIUM === "string" && left.RAYDIUM.includes("is asked every")) return;
  const now = Object.entries(left).flatMap(([v, l]) => (typeof l === "string" ? [v] : Object.keys(l).map((t) => `${v} ${t}`))).join(", ");
  if (now !== missing) say(now ? `missing: ${Object.entries(left).map(([v, l]) => `${v} ${JSON.stringify(l)}`).join("; ")}` : "all there again");
  missing = now;
}

let stop = false;
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => ((stop = true), pools.stop(), book.keep(), process.exit(0)));
while (!stop) {
  const next = (Math.floor(Date.now() / 1000 / TICK) + 1) * TICK;
  await new Promise((r) => setTimeout(r, next * 1000 - Date.now()));
  // not waited for: a slow exchange must not make the next tick late
  void tick(next).catch((e: Error) => say(`NO TICK at ${next}: ${e.message}`));
}
