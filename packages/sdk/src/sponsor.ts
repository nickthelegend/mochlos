/**
 * Who pays when the fee does not fit the transaction a wallet signs. An ordinary transaction can offer 429 XLM at most;
 * above that it has to travel inside a fee bump. A browser wallet gives us a signature and not its key, and not every
 * wallet is known to sign fee bumps. So the wallet signs the one ordinary transaction it always signs, offering nothing,
 * and a throwaway friendbot account wraps it and pays. Its key is made here and stays in memory. Testnet only.
 */
import { Keypair, Networks, Transaction, TransactionBuilder, xdr, type rpc } from "@stellar/stellar-sdk";
import { friendbot, type Signer } from "./chain.js";
import { payWith, spendable, type Payable } from "./fee-bump.js";
import type { MochlosNetwork } from "./network.js";
import { MOST, OutOfReachError, topUp, topUpsFor, topUpsUsed } from "./top-up.js";

const sponsors = new Map<string, Keypair>();

/** What this wallet has had so far: accounts merged into it, and throwaways that paid its fees. Read from the ledger. */
async function used(net: MochlosNetwork, wallet: string): Promise<number> {
  const seen = new Set<string>();
  for (let cursor = ""; ; ) {
    const r = await fetch(`${net.horizonUrl}/accounts/${wallet}/transactions?limit=200&cursor=${cursor}`, { signal: AbortSignal.timeout(30_000) });
    if (r.status === 404) break;
    if (!r.ok) throw new Error(`Testnet didn't say what this wallet has had (HTTP ${r.status}).`);
    const rows = ((await r.json()) as { _embedded: { records: { source_account: string; fee_account: string; paging_token: string }[] } })._embedded.records;
    for (const x of rows) if (x.source_account === wallet && x.fee_account !== wallet) seen.add(x.fee_account);
    if (rows.length < 200) break;
    cursor = rows[rows.length - 1].paging_token;
  }
  const mine = sponsors.get(wallet);
  if (mine) seen.add(mine.publicKey());
  return seen.size + (await topUpsUsed(wallet, net.horizonUrl));
}

/** Throwaway accounts it takes to offer `max` stroops for this wallet. Undefined: more than it may have. */
export async function sponsorsNeeded(net: MochlosNetwork, server: rpc.Server, wallet: string, max: bigint): Promise<number | undefined> {
  const kp = sponsors.get(wallet);
  const short = max - (kp ? await spendable(server, kp.publicKey()) : 0n);
  return short > 0n ? topUpsFor(short, await used(net, wallet)) : 0;
}

/** The account that pays for this wallet, holding at least `max` stroops. */
export async function sponsorFor(net: MochlosNetwork, server: rpc.Server, wallet: string, max: bigint): Promise<Keypair> {
  if (net.passphrase !== Networks.TESTNET) throw new Error("Paying a wallet's fees is for Stellar testnet only.");
  if ((await sponsorsNeeded(net, server, wallet, max)) === undefined) throw new OutOfReachError(max, MOST);
  let kp = sponsors.get(wallet);
  if (!kp) {
    kp = Keypair.random();
    await friendbot(net, kp.publicKey());
    // the RPC can be a ledger behind friendbot
    for (let i = 0; i < 15 && !(await server.getAccount(kp.publicKey()).catch(() => undefined)); i++) await new Promise((r) => setTimeout(r, 1000));
    sponsors.set(wallet, kp);
  }
  const short = max - (await spendable(server, kp.publicKey()));
  if (short > 0n) await topUp(server, kp.publicKey(), short, { horizon: net.horizonUrl });
  return kp;
}

/** `tx` signed by the wallet as an ordinary transaction, inside a fee bump the sponsor signs and pays for. */
export async function payFor(signer: Signer, sponsor: Keypair, tx: Transaction, sim: rpc.Api.SimulateTransactionSuccessResponse, resourceFee: number): Promise<Payable> {
  const draft = payWith(sponsor, tx, sim, resourceFee); // sets the two fees; its inner signature is not the wallet's, so it goes
  if (!("innerTransaction" in draft)) throw new Error("this fee fits an ordinary transaction");
  const env = draft.innerTransaction.toEnvelope();
  if (env.type !== "envelopeTypeTx") throw new Error("not a v1 transaction");
  const bare = new Transaction(xdr.TransactionEnvelope.envelopeTypeTx(new xdr.TransactionV1Envelope({ tx: env.value.tx, signatures: [] })), tx.networkPassphrase);
  const { signedTxXdr } = await signer.signTransaction(bare.toXDR(), { networkPassphrase: tx.networkPassphrase, address: signer.publicKey });
  const inner = TransactionBuilder.fromXDR(signedTxXdr, tx.networkPassphrase);
  if ("innerTransaction" in inner || String(inner.hash()) !== String(bare.hash())) throw new Error("The wallet signed something else. Nothing was sent.");
  const outer = TransactionBuilder.buildFeeBumpTransaction(sponsor, "100", inner, tx.networkPassphrase);
  outer.sign(sponsor);
  return outer;
}
