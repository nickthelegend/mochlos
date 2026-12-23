// pnpm keeper                           one pass
// pnpm keeper --loop 60                 a pass every 60 s
// pnpm keeper --loop 60 --leave 60      leaves the paid work to others: a fund inside its band waits 60 minutes for somebody
//                                       else, then it is levelled, also when that pays a little less than it costs
// pnpm keeper --loop 60 --health 5261   answers on http://localhost:5261/health how it is doing and how much XLM is left
// pnpm keeper --dry-run                 report only
import { createServer } from "node:http";
import { parseArgs } from "node:util";
import { rpcServer, spendable, TESTNET } from "@mochlos/sdk";
import { describe, health, runOnce, STUCK_MS, watched, type Shift } from "./keeper.js";
import { keeperKey } from "./env.js";

const { values: said } = parseArgs({ options: { "dry-run": { type: "boolean" }, loop: { type: "string" }, leave: { type: "string" }, health: { type: "string" } } });
const number = (name: "loop" | "leave" | "health", most: number) => {
  if (said[name] === undefined) return 0;
  const n = Number(said[name]);
  if (Number.isInteger(n) && n > 0 && n <= most) return n;
  console.error(`--${name} needs a whole number from 1 to ${most}`);
  process.exit(1);
};
const dryRun = said["dry-run"] ?? false;
const every = number("loop", 86_400);
const leave = number("leave", 1_440) * 60;
const port = number("health", 65_535);
if (port && !every) {
  console.error("--health needs --loop: a single pass has nobody to ask it");
  process.exit(1);
}

let wake = () => {};
let stop = false;
for (const s of ["SIGINT", "SIGTERM"] as const)
  process.on(s, () => {
    stop = true;
    wake();
  });

const k = await keeperKey();
const shift: Shift = { account: k.address, since: Date.now(), sent: 0, trouble: [] };
console.log(`keeper ${k.address}${dryRun ? " (dry run)" : ""}`);
const server = port
  ? createServer((req, res) => {
      const known = req.method === "GET" && new URL(req.url ?? "/", "http://localhost").pathname.endsWith("/health");
      const { code, body } = known ? health(shift) : { code: 404, body: { error: "not found" } };
      res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
    }).listen(port)
  : undefined;

let quiet = 0;
do {
  // an answer that never comes must not end the keeper's work: whoever started it starts it again
  const stuck = setTimeout(() => {
    console.error("Testnet hasn't answered for ten minutes. Stopping, so that it can be started again.");
    process.exit(1);
  }, STUCK_MS);
  const before = shift.error;
  try {
    const acts = await runOnce(k.signer, { dryRun, leave, over: () => stop });
    for (const a of acts) if (!every || a.tx || a.action === "error") console.log(every ? `${new Date().toISOString()} ${describe(a)}` : describe(a));
    shift.xlm = Number(await spendable(rpcServer(TESTNET), k.address)) / 1e7;
    shift.sent += acts.filter((a) => a.tx).length;
    const last = acts.filter((a) => a.tx).at(-1);
    if (last) shift.last = { at: last.at, what: `${last.action} ${last.target}`, tx: last.tx! };
    shift.trouble = acts.filter((a) => a.action === "error").map((a) => `${a.target}: ${a.detail}`);
    shift.notes = watched(acts);
    const dry = acts.find((a) => a.paused);
    shift.error = dry && `Paused: ${shift.xlm.toFixed(2)} XLM left. ${dry.detail} Send test XLM to ${k.address}.`;
    shift.looked = Date.now();
    if (dry && !every) process.exitCode = 1;
    if (every && quiet++ % 60 === 0) console.log(`${new Date().toISOString()} ${shift.sent} sent so far, ${shift.xlm.toFixed(2)} XLM left`);
  } catch (e) {
    if (!every) throw e;
    shift.error = `Could not look: ${(e as Error).message}`;
  } finally {
    clearTimeout(stuck);
  }
  // the same trouble is told once, not every minute
  if (shift.error && shift.error !== before) console.error(new Date().toISOString(), shift.error);
  if (!every || stop) break;
  await new Promise<void>((r) => {
    const t = setTimeout(r, every * 1000);
    wake = () => (clearTimeout(t), r());
  });
} while (!stop);
server?.close();
server?.closeAllConnections();
