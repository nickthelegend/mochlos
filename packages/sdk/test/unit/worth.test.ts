/** When a keeper that minds its money sends a turn, and what a fund has to hold for the pay to cover the fee. */
import { describe, expect, it } from "vitest";
import { funds, networkCost, TESTNET, toUnits, worth, type FundSnapshot, type Job } from "../../src/index.js";

const XLM3L = funds(TESTNET)[0];
const cost = (xlm: number) => ({ ...networkCost(BigInt(Math.round(xlm * 1e7))), topUps: 0 });
const turn = (leverage: number, bounty: number, action: Job["action"] = "rebalance", nav = 200): Job => ({
  id: XLM3L.id,
  target: XLM3L.key,
  label: XLM3L.name,
  why: "",
  action,
  bounty,
  fund: XLM3L,
  snap: { nav: toUnits(nav), leverage: toUnits(leverage), debt: 1n } as FundSnapshot,
});

describe("is a turn worth its fee", () => {
  it("goes when the pay covers the fee and waits when it does not", () => {
    // 200 dollars at 3.02x pays 0.0093; an XLM is 12 cents
    expect(worth(turn(3.02, 0.0093), cost(0.03), 0.12, 1).go).toBe(true);
    const w = worth(turn(3.02, 0.0093), cost(10), 0.12, 1);
    expect(w).toMatchObject({ go: false, needed: false });
    expect(w.fee).toBeCloseTo(1.2, 3);
  });
  it("names the size at which pay and fee meet, and the pay grows with the fund", () => {
    const w = worth(turn(3.02, 0.0093), cost(10), 0.12, 1);
    expect(w.breakEven!).toBeCloseTo((200 * 1.2) / 0.0093, -1);
    const grown = turn(3.02, (0.0093 * w.breakEven! * 1.001) / 200, "rebalance", w.breakEven! * 1.001);
    expect(worth(grown, cost(10), 0.12, 1).go).toBe(true);
  });
  it("saves a fund over its band and pulls the ripcord whatever it costs", () => {
    expect(worth(turn(3.2, 0.02), cost(500), 0.12, 1)).toMatchObject({ needed: true, go: true });
    expect(worth(turn(3.7, 0.2, "ripcord"), cost(500), 0.12, 1)).toMatchObject({ needed: true, go: true });
    // under the band nothing is at risk, so it can wait
    expect(worth(turn(2.8, 0.02), cost(500), 0.12, 1)).toMatchObject({ needed: false, go: false });
    const short = { ...turn(-2.15, 0.01), fund: funds(TESTNET).find((f) => f.key === "XLM2S")! };
    expect(worth(short, cost(500), 0.12, 1).go).toBe(true);
  });
  it("always settles a note: the pay is zero, but somebody is owed", () => {
    const note: Job = { id: "note-1", target: "note 1", label: "Note #1", why: "", action: "settle", bounty: 0 };
    const w = worth(note, cost(5), 0.12, 1);
    expect(w).toMatchObject({ needed: true, go: true, pay: 0 });
    expect(w.breakEven).toBeUndefined();
  });
});
