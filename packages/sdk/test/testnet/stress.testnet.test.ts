/** The slider's math against the deployed stress contract, on Reflector's prices of this minute. Reads only. */
import { describe, expect, it } from "vitest";
import { agrees, funds, replay, sameReplay, StressLens, TESTNET } from "../../src/index.js";

describe("stress replay on testnet", () => {
  for (const info of funds(TESTNET))
    it(`${info.key}: the app's replay equals the contract's at 1x, 6x and 20x`, async () => {
      const lens = await StressLens.connect(TESTNET);
      const [setup, tape] = await Promise.all([lens.setup(info.id), lens.tape(info.id)]);
      expect(tape.length).toBeGreaterThan(80);
      const end = Number(tape.at(-1)!.timestamp);
      for (const amp of [100, 600, 2_000]) {
        const onChain = await lens.replay(info.id, amp, { end, step: 900, points: tape.length });
        expect(onChain.times.length).toBeGreaterThan(80);
        expect(agrees(setup, tape, amp, onChain)).toBe(true);
      }
    });
  it("still agrees when Reflector dropped its oldest price after the tape was read", async () => {
    const lens = await StressLens.connect(TESTNET);
    const { id } = funds(TESTNET)[0];
    const [setup, tape] = await Promise.all([lens.setup(id), lens.tape(id)]);
    // the contract is asked for one price less, which is what it sees after the next publication
    const onChain = await lens.replay(id, 600, { end: Number(tape.at(-1)!.timestamp), step: 900, points: tape.length - 1 });
    expect(sameReplay(replay(setup, tape, 600), onChain)).toBe(false);
    expect(agrees(setup, tape, 600, onChain)).toBe(true);
  });
});
