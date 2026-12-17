/**
 * Mochlos keeper: one pass over every fund and every open note.
 * - fund out of band   -> rebalance (permissionless)
 * - fund past ripcord  -> ripcord (pays the keeper a bounty)
 * - fund in wind-down  -> unwind its debt
 * - note expired and Reflector has a price for its slot -> settle
 * Every action is a real testnet transaction, logged with its hash.
 */
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { bandState, Fund, funds, fromUnits, Notes, Reflector, TESTNET, txUrl, type Signer } from "@mochlos/sdk";
import { REPO } from "./env.js";

export interface KeeperAction {
  at: string;
  target: string;
  check: string;
  action: "none" | "rebalance" | "ripcord" | "unwind" | "settle" | "error";
  detail: string;
  tx?: string;
}

const LOG = resolve(REPO, "deployments/keeper-log.jsonl");

function log(a: KeeperAction, persist: boolean) {
  if (persist && a.action !== "none") appendFileSync(LOG, JSON.stringify(a) + "\n");
  if (a.tx) appendFileSync(resolve(REPO, "deployments/testnet-txs.jsonl"), JSON.stringify({ label: `keeper ${a.action} ${a.target}`, hash: a.tx, at: a.at }) + "\n");
}

/** Reads every fund and open note and returns what a keeper would do (no transactions). */
export async function inspect() {
  const out: { target: string; state: string; leverage?: number; band?: [number, number]; ripcord?: number; expiry?: number; nav?: number }[] = [];
  for (const info of funds(TESTNET)) {
    const f = await Fund.connect(TESTNET, info);
    const [s, c] = await Promise.all([f.snapshot(), f.config()]);
    const state = s.wind_down && s.debt > 0n ? "unwind" : bandState(s, c);
    out.push({ target: info.key, state, leverage: fromUnits(s.leverage), band: info.band, ripcord: info.ripcord, nav: fromUnits(s.nav) });
  }
  const notes = await Notes.connect(TESTNET);
  const now = Date.now() / 1000;
  for (const id of await notes.openNotes()) {
    const n = await notes.note(BigInt(id));
    out.push({ target: `note ${id}`, state: Number(n.expiry) <= now ? "expired" : "open", expiry: Number(n.expiry) });
  }
  return out;
}

export async function runOnce(signer: Signer, opts: { dryRun?: boolean; persist?: boolean } = {}): Promise<KeeperAction[]> {
  const persist = opts.persist ?? true;
  const actions: KeeperAction[] = [];
  const push = (a: KeeperAction) => {
    actions.push(a);
    log(a, persist);
  };
  for (const info of funds(TESTNET)) {
    const at = new Date().toISOString();
    try {
      const f = await Fund.connect(TESTNET, info, signer);
      const [s, c] = await Promise.all([f.snapshot(), f.config()]);
      const lev = fromUnits(s.leverage).toFixed(3);
      const st = s.wind_down && s.debt > 0n ? "unwind" : bandState(s, c);
      const check = `${lev}x, band ${info.band.join("..")}, ripcord ${info.ripcord}: ${st}`;
      if (st === "in-band" || st === "empty" || st === "stale" || opts.dryRun) {
        push({ at, target: info.key, check, action: "none", detail: st === "stale" ? "Reflector price is stale: no action" : "nothing to do" });
        continue;
      }
      if (st === "ripcord") {
        const r = await f.ripcord(signer.publicKey);
        push({ at, target: info.key, check, action: "ripcord", detail: `bounty ${fromUnits(BigInt(r.result))} USDC`, tx: r.txHash });
      } else if (st === "unwind") {
        const r = await f.unwind(signer.publicKey);
        push({ at, target: info.key, check, action: "unwind", detail: `leverage now ${fromUnits(BigInt(r.result)).toFixed(3)}x`, tx: r.txHash });
      } else {
        const r = await f.rebalance(signer.publicKey);
        push({ at, target: info.key, check, action: "rebalance", detail: `${st}: leverage now ${fromUnits(BigInt(r.result)).toFixed(3)}x`, tx: r.txHash });
      }
    } catch (e) {
      push({ at, target: info.key, check: "", action: "error", detail: (e as Error).message });
    }
  }
  const notes = await Notes.connect(TESTNET, signer);
  const feeds = { XLM: await Reflector.xlm(TESTNET), GOLD: await Reflector.gold(TESTNET) } as const;
  for (const id of await notes.openNotes()) {
    const at = new Date().toISOString();
    try {
      const n = await notes.note(BigInt(id));
      const slot = Math.ceil(Number(n.expiry) / 300) * 300;
      const last = await feeds[n.market as "XLM" | "GOLD"].last();
      const ready = last !== null && Number(last.timestamp) >= slot;
      const check = `note ${id} ${n.market} expires ${new Date(Number(n.expiry) * 1000).toISOString()}: ${ready ? "Reflector has the expiry slot" : "waiting"}`;
      if (!ready || opts.dryRun) {
        push({ at, target: `note ${id}`, check, action: "none", detail: ready ? "ready to settle" : "not expired yet" });
        continue;
      }
      const r = await notes.settle(BigInt(id));
      push({ at, target: `note ${id}`, check, action: "settle", detail: `paid ${fromUnits(BigInt(r.result))} USDC`, tx: r.txHash });
    } catch (e) {
      push({ at, target: `note ${id}`, check: "", action: "error", detail: (e as Error).message });
    }
  }
  return actions;
}

export function describe(a: KeeperAction) {
  return `[${a.action}] ${a.target} ${a.check} -> ${a.detail}${a.tx ? ` ${txUrl(TESTNET, a.tx)}` : ""}`;
}
