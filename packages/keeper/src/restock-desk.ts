/**
 * What each swap desk can fill now. And it restocks the one for coins with test XLM, from outside. No owner key: anyone may send the desk a token and take another at
 * Reflector's price, less its 10 bps.
 *
 * A 3x buy takes three times its money in XLM out of the desk, and a redeem brings it back. After many buys the desk runs
 * short and 3x XLM can't be bought until somebody sells it XLM. This does.
 *
 * The desk for stocks holds test tokens that only we can issue, so nobody else can refill it.
 *
 *   pnpm restock:desk             the largest buy and redeem of every fund, sends nothing
 *   pnpm restock:desk --send 4    swaps in 9,900 XLM from each of 4 throwaway accounts (1 to 8)
 *
 * Friendbot funds the throwaways and their keys stay in memory. The USDC the desk pays goes to the keeper's account.
 */
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { ContractHandle, DESK_ERRORS, friendbot, fromUnits, funds, keypairSigner, RESTOCK_BELOW, TESTNET, toUnits, tradeRoom, trustUsdc } from "@mochlos/sdk";
import { keeperKey, REPO } from "./env.js";

const EACH = 9_900;
const { v2_desk: desk, token_XLM: XLM, token_USDC: USDC } = TESTNET.d;
const at = process.argv.indexOf("--send");
const times = at < 0 ? 0 : Number(process.argv[at + 1] ?? 1);
if (!Number.isInteger(times) || times < 0 || times > 8) throw new Error("--send takes a number from 1 to 8");

const reads = await ContractHandle.connect(TESTNET, desk, DESK_ERRORS);
const record = (label: string, hash: string) => {
  appendFileSync(resolve(REPO, "deployments/testnet-txs.jsonl"), JSON.stringify({ label, hash, at: new Date().toISOString() }) + "\n");
  console.log(`${label}  ${hash}`);
};
async function show() {
  const [xlm, usdc] = await Promise.all([reads.read<bigint>("reserve", { token: XLM }), reads.read<bigint>("reserve", { token: USDC })]);
  console.log(`the desk for coins holds ${fromUnits(xlm).toFixed(0)} XLM and ${fromUnits(usdc).toFixed(0)} USDC`);
  for (const f of funds(TESTNET).filter((f) => f.version !== 1)) {
    const room = await tradeRoom(TESTNET, f).catch((e: Error) => e);
    if (room instanceof Error) {
      console.log(`${`${f.target}x ${f.assetId}`.padEnd(9)} ${room.message}`);
      continue;
    }
    const most = Math.floor(fromUnits(room.buy));
    console.log(`${`${f.target}x ${f.assetId}`.padEnd(9)} largest buy $${most}, largest redeem $${Math.floor(fromUnits(room.sell))}${most < RESTOCK_BELOW ? `, under the $${RESTOCK_BELOW} we keep it at` : ""}`);
  }
}

await show();
if (!times) console.log("Nothing sent. Add --send 1 to swap in 9,900 XLM.");
else {
  const keeper = await keeperKey();
  await trustUsdc(TESTNET, keeper.signer);
  for (let i = 1; i <= times; i++) {
    const kp = Keypair.random();
    await friendbot(TESTNET, kp.publicKey());
    const signer = keypairSigner(kp, TESTNET.passphrase);
    const token = await ContractHandle.connect(TESTNET, XLM, {}, signer);
    const swap = await ContractHandle.connect(TESTNET, desk, DESK_ERRORS, signer);
    const amount = toUnits(EACH);
    const out = await reads.read<bigint>("quote", { token_in: XLM, token_out: USDC, amount_in: amount });
    const sent = await token.write("transfer", { from: kp.publicKey(), to: desk, amount });
    record(`desk restock ${i} of ${times}: a throwaway sends it ${EACH} XLM`, sent.txHash);
    const got = await swap.write<bigint>("swap", { token_in: XLM, token_out: USDC, min_out: (out * 99n) / 100n, to: keeper.address });
    record(`desk restock ${i} of ${times}: swapped for ${fromUnits(got.result).toFixed(2)} USDC at Reflector's price`, got.txHash);
  }
  await show();
}
