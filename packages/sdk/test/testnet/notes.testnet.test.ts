/**
 * Real Stellar testnet: quote a capped note from Reflector's own history,
 * buy a 10-minute XLM note, wait for expiry, settle from Reflector's recorded
 * price and check the payout and the vault's locked USDC.
 */
import { describe, expect, it } from "vitest";
import { Notes, payoutAt, realisedVol, Reflector, TESTNET, toUnits } from "../../src/index.js";
import { freshTrader, horizonTx, record, sleep } from "./helpers.js";

describe("capped notes on testnet", () => {
  it("prices from realised vol of the oracle's own history", async () => {
    const notes = await Notes.connect(TESTNET);
    const q = await notes.quote({ market: "XLM", up: true, leverage: 30_000_000n, capBps: 1000, notional: toUnits(10), tenorSeconds: 3600 });
    const hist = await (await Reflector.xlm(TESTNET)).history(20);
    const vol = realisedVol(hist) ?? 0;
    // same records, same formula (the contract may see one more record at a slot boundary)
    expect(Math.abs(q.realised_vol_bps / 10_000 - vol)).toBeLessThan(Math.max(0.15 * vol, 0.02));
    expect(q.vol_bps).toBeGreaterThanOrEqual(5000); // XLM floor 50%
    expect(q.max_payout).toBe(toUnits(3)); // 10 x 3 x 10%
    expect(q.premium).toBeLessThan(q.max_payout);
  });

  it("buys a 10-minute note, locks the max payout and settles from Reflector", { timeout: 1_800_000 }, async () => {
    const t = await freshTrader();
    const notes = await Notes.connect(TESTNET, t.signer);
    const v0 = await notes.vault();
    const terms = { market: "XLM" as const, up: true, leverage: 30_000_000n, capBps: 200, notional: toUnits(10), tenorSeconds: 600 };
    const bought = await notes.buy(t.address, terms);
    record("notes: buy a 10-minute XLM note, up to +2% at 3x", bought.txHash);
    expect((await horizonTx(bought.txHash)).successful).toBe(true);
    const id = BigInt(bought.result);
    const n = await notes.note(id);
    const v1 = await notes.vault();
    expect(v1.locked - v0.locked).toBe(n.max_payout);
    expect(n.max_payout).toBe(toUnits(0.6));

    // wait for the first Reflector slot at or after expiry
    const slot = ((Number(n.expiry) + 299) / 300 | 0) * 300;
    const xlm = await Reflector.xlm(TESTNET);
    for (;;) {
      const last = await xlm.last();
      if (last && Number(last.timestamp) >= slot) break;
      await sleep(20_000);
    }
    const settled = await notes.settle(id);
    record(`notes: settle note ${id} from Reflector`, settled.txHash);
    const after = await notes.note(id);
    expect(after.settled).toBe(true);
    expect(BigInt(settled.result)).toBe(payoutAt(n, after.settle_price));
    const recorded = await xlm.h.read<{ price: bigint } | undefined>("price", { asset: { tag: "Other", values: ["XLM"] }, timestamp: BigInt(slot) });
    if (recorded) expect(BigInt(recorded.price)).toBe(after.settle_price);
    const v2 = await notes.vault();
    expect(v1.locked - v2.locked).toBe(n.max_payout);
  });
});
