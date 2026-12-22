/**
 * Network fees on testnet. The first test buys a fund and checks what the network took against what we showed.
 * The second signs its first try too low on purpose, so testnet itself refuses it with
 * INSUFFICIENT_REFUNDABLE_FEE, and checks that one retry lands. Nothing is mocked: both tries are real transactions.
 */
import { describe, expect, it } from "vitest";
import { Fund, funds, TESTNET, toUnits, xlm, type NetworkCost } from "../../src/index.js";
import { freshTrader, record } from "./helpers.js";

const info = funds(TESTNET)[0];
interface Row {
  hash: string;
  successful: boolean;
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
    record(`${info.key}: a first-time buyer pays ${xlm(BigInt(row.fee_charged))} XLM in network fees (shown ${xlm(shown.fee)})`, txHash);
    expect(row.successful).toBe(true);
    expect(BigInt(row.fee_charged)).toBeLessThanOrEqual(BigInt(row.max_fee));
    // rent moves between ledgers, so allow a tenth
    expect(Number(row.fee_charged)).toBeLessThan(Number(shown.fee) * 1.1);
  });

  it("retries once when the network says the refundable fee was too low", async () => {
    const t = await freshTrader();
    const f = await Fund.connect(TESTNET, info, t.signer);
    const h = f.h as unknown as { attempt: (name: string, args: object, price: (fee: bigint) => NetworkCost) => Promise<unknown> };
    const real = h.attempt.bind(f.h);
    let tries = 0;
    // the first try signs for 60% of what the simulation asks
    h.attempt = (name, args, price) => real(name, args, ++tries === 1 ? (fee) => ({ fee, max: (fee * 6n) / 10n, tooHigh: false }) : price);
    const { txHash } = await f.mint(t.address, toUnits(25));
    const [second, first] = await sent(t.address);
    expect(tries).toBe(2);
    expect(first.successful).toBe(false);
    expect(second).toMatchObject({ hash: txHash, successful: true });
    record(`${info.key}: signed too low on purpose, the network refuses it (${xlm(BigInt(first.fee_charged))} XLM)`, first.hash);
    record(`${info.key}: the one retry lands`, second.hash);
  });
});
