/**
 * What the stress slider adds to the contract's replay, interest and Blend's auction, checked against real loans on
 * testnet. Two throwaway accounts borrow from the funds' own Blend pool, right at Blend's limit: one holds XLM and owes
 * USDC, the other the reverse. Whichever way Reflector's next price goes, one of them can be liquidated. A third account
 * opens Blend's auction on it and buys it. Nothing is mocked, and nobody moves a price.
 */
import { describe, expect, it } from "vitest";
import {
  accrue, assetToken, auction, borrowApr, ContractHandle, friendbot, FULL_LOT, fromUnits, keypairSigner, largestPercent, Reflector, supplyApr, TESTNET, trustUsdc,
  type Reserve, type Signer,
} from "../../src/index.js";
import { Keypair } from "@stellar/stellar-sdk";
import { freshTrader, record, sleep } from "./helpers.js";

const S7 = 10_000_000n;
const S12 = 1_000_000_000_000n;
const S14 = 100_000_000_000_000n;
const pool = (signer?: Signer) => ContractHandle.connect(TESTNET, TESTNET.d.v2_pool, {}, signer);
const token = (symbol: string) => assetToken(TESTNET, symbol)!;
type Coin = "XLM" | "USDC";
const reserve = async (symbol: Coin) => (await pool()).read<Reserve & { data: { last_time: bigint } }>("get_reserve", { asset: token(symbol) });
const price = async (symbol: Coin) => (await (await Reflector.connect(TESTNET, "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63", symbol)).last())!.price;
/** The one amount in a Blend position map. */
const only = (m: unknown) => {
  const all = m instanceof Map ? [...m.values()] : Array.isArray(m) ? m.map((x) => x[1]) : Object.values(m as object);
  return BigInt((all[0] as bigint | undefined) ?? 0n);
};

interface Loan {
  name: string;
  signer: Signer;
  coll: Coin;
  debt: Coin;
}
/** The loan as Blend holds it: tokens of the pool, today's rates, and what both legs are worth at `at`. */
async function look(l: Loan, at?: { coll: bigint; debt: bigint }) {
  const [p, c, d, pc, pd] = await Promise.all([(await pool()).read<{ collateral: unknown; liabilities: unknown }>("get_positions", { address: l.signer.publicKey }), reserve(l.coll), reserve(l.debt), at?.coll ?? price(l.coll), at?.debt ?? price(l.debt)]);
  const coll = (only(p.collateral) * c.data.b_rate) / S12;
  const debt = (only(p.liabilities) * d.data.d_rate) / S12;
  return { coll, debt, c, d, at: { coll: pc, debt: pd }, collValue: (coll * pc) / S14, debtValue: (debt * pd) / S14, factor: (BigInt(c.config.c_factor) * BigInt(d.config.l_factor)) / S7 };
}

/** Posts `amount` of collateral and borrows as much as Blend allows: health 1.00001 is its floor. */
async function open(l: Loan, amount: bigint) {
  const [c, d] = await Promise.all([reserve(l.coll), reserve(l.debt)]);
  const factor = (BigInt(c.config.c_factor) * BigInt(d.config.l_factor)) / S7;
  const h = await pool(l.signer);
  for (let slack = 20n; ; slack += 100n) {
    const [pc, pd] = await Promise.all([price(l.coll), price(l.debt)]);
    const debt = (((amount * factor) / S7) * pc * 1_000_000n) / pd / (1_000_000n + slack);
    const requests = [
      { request_type: 2, address: token(l.coll), amount },
      { request_type: 4, address: token(l.debt), amount: debt },
    ];
    try {
      const { txHash } = await h.write("submit", { from: l.signer.publicKey, spender: l.signer.publicKey, to: l.signer.publicKey, requests });
      record(`Blend: ${l.name}, borrowed up to the limit`, txHash);
      return;
    } catch (e) {
      if (slack > 500n) throw e; // the price moved between the quote and the ledger: ask for a hair less
    }
  }
}

