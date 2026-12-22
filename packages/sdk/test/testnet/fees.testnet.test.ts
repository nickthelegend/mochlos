/**
 * Network fees on testnet. The first test buys a fund and checks what the network took against what we showed.
 * The second signs its first try too low on purpose, so testnet itself refuses it with
 * INSUFFICIENT_REFUNDABLE_FEE, and checks that one retry lands.
 * The last two offer far more than the call costs, so the code for dear storage runs today: a fee bump, a top-up, and
 * a throwaway that pays for a wallet. The network gives back what it did not use. Nothing is mocked.
 */
import { describe, expect, it } from "vitest";
import { FEE_LIMIT, Fund, funds, rpcServer, spendable, TESTNET, topUpsUsed, toUnits, xlm, type Offer, type Priced, type Signer } from "../../src/index.js";
import { freshTrader, record } from "./helpers.js";

/** The exact fee, for the transactions table: 0.0049. */
const exact = (stroops: string) => (Number(stroops) / 1e7).toFixed(4);

// these buys are not sold again, and the swap desk has far more BTC to give than XLM
const info = funds(TESTNET).find((f) => f.key === "BTC3L")!;
interface Row {
  hash: string;
  successful: boolean;
  fee_account: string;
  source_account: string;
  fee_charged: string;
  max_fee: string;
}
async function sent(account: string): Promise<Row[]> {
  const r = await fetch(`${TESTNET.horizonUrl}/accounts/${account}/transactions?include_failed=true&order=desc&limit=5`);
  return ((await r.json()) as { _embedded: { records: Row[] } })._embedded.records;
}

describe("network fees on testnet", () => {
  it("a first buy costs what the simulation said, inside what was signed", async () => {
    const t = await freshTrader();
    const f = await Fund.connect(TESTNET, info, t.signer);
    const shown = await f.h.cost("mint", { to: t.address, usdc_in: toUnits(25), min_shares: 0n });
    const { txHash } = await f.mint(t.address, toUnits(25));
    const row = (await sent(t.address)).find((x) => x.hash === txHash)!;
    record(`${info.key}: a first-time buyer pays ${exact(row.fee_charged)} XLM in network fees (shown ${xlm(shown.fee)})`, txHash);
    expect(row.successful).toBe(true);
    expect(BigInt(row.fee_charged)).toBeLessThanOrEqual(BigInt(row.max_fee));
    // rent moves between ledgers, so allow a tenth
    expect(Number(row.fee_charged)).toBeLessThan(Number(shown.fee) * 1.1);
  });

  it("retries once when the network says the refundable fee was too low", async () => {
    const t = await freshTrader();
    const f = await Fund.connect(TESTNET, info, t.signer);
    const h = f.h as unknown as { attempt: (name: string, args: object, price: (now: Priced) => Offer) => Promise<unknown> };
    const real = h.attempt.bind(f.h);
    let tries = 0;
    // the first try signs for 60% of what the simulation asks
    h.attempt = (name, args, price) => real(name, args, ++tries === 1 ? ({ fee }) => ({ fee, max: (fee * 6n) / 10n }) : price);
    const { txHash } = await f.mint(t.address, toUnits(25));
    const [second, first] = await sent(t.address);
    expect(tries).toBe(2);
    expect(first.successful).toBe(false);
    expect(second).toMatchObject({ hash: txHash, successful: true });
    record(`${info.key}: signed too low on purpose, the network refuses it (${exact(first.fee_charged)} XLM)`, first.hash);
    record(`${info.key}: the one retry lands`, second.hash);
  });

  type Sending = { attempt: (name: string, args: object, price: (now: Priced) => Offer) => Promise<{ txHash: string }> };
  /** The same buy, offering `stroops` instead of what the simulation asks. */
  const offering = async (signer: Signer, stroops: bigint) => {
    const f = await Fund.connect(TESTNET, info, signer);
    return (f.h as unknown as Sending).attempt("mint", { to: signer.publicKey, usdc_in: toUnits(25), min_shares: 0n }, ({ fee }) => ({ fee, max: stroops }));
  };
  const XLM = 10_000_000n;

  it("offers more than 429 XLM in a fee bump, and gets a top-up when the wallet holds less than the offer", async () => {
    const t = await freshTrader();
    const said: boolean[] = [];
    const signer: Signer = { ...t.signer, onTopUp: (busy) => said.push(busy) };
    const bump = await offering(signer, 500n * XLM);
    let [row] = await sent(t.address);
    expect(row).toMatchObject({ successful: true, fee_account: t.address, source_account: t.address });
    expect(BigInt(row.max_fee)).toBeGreaterThan(BigInt(FEE_LIMIT));
    expect(said).toEqual([]);
    record(`${info.key}: a fee bump offers ${xlm(BigInt(row.max_fee))} XLM and pays ${exact(row.fee_charged)}`, bump.txHash);

    // 12,000 XLM is what a first note would offer at about 10,000 XLM per KB; the wallet holds under 9,700
    const rich = await offering(signer, 12_000n * XLM);
    [row] = await sent(t.address);
    expect(row).toMatchObject({ successful: true, fee_account: t.address });
    expect(BigInt(row.max_fee)).toBeGreaterThan(11_999n * XLM);
    expect(said).toEqual([true, false]);
    expect(await topUpsUsed(t.address)).toBe(1);
    const payments = (await (await fetch(`${TESTNET.horizonUrl}/accounts/${t.address}/payments?order=desc&limit=5`)).json()) as { _embedded: { records: { type: string; transaction_hash: string }[] } };
    record("a top-up: a throwaway friendbot account merges into the wallet", payments._embedded.records.find((x) => x.type === "account_merge")!.transaction_hash);
    record(`${info.key}: bought after the top-up, offering ${xlm(BigInt(row.max_fee))} XLM and paying ${exact(row.fee_charged)}`, rich.txHash);
  });

  it("pays for a wallet that only signs: one ordinary signature, a throwaway pays the fee bump", async () => {
    const t = await freshTrader();
    const asked: string[] = [];
    // what an extension gives a page: an address and a signature, never the key
    const wallet: Signer = { publicKey: t.address, signTransaction: (tx, o) => (asked.push(tx), t.signer.signTransaction(tx, o)) };
    const before = await spendable(rpcServer(TESTNET), t.address);
    const { txHash } = await offering(wallet, 500n * XLM);
    const [row] = await sent(t.address);
    expect(asked.length).toBe(1);
    expect(row).toMatchObject({ successful: true, source_account: t.address });
    expect(row.fee_account).not.toBe(t.address);
    // the wallet paid no fee; a new trustline or share does not touch its XLM either
    expect(await spendable(rpcServer(TESTNET), t.address)).toBe(before);
    record(`${info.key}: a wallet signs once, a throwaway pays ${exact(row.fee_charged)} XLM in a fee bump`, txHash);
    // and the ordinary way still works for it while the fee fits
    const f = await Fund.connect(TESTNET, info, wallet);
    const cost = await f.h.cost("mint", { to: t.address, usdc_in: toUnits(25), min_shares: 0n });
    expect(cost.topUps).toBe(0);
    const plain = await f.mint(t.address, toUnits(25));
    const [own] = await sent(t.address);
    expect(own).toMatchObject({ hash: plain.txHash, successful: true, fee_account: t.address });
  });
});
