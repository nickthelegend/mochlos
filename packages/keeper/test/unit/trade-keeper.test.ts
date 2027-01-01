import { afterEach, expect, it, vi } from "vitest";
import { TradeState, TradeWhy, type Asker, type Tick, type TradeAsk, type TradePosition } from "@mochlos/sdk";
import { TradeKeeper, type Done } from "../../src/trade-keeper.js";

afterEach(() => void vi.useRealTimers());

/** A keeper whose contract only knows about keys. */
function keeper() {
  const at = { from: 0n, calls: 0, broken: false };
  const said: Done[] = [];
  const hand = {
    announce: async () => {
      at.calls++;
      if (at.broken) throw new Error("no network");
      return { txHash: "tx" };
    },
  };
  const k = Reflect.construct(TradeKeeper, [{ keys: async () => ({ now: [], next: [], from: at.from }) }, [hand], (d: Done) => said.push(d)]) as TradeKeeper;
  return { at, k, said };
}

it("compares the keys at the start and once an hour, and tells only what changed", async () => {
  const { at, k, said } = keeper();
  const hour = 3_600_000, t = 1_800_000_000_000;
  await k.announce(t);
  await k.announce(t + hour - 1);
  expect(at.calls).toBe(1);
  expect(said).toEqual([]);
  expect(k.newKeys).toBe(0);
  at.from = 1_800_090_000n;
  await k.announce(t + hour);
  expect(at.calls).toBe(2);
  expect(said.at(-1)).toMatchObject({ what: "announce", tx: "tx", outcome: expect.stringMatching(/^other keys, they can count from 2027/) });
  at.from = 0n;
  await k.announce(t + 2 * hour);
  expect(said.at(-1)!.outcome).toBe("dropped");
  expect(said).toHaveLength(2);
});

it("tries again five minutes after a failure", async () => {
  const { at, k, said } = keeper();
  const t = 1_800_000_000_000;
  at.broken = true;
  await k.announce(t);
  expect(said[0]!.error).toBe("no network");
  await k.announce(t + 299_999);
  expect(at.calls).toBe(1);
  at.broken = false;
  await k.announce(t + 300_000);
  await k.announce(t + 600_000);
  expect(at.calls).toBe(2);
});

// ---- who comes first. The accounts here take a ledger for everything; what they are told to do is written down.

const U = 10_000_000n, D = 10n ** 14n, T0 = 1_800_000_000;
const LEDGER = 5_500;

/** `pools`: a pool for each ticker, and nothing is open on NVDA. */
function crowd(accounts: number, pools = false) {
  vi.useFakeTimers({ now: (T0 + 100) * 1000 });
  const all: TradePosition[] = [], asks = new Map<string, TradeAsk>();
  const began: { what: string; id: string; at: number }[] = [], through = new Map<string, number>();
  const now = () => Date.now() / 1000 - T0;
  const does = (what: string, then: (id: bigint | string) => void) => async (id: bigint | string) => {
    began.push({ what, id: String(id), at: now() });
    await new Promise((r) => setTimeout(r, LEDGER));
    then(id);
    through.set(String(id), now());
    return { txHash: "tx", result: undefined };
  };
  const state = (s: TradeState) => (id: bigint | string) => void Object.assign(all.find((p) => p.id === id)!, { state: s });
  const key = (who: Asker) => (pools ? `${who.lp} ${who.ticker}` : who.lp);
  const hand = () => ({ h: { signerKey: "G" }, announce: does("announce", () => {}), fill: does("fill", state(TradeState.Open)), liquidate: does("liquidate", state(TradeState.Liquidated)), settleOf: (who: Asker) => does("settle", (id) => void asks.delete(id as string))(key(who)) });
  const side = (size: bigint) => ({ size, units: 0n, stake: 0n, max_win: 0n, size_time: 0n });
  const reader = {
    keys: async () => ({ now: [], next: [], from: 0n }),
    positionsAt: async (ids: bigint[]) => all.filter((p) => ids.includes(p.id)).map((p) => ({ ...p })),
    askedSince: async () => ({ who: [...asks.keys()].map((k) => ({ lp: k.split(" ")[0]!, ticker: k.split(" ")[1] })), cursor: "" }),
    askOf: async (who: Asker) => asks.get(key(who)),
    desk: async () => [U, 0n].map((open, i) => ({ market: { ticker: ["SPY", "NVDA"][i] }, book: { long: side(open), short: side(0n) }, pool: { usdc: 10_000n * U, shares: 10_000n * U } })),
  };
  const k = Reflect.construct(TradeKeeper, [reader, Array.from({ length: accounts }, hand), () => {}]) as TradeKeeper;
  const add = (more: Partial<TradePosition>) => {
    const size = more.size ?? 2n * U, entry = 700n * D;
    const p: TradePosition = {
      id: BigInt(all.length + 1), owner: "G", ticker: "SPY", long: true, state: TradeState.Waiting, why: TradeWhy.Running, leverage: 200, put: size / 20n, stake: size / 20n, size, units: (size * 10n ** 21n) / entry, entry,
      limit: 0n, take: 0n, stop: 0n, max_win: size / 4n, tolerance_bps: 30, spread_bps: 0, asked: BigInt(Math.floor(Date.now() / 1000)), until: 0n, closing_bps: 0, close_since: 0n, exits_since: 0n, opened: BigInt(T0), exit: 0n, ended: 0n, paid: 0n, fees: 0n, ...more,
    };
    all.push(p);
    return String(p.id);
  };
  /** The next tick comes out a second after its time and the keeper hears it; then the time runs on for this many seconds. */
  const tick = async (usd: number, secs: number) => {
    const at = (Math.floor(Date.now() / 10_000) + 1) * 10;
    await vi.advanceTimersByTimeAsync(at * 1000 + 1_000 - Date.now());
    const prices = { SPY: BigInt(Math.round(usd * 100)) * 10n ** 12n };
    void k.tick({ at, reports: ["KRAKEN", "GATE", "RAYDIUM"].map((by) => ({ by, prices, sig: "" })) } as Tick);
    await vi.advanceTimersByTimeAsync(secs * 1000);
    return at - T0;
  };
  return { k, add, asks, tick, began, through };
}

