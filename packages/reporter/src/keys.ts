import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { friendbot, TESTNET } from "@mochlos/sdk";
import { EXCHANGES } from "./sources.js";
import type { Keys } from "./reporter.js";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const FILE = process.env.STOCK_KEYS || resolve(REPO, ".keeper/stock-reporter.json");

/**
 * Four throwaway testnet keys: one for each reporter, which only sign, and one that pays the fees and has no say in any
 * price. Made at the first start, kept in one file that only its owner can read (gitignored), never printed.
 */
export async function reporterKeys(): Promise<Keys> {
  if (!existsSync(FILE)) {
    mkdirSync(dirname(FILE), { recursive: true });
    const made = Object.fromEntries([...EXCHANGES, "PAYER"].map((n) => [n, Keypair.random().secret()]));
    writeFileSync(FILE, JSON.stringify(made, null, 1) + "\n", { mode: 0o600, flag: "wx" });
  }
  const secrets = JSON.parse(readFileSync(FILE, "utf8")) as Record<string, string>;
  const key = (n: string) => {
    try {
      return Keypair.fromSecret(secrets[n]!);
    } catch {
      throw new Error(`${FILE} has no usable key for ${n}`);
    }
  };
  const keys: Keys = { reporters: { KRAKEN: key("KRAKEN"), GATE: key("GATE"), RAYDIUM: key("RAYDIUM") }, payer: key("PAYER") };
  const who = keys.payer.publicKey();
  if ((await fetch(`${TESTNET.horizonUrl}/accounts/${who}`)).status === 404) await friendbot(TESTNET, who);
  return keys;
}
