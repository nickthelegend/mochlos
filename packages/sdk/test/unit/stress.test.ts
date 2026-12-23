/**
 * The slider's math has to be the contract's math. The fixtures are real
 * answers of the stress contract on testnet over a real Reflector tape
 * (captured 2026-12-21), so this runs offline and still checks against chain.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agrees, isShare, PAST_DAYS, pastTape, replay, sameReplay, STRESS_START, type PricePoint, type Replay, type StressSetup } from "../../src/index.js";

interface Fixture {
  fund: string;
  amp: number;
  setup: StressSetup;
  tape: PricePoint[];
  replay: Replay;
}
const fixtures = JSON.parse(readFileSync(new URL("./fixtures/testnet-replays.json", import.meta.url), "utf8"), (_k, v) =>
  typeof v === "string" && /^-?\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v,
) as Fixture[];
const xlm = fixtures[0];
const tape = (...prices: number[]): PricePoint[] => prices.map((p, i) => ({ price: BigInt(p) * 1_000_000n, timestamp: BigInt(1_800_000_000 + i * 900) }));

describe("stress replay", () => {
  for (const f of fixtures) {
    it(`${f.fund} at ${f.amp / 100}x equals the contract on all ${f.tape.length} points`, () => {
      const r = replay(f.setup, f.tape, f.amp);
      expect(r.fund).toEqual(f.replay.fund);
      expect(r.loan).toEqual(f.replay.loan);
      expect(sameReplay(r, f.replay)).toBe(true);
    });
  }
  it("sameReplay notices a single wrong unit", () => {
    const r = replay(xlm.setup, xlm.tape, 600);
    const off = { ...r, fund: r.fund.with(-1, r.fund.at(-1)! + 1n) };
    expect(sameReplay(r, off)).toBe(false);
  });
  it("agrees with a contract that starts one price later, and with nothing that differs by a unit", () => {
    const later = replay(xlm.setup, xlm.tape.slice(1), 600);
    expect(agrees(xlm.setup, xlm.tape, 600, later)).toBe(true);
    expect(agrees(xlm.setup, xlm.tape, 600, { ...later, fund: later.fund.with(-1, later.fund.at(-1)! + 1n) })).toBe(false);
    // a price missing in the middle is a different day, not a shorter one
    expect(agrees(xlm.setup, xlm.tape, 600, replay(xlm.setup, xlm.tape.toSpliced(40, 1), 600))).toBe(false);
  });
  it("kills the untouched 3x loan at the price where Blend would, and freezes it there", () => {
    const r = replay(xlm.setup, tape(100_000, 90_000, 83_400, 83_300, 100_000), 100);
    expect(r.loan_liquidated).toBe(3);
    expect(r.loan.at(-1)).toBe(r.loan[3]);
    expect(r.fund_liquidated).toBeUndefined();
    expect(r.fund.at(-1)!).toBeGreaterThan(r.loan.at(-1)!);
  });
  it("kills the fund too when one step jumps past the line", () => {
    const r = replay(xlm.setup, tape(100_000, 80_000, 100_000), 100);
    expect(r.fund_liquidated).toBe(1);
    expect(r.leverage.at(-1)).toBe(0n);
  });
  it("does nothing on a flat tape", () => {
    const r = replay(xlm.setup, tape(100_000, 100_000, 100_000), 2_000);
    expect(r.cranks).toEqual([]);
    expect(r.fund.at(-1)).toBe(STRESS_START);
    expect(r.loan.at(-1)).toBe(STRESS_START);
  });
  it("refuses settings the contract refuses", () => {
    expect(() => replay(xlm.setup, xlm.tape, 99)).toThrow();
    expect(() => replay(xlm.setup, xlm.tape, 5_001)).toThrow();
    expect(() => replay(xlm.setup, xlm.tape.slice(0, 1), 100)).toThrow();
  });
});

describe("the two old days of the slider", () => {
  const moves = (usd: number[]) => ({ end: usd.at(-1)! / usd[0] - 1, high: Math.max(...usd) / usd[0] - 1 });
  it.each(Object.entries(PAST_DAYS))("%s: a day that fell, and one that rose and came back", (what, { fell, spiked }) => {
    for (const d of [fell, spiked]) {
      expect(d.usd).toHaveLength(97);
      expect(d.usd.every((x) => x > 0)).toBe(true);
      expect(d.from % 900).toBe(0);
    }
    // an index falls 5% on a bad day, a coin 20%
    const [fall, rise] = isShare(what) ? [-0.045, 0.025] : [-0.15, 0.06];
    expect(moves(fell.usd).end).toBeLessThan(fall);
    expect(Math.abs(moves(spiked.usd).end)).toBeLessThanOrEqual(0.01);
    expect(moves(spiked.usd).high).toBeGreaterThan(rise);
  });
  it("breaks the loan first on Feb 5 2026, and the fund first on a wilder day that turned back", () => {
    const { fell, spiked } = PAST_DAYS.XLM;
    expect(new Date(fell.from * 1000).toISOString().slice(0, 10)).toBe("2026-02-05");
    const down = replay(xlm.setup, pastTape(fell), 100);
    expect([down.loan_liquidated !== undefined, down.fund_liquidated]).toEqual([true, undefined]);
    const back = replay(xlm.setup, pastTape(spiked), 300);
    expect([back.loan_liquidated, back.fund_liquidated !== undefined]).toEqual([undefined, true]);
    expect(replay(xlm.setup, pastTape(spiked), 100).fund.at(-1)!).toBeLessThan(replay(xlm.setup, pastTape(spiked), 100).loan.at(-1)!);
  });
});
