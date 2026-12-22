/**
 * A new visitor's walk when testnet storage costs much more than today. The fees are real: one wallet's walk on testnet,
 * recorded with the storage price of that moment (fixtures/visitor-walk.json). Rent is all but 0.02 XLM of them, so they
 * grow with the price. The rules applied to them are the ones the app uses: `networkCost`, `topUpsFor`, `FEE_LIMIT`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EACH, FEE_LIMIT, networkCost, topUpsFor } from "../../src/index.js";
import walk from "./fixtures/visitor-walk.json";

type Step = keyof typeof walk.steps;
const STEPS: Step[] = ["buy", "level", "note", "deposit", "second note", "withdraw", "redeem"];
const XLM = 10_000_000n;
/** Friendbot's 10,000, less the 300 swapped for USDC and the reserve of an account with one trustline. */
const START = 9_698n * XLM;

interface Row {
  step: Step;
  fee: bigint;
  bump: boolean;
  /** Top-ups before this step. Undefined: it can't be paid, so the app shows the past run. */
  topUps?: number;
}

/** What each step asks at `price`, when nobody used the app for `quiet` days before. */
function visit(price: number, quiet = 0): Row[] {
  let left = START;
  let used = 0;
  return STEPS.map((step) => {
    const idle = ((walk.quietKb as Partial<Record<Step, number>>)[step] ?? 0) * (quiet / 30) * price;
    const { fee, max } = networkCost(BigInt(Math.round((walk.steps[step].fee * price) / walk.price + idle * 1e7)));
    const topUps = topUpsFor(max - left, used);
    if (topUps !== undefined) {
      used += topUps;
      left += BigInt(topUps) * EACH - fee; // as if the network took all the simulation asked
    }
    return { step, fee, bump: max > BigInt(FEE_LIMIT), topUps };
  });
}
const sum = (rows: Row[]) => rows.reduce((a, r) => a + (r.topUps ?? 0), 0);
const blocked = (rows: Row[]) => rows.filter((r) => r.topUps === undefined).map((r) => r.step);

/** The rows of the table in TESTING.md. */
const whole = (stroops: bigint) => (stroops < XLM ? "under 1" : Math.round(Number(stroops) / 1e7).toLocaleString("en-US"));
function line(price: number, quiet: number) {
  const rows = visit(price, quiet);
  const cell = (s: Step) => {
    const r = rows.find((x) => x.step === s)!;
    return `${whole(r.fee)}${r.bump ? " (bump)" : ""}${r.topUps ? ` +${r.topUps} top-up` : ""}${r.topUps === undefined ? " past run" : ""}`;
  };
  return `| ${price.toLocaleString("en-US")} | ${quiet ? `${quiet} days` : "none"} | ${STEPS.map(cell).join(" | ")} |`;
}

describe("a new visitor when storage is dear", () => {
  it("recorded fees are rent, so they follow the price", () => {
    // the same calls measured three hours earlier, at 54.78 XLM: 9.41, 50.91 and 9.41 XLM
    for (const [step, then] of [["buy", 9.41], ["note", 50.91], ["deposit", 9.41]] as const) expect((walk.steps[step].fee / 1e7) * (54.78 / walk.price)).toBeCloseTo(then, 1);
  });
  it.each([500, 1500, 4000])("at %i XLM per KB every step can be paid", (price) => {
    const rows = visit(price);
    expect(blocked(rows)).toEqual([]);
    expect(sum(rows)).toBe(0); // friendbot's first 10,000 is enough for the whole walk
    expect(rows.find((r) => r.step === "note")!.bump).toBe(true); // and an ordinary transaction is not
  });
  it.each([500, 1500, 4000])("at %i XLM per KB it still can after a week nobody used the app", (price) => {
    const rows = visit(price, 7);
    expect(blocked(rows)).toEqual([]);
    expect(sum(rows)).toBe(price === 4000 ? 1 : 0);
  });
  it("shows the past run only for what four top-ups can't pay", () => {
    expect(blocked(visit(20_000))).toEqual([]);
    expect(blocked(visit(60_000))).toEqual(["note", "second note"]);
  });
  it("is the table in TESTING.md", () => {
    const doc = readFileSync(new URL("../../../../TESTING.md", import.meta.url), "utf8");
    for (const price of [500, 1500, 4000]) for (const quiet of [0, 7]) expect(doc).toContain(line(price, quiet));
    expect(doc).toContain(line(60_000, 0));
  });
});
