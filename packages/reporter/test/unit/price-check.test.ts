import { Keypair } from "@stellar/stellar-sdk";
import { comparePrices, exceedsLimit, TESTNET, tickSample, verifiedTick, type Tick } from "@mochlos/sdk";
import { expect, it } from "vitest";
import { EXCHANGES, ONE } from "../../src/sources.js";
import { signTick } from "../../src/ticks.js";

const at = Date.parse("2026-12-28T16:30:00Z") / 1000;
const signers = EXCHANGES.map(name => ({ name, kp: Keypair.random() }));
const keys = signers.map(({ name, kp }) => ({ name, key: kp.rawPublicKey() }));
function signed(): Tick {
  return { at, reports: signers.map(({ name, kp }) => signTick(TESTNET.d.trade, kp, name, at, { SPY: ONE * 700n, GLD: ONE * 320n })) };
}

it("checks all three signatures against their named keys and reads the signed price", () => {
  const tick = signed();
  tick.shares = { SPY: { factor: 10 } };
  expect(verifiedTick(tick, keys)).toBe(true);
  expect(tickSample(tick, "SPY", 25)).toEqual({ at, usd: 700 });
  expect(tickSample(tick, "QQQ", 25)).toBeUndefined();
});

it("rejects a changed price anywhere in a signed map, even one unit in the last report", () => {
  const tick = signed();
  tick.reports[2].prices.GLD++;
  expect(verifiedTick(tick, keys)).toBe(false);
});
it("rejects another timestamp, a repeated signer, an absent report or an invalid signature", () => {
  const tick = signed();
  expect(verifiedTick({ ...tick, at: at + 10 }, keys)).toBe(false);
  const [a, b, c] = tick.reports;
  for (const reports of [[a, b, b], [a, b], [a, b, { ...c, sig: c.sig + "00" }]])
    expect(verifiedTick({ at, reports }, keys)).toBe(false);
});

const outside = { usd: 100, at };
it("uses the outside price as denominator and alerts in either direction beyond the limit", () => {
  for (const usd of [98, 102]) {
    const gap = comparePrices({ at, usd }, outside, at);
    expect(gap).toBe(usd - 100);
    expect(exceedsLimit(gap)).toBe(true);
  }
  expect(exceedsLimit(0.4)).toBe(false);
  expect(comparePrices(outside, outside, at)).toBe(0);
});
it("gives no comparison when either side is missing, stale, invalid or in the future", () => {
  for (const p of [undefined, { at: at + 1, usd: 10 }, { at, usd: 0 }, { at, usd: NaN }]) {
    expect(comparePrices(p, outside, at)).toBeUndefined();
    expect(comparePrices(outside, p, at)).toBeUndefined();
  }
  expect(comparePrices({ ...outside, at: at - 31 }, outside, at)).toBeUndefined();
  expect(comparePrices(outside, { ...outside, at: at - 121 }, at)).toBeUndefined();
});
it("skips Christmas, early closes, after hours and pre-bell prices even at the bell", () => {
  for (const time of ["25T15:00", "24T18:00", "28T21:01", "27T15:30"]) {
    const at = Date.parse(`2026-12-${time}:00Z`) / 1000;
    const p = { at, usd: 100 };
    expect(comparePrices(p, p, at)).toBeUndefined();
  }
  const bell = Date.parse("2026-12-28T14:30:00Z") / 1000;
  expect(comparePrices({ at: bell, usd: 100 }, { at: bell - 1, usd: 100 }, bell)).toBeUndefined();
});
