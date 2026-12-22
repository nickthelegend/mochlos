/**
 * The command line keeper's own account on testnet. Each account here has given nearly all its XLM away, so it cannot pay
 * for one call: it has to get more by itself, once, and then do its round. Every call it sends is one anybody may send.
 */
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { Asset, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { friendbot, keypairSigner, rpcServer, scan, spendable, TESTNET, topUpsUsed, trustUsdc } from "@mochlos/sdk";
import { describe, expect, it } from "vitest";
import { REPO } from "../../src/env.js";
import { runOnce } from "../../src/keeper.js";

const record = (label: string, hash: string) => appendFileSync(resolve(REPO, "deployments/testnet-txs.jsonl"), JSON.stringify({ label, hash, at: new Date().toISOString() }) + "\n");

/** An account that has given its XLM away, and every word it says about getting more. */
async function drained() {
  const server = rpcServer(TESTNET);
  const kp = Keypair.random();
  const other = Keypair.random();
  await Promise.all([kp, other].map((k) => friendbot(TESTNET, k.publicKey())));
  await new Promise((r) => setTimeout(r, 6000));
  const give = new TransactionBuilder(await server.getAccount(kp.publicKey()), { fee: "100", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.payment({ destination: other.publicKey(), asset: Asset.native(), amount: "9998.999" }))
    .setTimeout(60)
    .build();
  give.sign(kp);
  const sent = await server.sendTransaction(give);
  const paid = await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1000 });
  expect(paid.status).toBe("SUCCESS");
  expect(await spendable(server, kp.publicKey())).toBeLessThan(20_000n);
  const signer = keypairSigner(kp, TESTNET.passphrase);
  const said: boolean[] = [];
  signer.onTopUp = (busy) => said.push(busy);
  return { kp, signer, said };
}

describe("the keeper's account", () => {
  it("can open its USDC trustline with no XLM left", async () => {
    const { kp, signer, said } = await drained();
    const { hash } = (await trustUsdc(TESTNET, signer))!;
    record("a keeper with no XLM left gets a top-up, then opens its USDC trustline", hash);
    expect(said).toEqual([true, false]);
    expect(await topUpsUsed(kp.publicKey())).toBe(1);
    expect(await trustUsdc(TESTNET, signer)).toBeNull();
  });


  it("gets more test XLM when it has run out, and then does its round", async (ctx) => {
    const open = (await scan(TESTNET)).filter((j) => j.action === "settle");
    if (!open.length) return ctx.skip("no note is due right now");
    const { kp, signer, said } = await drained();
    const acts = await runOnce(signer, { persist: false });
    const done = acts.filter((a) => a.action === "settle");
    expect(done.length, JSON.stringify(acts.filter((a) => a.action === "error"))).toBeGreaterThan(0);
    for (const a of done) expect(a.tx).toMatch(/^[0-9a-f]{64}$/);
    expect(said).toEqual([true, false]); // one top-up, not one per call
    expect(await topUpsUsed(kp.publicKey())).toBe(1);
    const rows = (await (await fetch(`${TESTNET.horizonUrl}/accounts/${kp.publicKey()}/payments?order=desc&limit=10`)).json()) as { _embedded: { records: { type: string; transaction_hash: string }[] } };
    record("a keeper with no XLM left gets a top-up: a throwaway merges into it", rows._embedded.records.find((x) => x.type === "account_merge")!.transaction_hash);

    // a turn it left alone says what it would have earned and cost
    for (const a of acts.filter((x) => x.skipped)) expect(a.detail).toMatch(/^left for later: pays \$[\d.]+, fee [\d.,]+ XLM/);
  });
});