it("does a liquidation, a close, the pool and a large order before forty small orders", async () => {
  const c = crowd(8);
  await c.tick(660, 8); // the first of the two ticks past the line; the announcement at the start is through
  const asked = BigInt(T0 + 115); // all of it is due at the next tick
  const small = Array.from({ length: 40 }, () => c.add({ asked }));
  const gone = c.add({ state: TradeState.Open, size: 200n * U }), closing = c.add({ state: TradeState.Open, size: 100n * U, stake: 90n * U, closing_bps: 5_000, asked, close_since: asked });
  const large = c.add({ size: 2_000n * U, asked });
  c.asks.set("LP", { asked, usdc: 0n, shares: 100n * U, least: 1n });
  const at = await c.tick(660, 8);
  const first = c.began.filter((b) => b.what !== "announce").map((b) => b.id);
  expect(first.slice(0, 2)).toEqual([gone, closing]);
  // all four were sent as soon as the tick was there
  for (const id of [gone, closing, "LP", large]) expect(c.began.find((b) => b.id === id)!.at - at, id).toBeLessThan(1.5);
  for (const id of [gone, closing, "LP", large]) expect(c.through.get(id)! - at, id).toBeLessThan(7);
  // the small ones come one after the other, whenever an account is free, without waiting for the next tick
  await vi.advanceTimersByTimeAsync(20_000);
  const done = small.filter((id) => c.through.has(id)).length;
  expect(done).toBeGreaterThan(20);
});

it("keeps two accounts free for what is urgent while small orders keep the others busy", async () => {
  const c = crowd(8);
  await c.tick(700, 9);
  for (let i = 0; i < 40; i++) c.add({ asked: BigInt(T0 + 125) });
  const gone = c.add({ state: TradeState.Open, size: 200n * U });
  await c.tick(660, 9);
  expect(c.began.filter((b) => b.what === "fill").length).toBeGreaterThan(6);
  const at = await c.tick(660, 8);
  // the second tick past its line: the six others are still in the middle of small orders
  expect(c.began.find((b) => b.id === gone)!.at - at).toBeLessThan(1.5);
  expect(c.through.get(gone)! - at).toBeLessThan(7);
});

it("leaves a missed withdrawal to its owner and gives a missed deposit back", async () => {
  const c = crowd(8);
  c.asks.set("OUT", { asked: BigInt(T0 + 50), usdc: 0n, shares: 100n * U, least: 1n });
  c.asks.set("IN", { asked: BigInt(T0 + 50), usdc: 100n * U, shares: 0n, least: 1n });
  await c.tick(700, 9);
  expect(c.began.filter((b) => b.what === "settle").map((b) => b.id)).toEqual(["IN"]);
});

it("settles each pool by its own ticker, and two requests of one person in two pools at once", async () => {
  const c = crowd(8, true);
  await c.tick(700, 8); // so that the next one is the first after their requests
  const asked = BigInt(T0 + 115), out = { asked, usdc: 0n, shares: 100n * U, least: 1n };
  c.asks.set("ANN SPY", out);
  c.asks.set("ANN NVDA", out);
  // missed long ago: nothing is open on NVDA, so that one needs no price and no word of its owner. SPY's does
  c.asks.set("BEN SPY", { ...out, asked: BigInt(T0 + 50) });
  c.asks.set("BEN NVDA", { ...out, asked: BigInt(T0 + 50) });
  const at = await c.tick(700, 9);
  const settled = c.began.filter((b) => b.what === "settle");
  expect(settled.map((b) => b.id).sort()).toEqual(["ANN NVDA", "ANN SPY", "BEN NVDA"]);
  for (const b of settled) expect(b.at - at, b.id).toBeLessThan(1.5);
});
