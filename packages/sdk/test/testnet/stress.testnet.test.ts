/** The slider's math against the deployed stress contract, on Reflector's prices of this minute. Reads only. */
import { describe, expect, it } from "vitest";
import { funds, replay, sameReplay, StressLens, TESTNET } from "../../src/index.js";

describe("stress replay on testnet", () => {
  for (const info of funds(TESTNET))
    it(`${info.key}: the app's replay equals the contract's at 1x, 6x and 20x`, async () => {
      const lens = await StressLens.connect(TESTNET);
      const [setup, tape] = await Promise.all([lens.setup(info.id), lens.tape(info.id)]);
      expect(tape.length).toBeGreaterThan(80);
      const end = Number(tape.at(-1)!.timestamp);
      for (const amp of [100, 600, 2_000]) {
        const onChain = await lens.replay(info.id, amp, { end, step: 900, points: tape.length });
        expect(sameReplay(replay(setup, tape, amp), onChain)).toBe(true);
      }
    });
});
