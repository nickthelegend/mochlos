import { Keypair } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { ContractHandle, keypairSigner, type Signer } from "../../src/chain.js";
import { MovedError } from "../../src/errors.js";
import { TESTNET } from "../../src/index.js";

/** A handle whose attempts come out as told; the last one goes on for ever. */
function handle(signer: Signer, ...outcomes: unknown[]) {
  const tries: unknown[] = [];
  const h = Object.assign(Object.create(ContractHandle.prototype) as ContractHandle, {
    signer,
    attempt: async () => (tries.push(1), outcomes.length > 1 ? outcomes.shift() : outcomes[0]),
  });
  return { h, tries };
}
const moved = () => new MovedError("raw"), sent = { result: 1n, txHash: "ab" };
const wallet: Signer = { publicKey: Keypair.random().publicKey(), signTransaction: async () => ({ signedTxXdr: "" }) };

it("asks a person once more when others were quicker, and says so first", async () => {
  const told: number[] = [];
  const { h, tries } = handle({ ...wallet, onAgain: () => void told.push(tries.length) }, moved(), moved(), sent);
  expect(await h.write("open")).toBe(sent);
  // before the second window, and before the third
  expect(told).toEqual([1, 2]);
});

it("stops after the third time, or when they don't want to", async () => {
  const { h, tries } = handle(keypairSigner(Keypair.random(), TESTNET.passphrase), moved());
  await expect(h.write("open")).rejects.toThrow(MovedError);
  expect(tries).toHaveLength(3);
  const no = handle({ ...wallet, onAgain: () => Promise.reject(new Error("no")) }, moved(), sent);
  await expect(no.h.write("open")).rejects.toThrow("no");
  expect(no.tries).toHaveLength(1);
});

it("a fee that was too low is offered higher once", async () => {
  const { h, tries } = handle(wallet, "fee");
  await expect(h.write("open")).rejects.toThrow("Testnet storage got dearer");
  expect(tries).toHaveLength(2);
});
