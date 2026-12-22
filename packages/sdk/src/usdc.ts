/**
 * Testnet USDC (Circle's testnet issuer). There is no USDC faucet here: a
 * new account buys some on the testnet DEX with friendbot XLM.
 */
import { Asset, Horizon, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { ContractHandle, type Signer } from "./chain.js";
import { spendable } from "./fee-bump.js";
import type { MochlosNetwork } from "./network.js";
import { rpcServer } from "./read.js";
import { topUp } from "./top-up.js";

export const USDC_ISSUER_TESTNET = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const usdcAsset = new Asset("USDC", USDC_ISSUER_TESTNET);

export async function tokenBalance(net: MochlosNetwork, token: string, id: string): Promise<bigint> {
  const h = await ContractHandle.connect(net, token, {});
  return BigInt(await h.read<bigint>("balance", { id }));
}

export async function hasUsdcTrustline(net: MochlosNetwork, account: string): Promise<boolean> {
  const acc = await new Horizon.Server(net.horizonUrl).loadAccount(account);
  return acc.balances.some((b) => "asset_code" in b && b.asset_code === "USDC" && "asset_issuer" in b && b.asset_issuer === USDC_ISSUER_TESTNET);
}

/** Lets an account hold testnet USDC. Does nothing if it already can. */
export async function trustUsdc(net: MochlosNetwork, signer: Signer): Promise<{ hash: string } | null> {
  if (await hasUsdcTrustline(net, signer.publicKey)) return null;
  const horizon = new Horizon.Server(net.horizonUrl);
  const tx = new TransactionBuilder(await horizon.loadAccount(signer.publicKey), { fee: "10000", networkPassphrase: net.passphrase })
    .addOperation(Operation.changeTrust({ asset: usdcAsset }))
    .setTimeout(120)
    .build();
  const signed = await signer.signTransaction(tx.toXDR(), { networkPassphrase: net.passphrase });
  return { hash: (await horizon.submitTransaction(TransactionBuilder.fromXDR(signed.signedTxXdr, net.passphrase))).hash };
}

/** Adds the USDC trustline if missing, then swaps `xlm` XLM for USDC on the testnet DEX. */
export async function buyUsdc(net: MochlosNetwork, signer: Signer, xlm: string): Promise<{ hash: string }> {
  const horizon = new Horizon.Server(net.horizonUrl);
  const me = signer.publicKey;
  const server = rpcServer(net);
  const short = BigInt(Math.ceil((Number(xlm) + 1) * 1e7)) - (await spendable(server, me));
  if (short > 0n) {
    signer.onTopUp?.(true);
    await topUp(server, me, short, { horizon: net.horizonUrl }).finally(() => signer.onTopUp?.(false));
  }
  const paths = await horizon.strictSendPaths(Asset.native(), xlm, [usdcAsset]).call();
  const best = paths.records[0];
  if (!best) throw new Error("no XLM -> USDC path on the testnet DEX right now");
  const b = new TransactionBuilder(await horizon.loadAccount(me), { fee: "10000", networkPassphrase: net.passphrase });
  if (!(await hasUsdcTrustline(net, me))) b.addOperation(Operation.changeTrust({ asset: usdcAsset }));
  b.addOperation(
    Operation.pathPaymentStrictSend({
      sendAsset: Asset.native(),
      sendAmount: xlm,
      destination: me,
      destAsset: usdcAsset,
      destMin: (Number(best.destination_amount) * 0.97).toFixed(7),
      path: best.path.map((p) => (p.asset_type === "native" ? Asset.native() : new Asset(p.asset_code, p.asset_issuer))),
    }),
  );
  const signed = await signer.signTransaction(b.setTimeout(120).build().toXDR(), { networkPassphrase: net.passphrase });
  const res = await horizon.submitTransaction(TransactionBuilder.fromXDR(signed.signedTxXdr, net.passphrase));
  return { hash: res.hash };
}