describe("interest and Blend's auction, against real loans", () => {
  it("the model's penalty and interest are what a liquidated loan really paid", { timeout: 4_500_000 }, async () => {
    const [a, b, liquidator] = await Promise.all([freshTrader("300"), freshTrader("2500"), (async () => {
      const kp = Keypair.random();
      await friendbot(TESTNET, kp.publicKey());
      return keypairSigner(kp, TESTNET.passphrase);
    })()]);
    await trustUsdc(TESTNET, liquidator);
    const loans: Loan[] = [
      { name: "a loan that holds XLM and owes USDC", signer: a.signer, coll: "XLM", debt: "USDC" },
      { name: "a loan that holds USDC and owes XLM", signer: b.signer, coll: "USDC", debt: "XLM" },
    ];
    await open(loans[0], 2_000n * S7);
    await open(loans[1], 100n * S7);
    const start = await Promise.all(loans.map((l) => look(l)));

    // ---- wait for Reflector to move, then open the auction for the largest share the model says Blend accepts
    const h = await pool(liquidator);
    let hit: { i: number; before: Awaited<ReturnType<typeof look>>; percent: number; block: bigint } | undefined;
    for (let t = 0; !hit && t < 180; t++) {
      for (let i = 0; i < 2 && !hit; i++) {
        const l = loans[i];
        const before = await look(l);
        if (before.debtValue * S7 <= before.collValue * before.factor) continue;
        const percent = largestPercent(before.collValue, before.debtValue, before.factor);
        const args = (p: number) => ({ auction_type: 0, user: l.signer.publicKey, bid: [token(l.debt)], lot: [token(l.coll)], percent: p });
        // Blend refuses anything larger, and says so
        await expect(h.cost("new_auction", args(percent + 2)), `${percent + 2}% is too large`).rejects.toThrow();
        const { result, txHash } = await h.write<{ block: number }>("new_auction", args(percent));
        record(`Blend: opens a liquidation auction for ${percent}% of ${l.name}`, txHash);
        hit = { i, before, percent, block: BigInt(result.block) };
      }
      if (!hit) await sleep(20_000);
    }
    expect(hit, "Reflector's price moved within the hour").toBeDefined();
    const { i, before, percent, block } = hit!;
    const l = loans[i];

    // ---- buy it when most of the lot is on offer
    const seq = async () => BigInt((await (await fetch(TESTNET.horizonUrl)).json() as { history_latest_ledger: number }).history_latest_ledger);
    while ((await seq()) < block + 185n) await sleep(5_000);
    const last = await look(l, before.at);
    const requests = [
      { request_type: 2, address: token("XLM"), amount: 4_000n * S7 },
      { request_type: 6, address: l.signer.publicKey, amount: 100n },
    ];
    const { txHash } = await h.write("submit", { from: liquidator.publicKey, spender: liquidator.publicKey, to: liquidator.publicKey, requests });
    const { ledger } = (await (await fetch(`${TESTNET.horizonUrl}/transactions/${txHash}`)).json()) as { ledger: number };
    const ledgers = BigInt(ledger) - block;
    record(`Blend: buys that auction ${ledgers} ledgers in`, txHash);
    const after = await look(l, before.at);

    // ---- the auction: same collateral gone, same debt gone, same penalty, at the price that opened it
    const model = auction(before.collValue, before.debtValue, before.factor, percent, ledgers);
    const real = { coll: last.collValue - after.collValue, debt: last.debtValue - after.debtValue };
    const near = (x: bigint, y: bigint, within: number) => expect(Math.abs(Number(x - y)) / Number(y), `${x} against ${y}`).toBeLessThan(within);
    near(real.coll, before.collValue - model.collateral, 0.0005);
    near(real.debt, before.debtValue - model.debt, 0.0005);
    near(real.coll - real.debt, model.penalty, 0.01);
    const full = auction(before.collValue, before.debtValue, before.factor, percent, FULL_LOT);
    console.log(`  ${percent}% sold ${ledgers} ledgers in: the loan paid ${fromUnits(real.coll - real.debt).toFixed(4)} dollars, the model says ${fromUnits(model.penalty).toFixed(4)}; the full lot would take ${fromUnits(full.penalty).toFixed(4)}`);

    // ---- interest: what both legs grew by while we waited, against the rates read when the loan was opened
    const s = start[i];
    const secs = (x: typeof s.c, y: typeof s.c) => BigInt(y.data.last_time) - BigInt(x.data.last_time);
    const bstop = (await (await pool()).read<{ bstop_rate: number }>("get_config")).bstop_rate;
    const owed = (last.debt - s.debt) as bigint;
    const earned = (last.coll - s.coll) as bigint;
    const owedModel = accrue(s.debt, borrowApr(s.d), secs(s.d, last.d)) - s.debt;
    const earnedModel = accrue(s.coll, supplyApr(s.c, bstop), secs(s.c, last.c)) - s.coll;
    console.log(`  ${secs(s.d, last.d)} s of interest: owed ${owed} (model ${owedModel}), earned ${earned} (model ${earnedModel}) stroops`);
    near(owed, owedModel, 0.05);
    expect(Number(earned - earnedModel)).toBeLessThanOrEqual(Math.max(3, Number(earnedModel) * 0.1));
  });
});
