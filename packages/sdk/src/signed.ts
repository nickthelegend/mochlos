/**
 * What a wallet gives back, checked before it is sent. A wallet can hold several accounts and sign with whichever is
 * active, so a signature from another account is caught here, in words, and not by the network as "bad auth".
 */
import { Keypair, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import type { Signer } from "./chain.js";
import { MochlosError } from "./errors.js";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** `tx` signed by the wallet with the account the app is using. Throws when anything else comes back. */
export async function askWallet(signer: Signer, tx: Transaction, passphrase: string): Promise<Transaction> {
  const { signedTxXdr } = await signer.signTransaction(tx.toXDR(), { networkPassphrase: passphrase, address: signer.publicKey });
  const back = TransactionBuilder.fromXDR(signedTxXdr, passphrase);
  if ("innerTransaction" in back || !same(back.hash(), tx.hash())) throw new MochlosError("The wallet signed something else. Nothing was sent.");
  const key = Keypair.fromPublicKey(signer.publicKey), hash = back.hash();
  if (!back.signatures.some((s) => key.verify(hash, s.signature))) throw new MochlosError(`The wallet signed with another account. Switch it back to ${short(signer.publicKey)}. Nothing was sent.`);
  return back;
}
