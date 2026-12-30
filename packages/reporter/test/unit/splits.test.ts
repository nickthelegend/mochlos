import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { priceIn, tickFrom } from "@mochlos/sdk";
import { expect, it } from "vitest";
import { replaySplits } from "../../src/replay.js";
import { OPEN, SplitGuard } from "../../src/splits.js";
import { active, ONE, scaleOf, TICKERS, type Ask, type Scale, type Shown } from "../../src/sources.js";
import { makeTick, tickJson, tickMessage } from "../../src/ticks.js";
import deployment from "../../../../deployments/testnet.json" with { type: "json" };

const snapshot = JSON.parse(readFileSync(new URL("./fixtures/answers.json", import.meta.url), "utf8"));
const accounts = snapshot.answers["https://api.mainnet-beta.solana.com"].data.result.value;
const plain = { current: ONE, next: ONE, effective: 0 };
const split = { current: ONE, next: 10n * ONE, effective: 100 };
const read = (guard: SplitGuard, at: number, price: bigint, scale: Scale | null = plain, clock = at) => {
  const venues: Shown[] = [0, 1, 2].map(() => ({ at, prices: { TSLA: price * ONE, GLD: 200n * ONE }, left: {} }));
  venues[2].at = clock;
  venues[2].scales = { GLD: plain, ...(scale && { TSLA: scale }) };
  const meta = guard.apply(at, venues).TSLA;
  for (const s of venues) {
    expect(s.prices.GLD).toBe(200n * ONE);
    if (meta.pausedSince !== undefined) expect(s.prices.TSLA).toBeUndefined();
  }
  return { ...meta, price: venues[0].prices.TSLA };
};

it("pins all six opening counts to the recorded mints", () => {
  TICKERS.forEach((t, i) => {
    const mint = Buffer.from(accounts[2 * i + 1].data[0], "base64");
    expect(active(scaleOf(mint), snapshot.now)).toBe(OPEN[t]);
  });
});

it("uses the scheduled multiplier exactly at the boundary and compounds subsequent changes", () => {
  const g = new SplitGuard();
  expect(read(g, 90, 100n, split).factor).toBe(1);
  expect(read(g, 100, 10n, split).price).toBe(100n * ONE);
  const dividend = { current: 10n * ONE, next: 10n * ONE + ONE / 100n, effective: 110 };
  expect(read(g, 110, 10n, dividend)).toMatchObject({ factor: 10.01, price: 1001n * ONE / 10n, changes: [[100, 10], [110, 10.01]] });
});

it("holds a tenfold move while the count catches up", () => {
  const g = new SplitGuard();
  read(g, 10, 100n);
  for (let at = 20; at < 100; at += 10) expect(read(g, at, 10n).pausedSince).toBe(20);
  expect(read(g, 100, 10n, split).pausedSince).toBe(20);
  expect(read(g, 110, 10n, split).pausedSince).toBe(20);
  expect(read(g, 120, 10n, split).price).toBe(100n * ONE);
});

it("can release a deep crash with sustained raw-pool and book agreement", () => {
  const g = new SplitGuard();
  read(g, 10, 100n);
  for (let at = 20; at < 310; at += 10) expect(read(g, at, 56n).pausedSince).toBe(20);
  expect(read(g, 310, 56n).price).toBe(56n * ONE);
});

