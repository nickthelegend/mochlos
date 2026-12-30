import { describe, expect, it } from "vitest";
import { Cheater, CHEATS, splitPrice, crash, reasonIn, roomLeft, TradeState, worthAt, type Tick, type TradePosition } from "../../src/index.js";

const U = 10_000_000n, D = 10n ** 14n;
/** A long of 100 USDC on SPY at 20 times, opened at $700 by the contract's arithmetic. */
const long: TradePosition = {
  id: 1n, owner: "G", ticker: "SPY", long: true, state: TradeState.Open, why: 0, leverage: 2000, put: 100n * U, stake: 99n * U, size: 2_000n * U,
  units: (2_000n * U * 10n ** 21n) / (700n * D), entry: 700n * D, limit: 0n, take: 0n, stop: 0n, max_win: 500n * U, tolerance_bps: 25, spread_bps: 0,
  asked: 0n, until: 0n, closing_bps: 0, close_since: 0n, exits_since: 0n, opened: 1_000n, exit: 0n, ended: 0n, paid: 0n, fees: U,
};
const tick = (price: bigint): Tick => ({ at: 1_100, reports: ["KRAKEN", "GATE", "RAYDIUM"].map((by) => ({ by, prices: { SPY: price }, sig: "" })) });
const failed = (error: object) => [{ event: { body: { v0: { topics: [{ symbol: "error" }, { error: { contract: 99 } }] } } } }, { event: { body: { v0: { topics: [{ symbol: "host_fn_failed" }, { error }], data: "void" } } } }];
const NAMES = { 4: "BadLeverage", 15: "NotFresh", 19: "NoPrice", 20: "NotReached" };

describe("what a refused attempt says", () => {
  it("is the contract's own error, never the attempt's", () => {
    expect(reasonIn(failed({ contract: 15 }), NAMES)).toEqual({ name: "NotFresh", code: 15, says: "That price is too old." });
    expect(reasonIn(failed({ contract: 20 }), NAMES)).toMatchObject({ name: "NotReached", code: 20 });
    // one this page has no words for still has its number
    expect(reasonIn(failed({ contract: 77 }), NAMES)).toEqual({ name: "error 77", code: 77, says: "The contract said no." });
  });
  it("is the host's when a signature stopped it before the contract could", () => {
    expect(reasonIn(failed({ auth: "invalid_action" }), NAMES)).toEqual({ name: "Auth, InvalidAction", says: "Only its owner can do that." });
    expect(reasonIn(failed({ crypto: "invalid_input" }), NAMES)).toEqual({ name: "Crypto, InvalidInput", says: "No reporter signed that." });
  });
  it("is nothing when testnet doesn't say", () => {
    expect(reasonIn(undefined, NAMES)).toBeUndefined();
    expect(reasonIn([], NAMES)).toBeUndefined();
  });
  it("is no refusal when the attempt itself broke", () => {
    for (const kind of ["storage", "budget"]) expect(() => reasonIn(failed({ [kind]: "exceeded_limit" }), NAMES)).toThrow("before the contract could judge it");
  });
  it("fits on a line", () => {
    for (const code of Object.keys(NAMES)) expect(reasonIn(failed({ contract: Number(code) }), NAMES)!.says.split(" ").length).toBeLessThanOrEqual(8);
    expect(new Set(CHEATS).size).toBe(7);
  });
});

describe("whom an attempt goes for", () => {
  it("only somebody who is well away from the line, so that it can't become a real liquidation", () => {
    expect(roomLeft(long, tick(700n * D))).toBeCloseTo(0.049, 3);
    // 4% down it isn't past its line yet, and nobody goes for it any more
    expect(roomLeft(long, tick(672n * D))).toBe(0);
    expect(worthAt(long, 672n * D, 1_160).past).toBe(false);
    // no price, no attempt
    expect(roomLeft(long, { at: 1_100, reports: tick(700n * D).reports.slice(0, 1) })).toBe(0);
  });
  it("claims a tenth of this tick, even when the entry differs", () => {
    expect(splitPrice(long, tick(720n * D))).toBe(72n * D);
    expect(() => splitPrice(long, { at: 1100, reports: [] })).toThrow("No signed prices");
  });
  it("the forged price would really end it, long or short, down to twice", () => {
    const low = (p: TradePosition): TradePosition => ({ ...p, leverage: 200, size: 200n * U, units: (200n * U * 10n ** 21n) / p.entry, stake: 100n * U, max_win: 100n * U });
    for (const p of [long, { ...long, long: false }, low(long), { ...low(long), long: false }]) expect(worthAt(p, crash(p), 1_100).past, `${p.long} ${p.leverage}`).toBe(true);
  });
});

describe("without prices", () => {
  it("says so, whether the server has none or doesn't answer, and claims no refusal", async () => {
    const make = (latest: () => Promise<Tick | undefined>) => new (Cheater as unknown as new (...a: unknown[]) => Cheater)({}, {}, { publicKey: () => "G" }, { latest, at: latest });
    for (const latest of [async () => undefined, async () => Promise.reject(new TypeError("Failed to fetch"))]) await expect(make(latest).attempt("old")).rejects.toThrow("No signed prices right now");
  });
});
