// pnpm trade:keeper             fills orders, closes at take profit and stop loss, liquidates, until it is stopped
// TRADE: the contract, else deployments/testnet.json. TICKS: where the signed ticks come from.
// TRADE_KEEPER_KEYS: its accounts' key file, else .keeper/trade-keeper.json. PORT: answers on http://localhost:PORT/health
import { createServer } from "node:http";
import { rpcServer, spendable, TESTNET } from "@mochlos/sdk";
import { setting } from "./env.js";
import { follow, keeperAccounts, TradeKeeper } from "./trade-keeper.js";

const contract = setting("TRADE") || (TESTNET.d as Record<string, string>).trade;
const ticks = setting("TICKS") || (TESTNET.d as Record<string, string>).ticks;
if (!contract || !ticks) {
  console.error("Set TRADE and TICKS, or put trade and ticks into deployments/testnet.json.");
  process.exit(1);
}
const say = (text: string) => console.log(`${new Date().toISOString().slice(0, 19)}Z ${text}`);
const keys = await keeperAccounts(8);
const k = await TradeKeeper.start(contract, keys, (d) => say(`${d.what} ${d.ticker} ${d.id}: ${d.error ?? `${d.outcome ?? "done"}${d.took ? ` after ${d.took} s` : ""} ${d.tx}`}`));
say(`trade ${contract}, ticks from ${ticks}, ${keys.length} accounts`);

let lastTick = 0, xlm: number[] = [];
const port = Number(setting("PORT") ?? 0);
if (port) {
  createServer((req, res) => {
    const now = Date.now();
    const why = k.error ?? (now - (k.looked ?? 0) > 60_000 ? "It hasn't looked for a minute." : now / 1000 - lastTick > 60 ? "No tick for a minute." : undefined);
    const known = req.method === "GET" && (req.url ?? "").split("?")[0]!.endsWith("/health");
    const body = known ? { service: "mochlos-trade-keeper", ok: !why, why, trade: contract, lastTick, watching: k.open, inLine: k.waiting, newKeysFrom: k.newKeys, xlm, last: k.done.slice(-10).reverse() } : { error: "not found" };
    res.writeHead(known ? (why ? 503 : 200) : 404, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" }).end(JSON.stringify(body));
  }).listen(port);
}

const ends = new AbortController();
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => (ends.abort(), setTimeout(() => process.exit(0), 20_000).unref()));
const balances = async () => {
  xlm = await Promise.all(keys.map(async (key) => Math.floor(Number(await spendable(rpcServer(TESTNET), key.publicKey())) / 1e7)));
};
await balances().catch(() => {});
setInterval(() => void balances().catch(() => {}), 600_000).unref();

while (!ends.signal.aborted) {
  // a line that says nothing for a minute is dead
  const quiet = new AbortController();
  let timer = setTimeout(() => quiet.abort(), 60_000);
  await follow(ticks, (t) => {
    clearTimeout(timer);
    timer = setTimeout(() => quiet.abort(), 60_000);
    lastTick = t.at;
    void k.tick(t);
  }, AbortSignal.any([ends.signal, quiet.signal])).catch((e: Error) => !ends.signal.aborted && say(`no ticks: ${e.message}`));
  clearTimeout(timer);
  if (!ends.signal.aborted) await new Promise((r) => setTimeout(r, 3_000));
}
say("stopped");