it("holds the old reference through a late book, a restart and an interrupted recovery", () => {
  const dir = mkdtempSync(join(tmpdir(), "mochlos-split-"));
  try {
    const file = join(dir, "state.json");
    const first = new SplitGuard(file);
    read(first, 90, 100n, split);
    expect(read(first, 100, 100n, split).pausedSince).toBe(100);
    const g = new SplitGuard(file);
    expect(read(g, 110, 10n, split).pausedSince).toBe(100);
    expect(read(g, 120, 100n, split).pausedSince).toBe(100);
    for (const at of [130, 130, 140]) expect(read(g, at, 10n, split).pausedSince).toBe(100);
    expect(read(g, 150, 10n, split).price).toBe(100n * ONE);
    expect(read(new SplitGuard(file), 160, 10n, split).factor).toBe(10);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

it("pauses near an announced change on missing data or a lagging Solana clock", () => {
  const g = new SplitGuard();
  read(g, 70, 100n, split);
  expect(read(g, 80, 100n, null).pausedSince).toBe(80);
  expect(read(g, 100, 10n, split, 99).pausedSince).toBe(80);
  expect(read(g, 110, 10n, null).pausedSince).toBe(80);
  for (const at of [120, 130]) expect(read(g, at, 10n, split).pausedSince).toBe(80);
  expect(read(g, 140, 10n, split).price).toBe(100n * ONE);
});

it("goes on for ten minutes when Solana is silent, but never with an expired count", () => {
  const g = new SplitGuard();
  read(g, 10, 100n);
  expect(read(g, 30, 99n, null).price).toBe(99n * ONE);
  expect(read(g, 610, 99n, null).price).toBe(99n * ONE);
  expect(read(g, 620, 99n, null).pausedSince).toBe(620);
});

it("a split during those ten minutes still pauses, because the price jumps", () => {
  const g = new SplitGuard();
  read(g, 10, 100n);
  expect(read(g, 300, 10n, null).pausedSince).toBe(300);
});

it("a Solana answer older than the last one is no answer, and no pause", () => {
  const g = new SplitGuard();
  read(g, 10, 100n, plain, 10);
  expect(read(g, 20, 101n, plain, 7).price).toBe(101n * ONE);
  expect(read(g, 30, 102n).price).toBe(102n * ONE);
});

it("one exchange alone that is far off pauses nobody: the other two decide", () => {
  const g = new SplitGuard();
  read(g, 10, 100n);
  for (const [i, wrong] of [150n, 40n].entries()) {
    const at = 20 + 10 * i, venues: Shown[] = [100n, 100n, wrong].map((p) => ({ at, prices: { TSLA: p * ONE }, left: {} }));
    venues[2].scales = { TSLA: plain };
    expect(g.apply(at, venues).TSLA.pausedSince).toBeUndefined();
    expect(venues.map((v) => v.prices.TSLA)).toEqual([100n * ONE, 100n * ONE, wrong * ONE]);
  }
});

it("a dividend doesn't hold the market when the price has moved in the meantime", () => {
  const g = new SplitGuard(), more = { current: ONE, next: ONE + (3n * ONE) / 1000n, effective: 100 };
  read(g, 90, 100n, more);
  const next = read(g, 5000, 104n, more); // the service was down over the change, and the stock rose 4%
  expect(next.pausedSince).toBeUndefined();
  expect(next.price).toBe((104n * ONE * 1003n) / 1000n);
});

it("allows exactly 20%, pauses a bigger crash and resumes on three agreeing observations", () => {
  const g = new SplitGuard();
  read(g, 10, 100n);
  expect(read(g, 20, 80n).price).toBe(80n * ONE);
  expect(read(g, 30, 60n).pausedSince).toBe(30);
  expect(read(g, 40, 59n).pausedSince).toBe(30);
  expect(read(g, 50, 61n).price).toBe(61n * ONE);
});

it("does not count the same Solana observation twice toward recovery", () => {
  const g = new SplitGuard();
  read(g, 10, 100n);
  read(g, 20, 79n);
  expect(read(g, 30, 79n, plain, 20).pausedSince).toBe(20);
  expect(read(g, 40, 79n).pausedSince).toBe(20);
  expect(read(g, 50, 79n).price).toBe(79n * ONE);
});

it("does not treat a stale pre-split exchange quote as a new one", () => {
  const g = new SplitGuard();
  read(g, 90, 100n, split);
  const venues: Shown[] = [99, 100, 100].map(at => ({ at, prices: { TSLA: 10n * ONE }, left: {} }));
  venues[2].scales = { TSLA: split };
  expect(g.apply(100, venues).TSLA.pausedSince).toBe(100);
  expect(venues.every(s => !s.prices.TSLA)).toBe(true);
});

it("removes a mismatched ticker before all three signatures and keeps the others usable", async () => {
  const keys = { KRAKEN: Keypair.random(), GATE: Keypair.random(), RAYDIUM: Keypair.random() };
  const g = new SplitGuard();
  const at = Math.floor(snapshot.now);
  const via: Ask = (async (url: string) => structuredClone(snapshot.answers[url])) as Ask;
  const { tick: before } = await makeTick(deployment.trade, keys, at, via, 500, g);
  expect(priceIn(before, "TSLA", 30)).toBeDefined();
  let follow = false, clock = at + 10;
  const changed: Ask = (async (url: string) => {
    const a = structuredClone(snapshot.answers[url]);
    if (follow && url.includes("kraken")) {
      const book = a.data.result.TSLAxUSD;
      for (const side of [book.a, book.b]) side[0] = (Number(side[0]) / 10).toFixed(6);
    }
    if (follow && url.includes("TSLAX_USDT")) {
      for (const side of [a.data.bids, a.data.asks]) side[0][0] = (Number(side[0][0]) / 10).toFixed(6);
    }
    if (url.includes("solana")) {
      const all = a.data.result.value;
      const time = Buffer.from(all[12].data[0], "base64");
      time.writeBigInt64LE(BigInt(clock), 32);
      all[12].data[0] = time.toString("base64");
      const mint = Buffer.from(all[9].data[0], "base64");
      let offset = 166;
      while (mint.readUInt16LE(offset) !== 25) offset += 4 + mint.readUInt16LE(offset + 2);
      mint.writeDoubleLE(10, offset + 52);
      all[9].data[0] = mint.toString("base64");
    }
    return a;
  }) as Ask;
  const { tick } = await makeTick(deployment.trade, keys, at + 10, changed, 500, g);
  expect(tickFrom(tickJson(tick)).shares?.TSLA.pausedSince).toBe(at + 10);
  for (const r of tick.reports) {
    expect(r.prices.TSLA).toBeUndefined();
    expect(r.prices.SPY).toBe(before.reports.find(x => x.by === r.by)!.prices.SPY);
    expect(keys[r.by as keyof typeof keys].verify(tickMessage(deployment.trade, tick.at, r.prices), Buffer.from(r.sig, "hex"))).toBe(true);
  }
  // Raydium's raw pool stays the same while the two per-share books divide by ten.
  follow = true;
  for (const seconds of [20, 30, 40]) {
    clock = at + seconds;
    const { tick: next } = await makeTick(deployment.trade, keys, at + seconds, changed, 500, g);
    if (seconds < 40) expect(priceIn(next, "TSLA", 30)).toBeUndefined();
    else {
      expect(next.shares?.TSLA.factor).toBe(10);
      for (const [i, r] of next.reports.entries()) {
        const delta = r.prices.TSLA - before.reports[i].prices.TSLA;
        expect(delta < 10n && delta > -20n).toBe(true);
      }
    }
  }
});

it("keeps 10× longs open across all three real splits and releases a real crash", () => {
  const rows = replaySplits();
  expect(rows.map(r => [r.before, r.after])).toEqual([["1208.88", "121.79"], ["891.29", "296.07"], ["499.23", "129.04"], ["418.32", "330.21"]]);
  for (const row of rows.slice(0, 3)) expect(row).toMatchObject({ guarded: "open", without: "liquidated", pauses: 0 });
  expect(rows[3]).toMatchObject({ guarded: "liquidated", pauses: 2, resumed: "2020-09-10" });
});
