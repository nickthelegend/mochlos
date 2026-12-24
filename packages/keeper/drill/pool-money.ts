// Test USDC for the first pool, bought on the testnet DEX with Friendbot's test XLM. One throwaway account after the other, each
// sells its XLM and the USDC goes straight to <to>. Stops at the first account Friendbot refuses. Testnet only, worth nothing.
//   npx tsx drill/pool-money.ts <to> <usdc it should have>
import { Asset, Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { friendbot, TESTNET, tokenBalance, usdcAsset } from "@mochlos/sdk";

const [to, want] = [process.argv[2]!, Number(process.argv[3])], XLM = "9990";
const horizon = new Horizon.Server(TESTNET.horizonUrl);
const has = async () => Number(await tokenBalance(TESTNET, TESTNET.d.token_USDC, to)) / 1e7;
for (let now = await has(), i = 1; now < want; i++) {
  const k = Keypair.random();
  await friendbot(TESTNET, k.publicKey());
  const best = (await horizon.strictSendPaths(Asset.native(), XLM, [usdcAsset]).call()).records[0];
  if (!best) throw new Error("nobody sells test USDC for XLM right now");
  const path = best.path.map((p) => (p.asset_type === "native" ? Asset.native() : new Asset(p.asset_code, p.asset_issuer)));
  const tx = new TransactionBuilder(await horizon.loadAccount(k.publicKey()), { fee: "10000", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.pathPaymentStrictSend({ sendAsset: Asset.native(), sendAmount: XLM, destination: to, destAsset: usdcAsset, destMin: (Number(best.destination_amount) * 0.98).toFixed(7), path }))
    .setTimeout(60)
    .build();
  tx.sign(k);
  const { hash } = await horizon.submitTransaction(tx);
  await new Promise((r) => setTimeout(r, 15_000));
  now = await has();
  console.log(`${i}: ${XLM} XLM, now ${now.toFixed(2)} USDC  ${hash}`);
}
