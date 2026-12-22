// pnpm keeper            one pass
// pnpm keeper --loop 60  a pass every 60 s
// pnpm keeper --dry-run  report only
import { describe, runOnce } from "./keeper.js";
import { keeperKey } from "./env.js";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const loopAt = args.indexOf("--loop");
const every = loopAt >= 0 ? Number(args[loopAt + 1] ?? 60) : 0;

const k = await keeperKey();
console.log(`keeper ${k.address}${dryRun ? " (dry run)" : ""}`);
let stop = false;
process.on("SIGINT", () => (stop = true));
do {
  const acts = await runOnce(k.signer, { dryRun });
  for (const a of acts) console.log(describe(a));
  if (acts.some((a) => a.paused)) {
    console.error("Paused: this account cannot pay the network fee. Fund it, or wait for testnet rent to fall.");
    process.exitCode = 1;
    break;
  }
  if (!every || stop) break;
  await new Promise((r) => setTimeout(r, every * 1000));
} while (!stop);
