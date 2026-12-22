import { Account, Asset, FeeBumpTransaction, Keypair, Networks, Operation, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { askWallet, type Signer } from "../../src/index.js";

const mine = Keypair.random(), other = Keypair.random();
const pay = (amount: string) =>
  new TransactionBuilder(new Account(mine.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: other.publicKey(), asset: Asset.native(), amount }))
    .setTimeout(0)
    .build();
/** A wallet that does `back` with what it is asked to sign. */
const wallet = (back: (tx: Transaction) => Transaction | FeeBumpTransaction): Signer => ({
  publicKey: mine.publicKey(),
  signTransaction: async (x) => ({ signedTxXdr: back(TransactionBuilder.fromXDR(x, Networks.TESTNET) as Transaction).toXDR() }),
});
const signedBy = (tx: Transaction, kp: Keypair) => (tx.sign(kp), tx);
const ask = (w: Signer) => askWallet(w, pay("1"), Networks.TESTNET);

describe("what a wallet gives back", () => {
  it("the same transaction, signed by the app's account", async () => {
    expect((await ask(wallet((tx) => signedBy(tx, mine)))).signatures).toHaveLength(1);
  });
  it("signed by another account in the same wallet", async () => {
    await expect(ask(wallet((tx) => signedBy(tx, other)))).rejects.toThrow(/signed with another account\. Switch it back to G/);
  });
  it("not signed at all", async () => {
    await expect(ask(wallet((tx) => tx))).rejects.toThrow(/another account/);
  });
  it("a different transaction", async () => {
    await expect(ask(wallet(() => signedBy(pay("1000"), mine)))).rejects.toThrow(/signed something else/);
  });
  it("wrapped in a fee bump nobody asked for", async () => {
    await expect(ask(wallet((tx) => TransactionBuilder.buildFeeBumpTransaction(mine, "200", signedBy(tx, mine), Networks.TESTNET)))).rejects.toThrow(/signed something else/);
  });
});
