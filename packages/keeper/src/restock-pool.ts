/**
 * What each Blend pool behind the funds can still lend in USDC. And it supplies more, from outside: anyone may.
 *
 * A 3x buy borrows twice its money from Blend. After many buys nothing is left to borrow, and nobody can buy until somebody
 * redeems or somebody lends. On testnet nobody but us lends, so this does.
 *
 *   pnpm restock:pool           what each pool can lend and what is missing, sends nothing
 *   pnpm restock:pool --send    supplies what is missing
 *
 * Friendbot funds a throwaway account, which sells its XLM for test USDC on the testnet exchange and supplies all of that. Its key
 * stays in memory, so nobody takes the money out again.
 */
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { borrowApr, borrowed, buyUsdc, ContractHandle, friendbot, fromUnits, funds, keypairSigner, lendable, poolOf, RESTOCK_BELOW, supplied, supplyFor, TESTNET, tokenBalance, toUnits, tradeRoom, type Reserve } from "@mochlos/sdk";
import { REPO } from "./env.js";

/** Three buys of the largest one-tap size in a 3x fund, one after another, and then every fund still takes RESTOCK_BELOW. */
const TAP = 500;
const TIMES = 3;
const WANT = toUnits(2 * (TIMES * TAP + Math.ceil(RESTOCK_BELOW / 0.99)));
/** Blend's request type for "supply, but not as collateral". */
const SUPPLY = 0;
const SELLS = "9900";
const MOST = 4;
const { token_USDC: USDC } = TESTNET.d;
const send = process.argv.includes("--send");
const usd = (x: bigint) => `$${Math.floor(fromUnits(x)).toLocaleString("en-US")}`;
const record = (label: string, hash: string) => {
  appendFileSync(resolve(REPO, "deployments/testnet-txs.jsonl"), JSON.stringify({ label, hash, at: new Date().toISOString() }) + "\n");
  console.log(`${label}  ${hash}`);
};

const ours = funds(TESTNET).filter((f) => f.version !== 1);
let short = false;
for (const id of new Set(ours.map((f) => poolOf(TESTNET, f)))) {
  const pool = await ContractHandle.connect(TESTNET, id, {});
  const show = async () => {
    const r = await pool.read<Reserve>("get_reserve", { asset: USDC });
    const missing = supplyFor(r, WANT);
    console.log(`Blend pool ${id}: ${usd(supplied(r))} supplied, ${usd(borrowed(r))} lent at ${(Number(borrowApr(r)) / 1e5).toFixed(1)}% a year, ${usd(lendable(r))} left to lend${missing ? `, ${usd(missing)} missing` : ""}`);
    for (const f of ours.filter((x) => x.long && poolOf(TESTNET, x) === id)) {
      const room = await tradeRoom(TESTNET, f).catch((e: Error) => e);
      if (room instanceof Error) {
        console.log(`  ${`${f.target}x ${f.assetId}`.padEnd(8)} ${room.message}`);
        continue;
      }
      const { buy, limit } = room;
      console.log(`  ${`${f.target}x ${f.assetId}`.padEnd(8)} largest buy ${usd(buy)}, set by ${limit === "pool" ? "what Blend can lend" : "the swap desk's stock"}`);
    }
    return missing;
  };
  let missing = await show();
  if (missing && !send) short = true;
  for (let i = 1; missing && send; i++) {
    if (i > MOST) throw new Error(`${MOST} accounts weren't enough. Is test USDC dearer than usual?`);
    const kp = Keypair.random();
    const who = kp.publicKey();
    const signer = keypairSigner(kp, TESTNET.passphrase);
    await friendbot(TESTNET, who);
    const bought = await buyUsdc(TESTNET, signer, SELLS);
    const amount = await tokenBalance(TESTNET, USDC, who);
    record(`Blend restock: a throwaway buys ${fromUnits(amount).toFixed(2)} test USDC for ${SELLS} XLM on the testnet exchange`, bought.hash);
    const lender = await ContractHandle.connect(TESTNET, id, {}, signer);
    const sent = await lender.write("submit", { from: who, spender: who, to: who, requests: [{ address: USDC, amount, request_type: SUPPLY }] });
    record("Blend restock: it supplies all of that, so that the funds have something to borrow", sent.txHash);
    missing = await show();
  }
}
console.log(send ? "Done." : short ? "Nothing sent. Add --send to supply what is missing." : "Nothing is missing, nothing sent.");
