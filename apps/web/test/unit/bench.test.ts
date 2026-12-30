import { describe, expect, it } from "vitest";
import type { FundView } from "../../src/lib/chain";
import { lastCrank, type LogRow } from "../../src/lib/events";
import { gold, spy } from "./readings";
import { isDue, onLever, reading, whenDue } from "../../src/lib/bench";

const NOW = Date.UTC(2026, 11, 23, 22, 57) / 1000;
/** A fund as the page reads it: only what the lever looks at. */
const fund = (name: string, target: number, leverage: number, crank: { due?: string; next?: number; bounty?: bigint }, version = 2) =>
  ({
    info: { name, version, target, long: target > 0 },
    snap: { leverage: BigInt(Math.round(leverage * 1e7)) },
    cfg: { min_drift_bps: 50 },
    crank: { due: "none", bounty: 0n, next: 0, ...crank, drift_bps: Math.round((Math.abs(leverage - target) / Math.abs(target)) * 1e4) },
  }) as unknown as FundView;

// what the page read on Dec 23 2026 at 22:57 UTC
const nvda = fund("3x NVDA", 3, 2.944, { next: Date.UTC(2026, 11, 24, 18, 59, 53) / 1000 });
const eth = fund("3x ETH", 3, 3.051, { due: "schedule", bounty: 216_000n });

describe("the lever", () => {
  it("shows the fund that is due, not one that drifted further and has to wait", () => {
    expect(onLever([nvda, eth])).toBe(eth);
    expect(onLever([eth, nvda])).toBe(eth);
  });

  it("shows the one further off when both are due, and one that pays before one that doesn't", () => {
    const btc = fund("3x BTC", 3, 3.017, { due: "schedule", bounty: 647_000n });
    const old = fund("3x XLM", 3, 3.3, { due: "band" }, 1);
    expect(onLever([btc, eth])).toBe(eth);
    expect(onLever([old, btc])).toBe(btc);
    expect(onLever([old, nvda])).toBe(old);
  });

  it("shows the one that drifted the most when nothing is due", () => {
    const calm = fund("3x BTC", 3, 3.001, {});
    expect(onLever([calm, nvda])).toBe(nvda);
    expect(onLever([])).toBeUndefined();
  });

  it("says when a drifted fund can be levelled", () => {
    expect(whenDue(nvda, NOW * 1000)).toBe("Resets in 20 h");
    expect(whenDue(nvda, (nvda.crank!.next as unknown as number) * 1000 - 61_000)).toBe("Resets in 2 min");
    expect(whenDue(eth, NOW * 1000)).toBeUndefined();
  });

  it("says that a small drift is left alone", () => {
    expect(whenDue(fund("3x BTC", 3, 3.012, {}), NOW * 1000)).toBe("Close enough to 3×");
    expect(whenDue(fund("-2x BTC", -2, -1.995, { next: NOW + 300 }), NOW * 1000)).toBe("Close enough to −2×");
  });
});

describe("a fund without a price", () => {
  it("shows no value and is not offered for levelling", () => {
    const v = reading(gold.info, gold.snap, gold.cfg, gold.crank);
    // the contract's own answer: a share worth less than nothing, and a crank it would refuse
    expect(gold.snap.nav_per_share).toBeLessThan(0n);
    expect(gold.crank.due).toBe("band");
    expect(v.snap).toBeUndefined();
    expect(v.unpriced).toBe(true);
    expect(v.state).toBe("stale");
    expect(v.error).toBe("The feed has no price for Gold right now. The fund waits for one.");
    expect(isDue(v)).toBe(false);
    expect(onLever([v])).toBeUndefined();
  });

  it("keeps the reading on an old price, and nothing is due there either", () => {
    const old = reading(spy.info, { ...spy.snap, fresh: false }, spy.cfg, { ...spy.crank, due: "band", bounty: 5n, fresh: false });
    expect(old.snap).toBeDefined();
    expect(old.unpriced).toBeUndefined();
    expect(old.state).toBe("stale");
    expect(isDue(old)).toBe(false);
  });

  it("changes nothing while the price is fresh", () => {
    const v = reading(spy.info, spy.snap, spy.cfg, spy.crank);
    expect(v).toEqual({ info: spy.info, snap: spy.snap, cfg: spy.cfg, crank: spy.crank, state: "in-band" });
  });
});

it("links the most recent levelling of the fund on the bench", () => {
  const a = { kind: "ROUTINE", target: "NVDA3L", levBefore: 2.944, levAfter: 3 } as LogRow;
  const b = { ...a, target: "ETH3L" };
  const rows: LogRow[] = [b, { ...a, kind: "UNWIND" }, a];
  expect(lastCrank(rows, "NVDA3L")).toBe(a);
  expect(lastCrank(rows, "ETH3L")).toBe(b);
  expect(lastCrank(rows, "SPY3L")).toBeUndefined();
});
