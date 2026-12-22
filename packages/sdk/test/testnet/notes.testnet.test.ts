/**
 * Real Stellar testnet: quote every market from Reflector's own history, buy
 * 10-minute notes on XLM, BTC and the euro, wait for expiry, settle them from
 * Reflector's recorded price and check the payouts and the vault's locked USDC.
 */
import { describe, expect, it } from "vitest";
import { ASSETS, Notes, payoutAt, realisedVol, Reflector, TESTNET, toUnits } from "../../src/index.js";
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

  it(`quotes every one of the ${ASSETS.length} live markets`, async () => {
    const notes = await Notes.connect(TESTNET);
    for (const a of ASSETS) {
      const q = await notes.quote({ market: a.id, up: true, leverage: 30_000_000n, capBps: 200, notional: toUnits(100), tenorSeconds: 86_400 });
      expect(q.max_payout, a.id).toBe(toUnits(6)); // 100 x 3 x 2%
      expect(q.premium > 0n && q.premium < q.max_payout, a.id).toBe(true);
    }
  });

  it("sells 10-minute notes on XLM, BTC and the euro, locks each payout and settles them from Reflector", { timeout: 1_800_000 }, async () => {
    const t = await freshTrader();
    const notes = await Notes.connect(TESTNET, t.signer);
    const ids: bigint[] = [];
    for (const [market, up] of [["XLM", true], ["BTC", false], ["EUR", true]] as const) {
      const v0 = await notes.vault();
      const buy = () => notes.buy(t.address, { market, up, leverage: 30_000_000n, capBps: 200, notional: toUnits(10), tenorSeconds: 600 });
      // Reflector publishes every five minutes; a buy that lands on that second is refused, and signing again is the answer
      const bought = await buy().catch((e: Error) => (/price moved/.test(e.message) ? buy() : Promise.reject(e)));
      record(`notes: buy a 10-minute ${market} note, ${up ? "up" : "down"} to 2% at 3x`, bought.txHash);
      expect((await horizonTx(bought.txHash)).successful).toBe(true);
      const id = BigInt(bought.result);
      expect((await notes.note(id)).max_payout).toBe(toUnits(0.6));
      expect((await notes.vault()).locked - v0.locked).toBe(toUnits(0.6));
      ids.push(id);
    }
    for (const id of ids) {
      const n = await notes.note(id);
      // wait for the first Reflector slot at or after expiry
      const slot = Math.ceil(Number(n.expiry) / 300) * 300;
      const feed = await Reflector.of(TESTNET, n.market);
      for (;;) {
        const last = await feed.last();
        if (last && Number(last.timestamp) >= slot) break;
        await sleep(20_000);
      }
      const v0 = await notes.vault();
      const settled = await notes.settle(id);
      record(`notes: settle ${n.market} note ${id} from Reflector`, settled.txHash);
      const after = await notes.note(id);
      expect(after.settled).toBe(true);
      expect(BigInt(settled.result)).toBe(payoutAt(n, after.settle_price));
      expect(v0.locked - (await notes.vault()).locked).toBe(n.max_payout);
    }
  });
});
