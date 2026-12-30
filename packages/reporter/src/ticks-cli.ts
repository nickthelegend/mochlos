// pnpm --filter @mochlos/reporter ticks              a signed tick every ten seconds, on http://localhost:5263/ticks/latest
// TRADE: the trade contract the ticks are for, else deployments/testnet.json. STOCK_KEYS: the reporters' key file.
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import deployment from "../../../deployments/testnet.json" with { type: "json" };
import { outsideRoute } from "./outside-route.js";
import { Feed } from "./feed.js";
import { SplitGuard } from "./splits.js";
import { reporterKeys } from "./keys.js";
import { Pools } from "./pools.js";
import { EXCHANGES, TICKERS } from "./sources.js";
import { makeTick, Polite, TICK, TickBook } from "./ticks.js";

const contract = process.env.TRADE || (deployment as Record<string, string>).trade;
if (!contract) {
  console.error("There is no trade in deployments/testnet.json yet, and TRADE isn't set.");
  process.exit(1);
}
const say = (text: string) => console.log(`${new Date().toISOString().slice(0, 19)}Z ${text}`);
const { reporters } = await reporterKeys();
const feed = new Feed(process.env.STOCK_FEED || deployment.stockFeed);
const file = process.env.SPLIT_STATE;
const initial = file && existsSync(file) ? {} : Object.fromEntries(await Promise.all(TICKERS.map(async t => [t, (await feed.last(t))?.price])));
const guard = new SplitGuard(file, initial);
// Solana's public server refuses our server's address now and then at six questions a minute (seen on Dec 24 2026). So it
// tells us over one line what changes, and is asked only while that line is down, every 30 s.
const polite = new Polite({ solana: 3 });
const pools = new Pools(polite.at(0), say);
pools.start();
// the health answer says which way Raydium's price came, so that a line that is down doesn't go unnoticed
const book = new TickBook(500, () => ({ raydium: pools.state }));
const outside = outsideRoute();
const server = createServer((req, res) => {
  if (req.url?.includes("/ticks/outside/")) return void outside(req, res);
  book.answer(req, res);
});
// Traefik keeps a quiet connection for 90 s. Hanging up before it does gives a visitor a 502.
server.keepAliveTimeout = server.headersTimeout = 120_000;
server.listen(Number(process.env.PORT ?? 5263));
say(`ticks for ${contract}`);

/** What was missing in the last tick, so that a trouble is told once when it starts and once when it ends. */
let missing = "";
async function tick(at: number) {
  const m = await makeTick(contract, reporters, at, pools.before(polite.at(at)), undefined, guard);
  book.add(m);
  // a turn that Solana isn't asked in says nothing new
  if (typeof m.left.RAYDIUM === "string" && m.left.RAYDIUM.includes("is asked every")) return;
  const now = EXCHANGES.flatMap((e) => (typeof m.left[e] === "string" ? [e] : Object.keys(m.left[e] ?? {}).map((t) => `${e} ${t}`))).join(", ");
  if (now !== missing) say(now ? `missing: ${EXCHANGES.flatMap((e) => (m.left[e] ? [`${e} ${JSON.stringify(m.left[e])}`] : [])).join("; ")}` : "all there again");
  missing = now;
}

let stop = false;
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => ((stop = true), pools.stop(), process.exit(0)));
while (!stop) {
  const at = (Math.floor(Date.now() / 1000 / TICK) + 1) * TICK;
  await new Promise((r) => setTimeout(r, at * 1000 - Date.now()));
  // not waited for: a slow exchange must not make the next tick late
  void tick(at).catch((e: Error) => say(`NO TICK at ${at}: ${e.message}`));
}
