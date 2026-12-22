/**
 * Writes every contract event so far to deployments/events.jsonl. The RPC forgets
 * events after about a week; the file keeps the full history for the app and the docs.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FIRST_LEDGER, readEvents, TESTNET, type ChainEvent } from "@mochlos/sdk";

const file = fileURLToPath(new URL("../../../deployments/events.jsonl", import.meta.url));
const saved: ChainEvent[] = existsSync(file)
  ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as ChainEvent)
  : [];
const last = saved.reduce((m, e) => Math.max(m, e.ledger), FIRST_LEDGER - 1);
const { events, latest } = await readEvents(TESTNET, last + 1);
const all = [...saved, ...events].sort((a, b) => (a.id < b.id ? -1 : 1));
writeFileSync(file, all.map((e) => JSON.stringify(e)).join("\n") + "\n");
console.log(`${events.length} new, ${all.length} in total, up to ledger ${latest}`);
