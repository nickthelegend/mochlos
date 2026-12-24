/**
 * The attack on the writers' vault, on testnet with Circle's USDC: a winner who closes the trustline. Also the finer version,
 * where the trustline changes between the simulation and the transaction. Takes 10 to 20 minutes: it waits for a price.
 */
import { Asset, BASE_FEE, Horizon, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { Notes, payoutAt, PriceFeed, TESTNET, tokenBalance, toUnits, usdcAsset, type Signer } from "../../src/index.js";
import { freshTrader, record, sleep } from "./helpers.js";

it("a winner without a trustline is owed, holds nothing up, and is paid once", { timeout: 2_400_000 }, async () => {
  const [owner, caller] = [await freshTrader(), await freshTrader()];
  const horizon = new Horizon.Server(TESTNET.horizonUrl);
  const usdc = usdcAsset.contractId(TESTNET.passphrase);
  const send = async (label: string, ...ops: Parameters<TransactionBuilder["addOperation"]>[0][]) => {
    const b = new TransactionBuilder(await horizon.loadAccount(owner.address), { fee: String(Number(BASE_FEE) * 100), networkPassphrase: TESTNET.passphrase });
    for (const op of ops) b.addOperation(op);
    const tx = b.setTimeout(60).build();
    tx.sign(owner.kp);
    record(label, (await horizon.submitTransaction(tx)).hash);
  };
  const open = () => send("a note's owner opens the USDC trustline", Operation.changeTrust({ asset: usdcAsset }));
  const close = async () => {
    const has = (await horizon.loadAccount(owner.address)).balances.find((b) => "asset_code" in b && b.asset_code === "USDC")!.balance;
    const away = Number(has) > 0 ? [Operation.payment({ destination: caller.address, asset: usdcAsset as Asset, amount: has })] : [];
    await send("a note's owner closes the USDC trustline", ...away, Operation.changeTrust({ asset: usdcAsset, limit: "0" }));
  };

  // three pairs, up and down at the same strike: whatever BTC does, one of each pair wins
  const mine = await Notes.connect(TESTNET, owner.signer);
  const ids: bigint[] = [];
  for (let i = 0; i < 3; i++)
    for (const up of [true, false]) {
      const buy = () => mine.buy(owner.address, { market: "BTC", up, leverage: 50_000_000n, capBps: 200, notional: toUnits(5), tenorSeconds: 600 });
      const got = await buy().catch(() => buy());
      record(`notes: buy a 10-minute BTC note, ${up ? "up" : "down"} to 2% at 5x`, got.txHash);
      ids.push(BigInt(got.result));
    }
  expect(ids[0]).toBeGreaterThan(1000n);
  // nobody can take a premium back before the note has been over for a week
  await expect(mine.refund(ids[0]!)).rejects.toThrow("7 days after its end");
  const feed = await PriceFeed.of(TESTNET, "BTC");
  const last = Math.ceil(Number((await mine.note(ids.at(-1)!)).expiry) / 300) * 300;
  while (Number((await feed.last())?.timestamp ?? 0) < last) await sleep(15_000);

  const read = await Notes.connect(TESTNET);
  const settler = async (before?: () => Promise<void>) => {
    // a wallet that takes a moment to sign, and in that moment the owner's trustline changes
    const signer: Signer = before ? { ...caller.signer, keypair: undefined, signTransaction: async (...a) => (await before(), caller.signer.signTransaction(...a)) } : caller.signer;
    return Notes.connect(TESTNET, signer);
  };
  const winners: bigint[] = [];
  for (const id of ids) {
    const n = await read.note(id);
    // the contract takes the first price at or after the end
    const price = (await feed.history(20)).filter((p) => BigInt(p.timestamp) >= n.expiry).at(-1)!.price;
    if (payoutAt(n, price) > 0n) winners.push(id);
  }
  expect(winners.length, "BTC stood still to the last digit; run it again").toBeGreaterThanOrEqual(3);
  const [a, b, c] = winners as [bigint, bigint, bigint];

  // 1. the trustline is closed: the note settles, the vault is free, the money is owed
  await close();
  const before = await read.vault(), note = await read.note(a);
  const first = await (await settler()).settle(a);
  record("notes: settle a note whose owner has no trustline: owed", first.txHash);
  expect(BigInt(first.result)).toBeGreaterThan(0n);
  expect(await read.owed(owner.address)).toBe(BigInt(first.result));
  expect(before.locked - (await read.vault()).locked).toBe(note.max_payout);

  // 2. closed in the simulation, open in the ledger: paid
  const second = await (await settler(open)).settle(b);
  record("notes: settle while the owner opens the trustline: paid", second.txHash);
  expect(await tokenBalance(TESTNET, usdc, owner.address)).toBe(BigInt(second.result));
  expect(await read.owed(owner.address)).toBe(BigInt(first.result));

  // 3. open in the simulation, closed in the ledger: owed, on top of the first
  const third = await (await settler(close)).settle(c);
  record("notes: settle while the owner closes the trustline: owed", third.txHash);
  const all = BigInt(first.result) + BigInt(third.result);
  expect(await read.owed(owner.address)).toBe(all);

  // a claim fails while it is closed, and pays exactly once after that; anybody can send it
  await expect((await settler()).claim(owner.address)).rejects.toThrow("can't receive USDC yet");
  expect(await read.owed(owner.address)).toBe(all);
  await open();
  const vault = await read.vault();
  const claimed = await (await settler()).claim(owner.address);
  record("notes: somebody else sends the owner what they are owed", claimed.txHash);
  expect(BigInt(claimed.result)).toBe(all);
  expect(await tokenBalance(TESTNET, usdc, owner.address)).toBe(all);
  expect(await read.owed(owner.address)).toBe(0n);
  expect((await read.vault()).payouts).toBe(vault.payouts);
  await expect((await settler()).claim(owner.address)).rejects.toThrow("Nothing is owed");

  // the losers are settled too, so that nothing of this test stays open. Our keeper on the server may have done it by now
  for (const id of ids.filter((x) => ![a, b, c].includes(x))) {
    await (await settler()).settle(id).catch((e: Error) => (/already settled/i.test(e.message) ? undefined : Promise.reject(e)));
    expect((await read.note(id)).settled).toBe(true);
  }
});

it("a deposit around a purchase doesn't bring the premium back", { timeout: 600_000 }, async () => {
  const buyer = await freshTrader("600");
  const usdc = usdcAsset.contractId(TESTNET.passphrase);
  const notes = await Notes.connect(TESTNET, buyer.signer);
  const deposit = toUnits(20);
  const had = await tokenBalance(TESTNET, usdc, buyer.address);
  expect(had).toBeGreaterThan(toUnits(25));
  const put = await notes.deposit(buyer.address, deposit);
  record("vault: a buyer deposits 20 USDC", put.txHash);
  const got = await notes.buy(buyer.address, { market: "BTC", up: true, leverage: 50_000_000n, capBps: 200, notional: toUnits(20), tenorSeconds: 3_600 });
  record("notes: the same buyer buys a 1-hour BTC note", got.txHash);
  const n = await notes.note(BigInt(got.result));
  const v = await notes.vault();
  expect(v.unearned).toBeGreaterThan(0n);
  const out = await notes.withdraw(buyer.address, BigInt(put.result));
  record("vault: and withdraws again: the premium isn't in the shares", out.txHash);
  const cost = had - (await tokenBalance(TESTNET, usdc, buyer.address));
  // other notes earn meanwhile; of this one a minute or two of the hour
  expect(cost).toBeGreaterThan((n.premium * 9n) / 10n);
  expect(cost).toBeLessThanOrEqual(n.premium + 100n);
});
