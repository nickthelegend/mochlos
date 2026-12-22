import { appendFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { buyUsdc, friendbot, keypairSigner, TESTNET, txUrl } from "../../src/index.js";

const LOG = new URL("../../../../deployments/testnet-txs.jsonl", import.meta.url);

/** Appends a real testnet tx to the deployment log (the README table is built from it). */
export function record(label: string, hash: string) {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error(`bad tx hash for ${label}: ${hash}`);
  appendFileSync(LOG, JSON.stringify({ label, hash, at: new Date().toISOString() }) + "\n");
  console.log(`  ${label}: ${txUrl(TESTNET, hash)}`);
}

/** A fresh friendbot account holding testnet USDC bought on the DEX. */
export async function freshTrader(xlm = "300") {
  const kp = Keypair.random();
  await friendbot(TESTNET, kp.publicKey());
  const { hash } = await buyUsdc(TESTNET, keypairSigner(kp, TESTNET.passphrase), xlm);
  record(`new trader buys USDC on the testnet DEX (${xlm} XLM)`, hash);
  return { kp, address: kp.publicKey(), signer: keypairSigner(kp, TESTNET.passphrase) };
}

export async function horizonTx(hash: string) {
  const r = await fetch(`${TESTNET.horizonUrl}/transactions/${hash}`);
  if (!r.ok) throw new Error(`horizon ${r.status} for ${hash}`);
  return (await r.json()) as { successful: boolean; ledger: number };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
