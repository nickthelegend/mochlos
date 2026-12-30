import { TradeState, type Median, type TradePosition } from "@mochlos/sdk";
import { expect, it } from "vitest";
import { chooseMarket, ETFS, resumePlay } from "../../src/lib/play";
import { toUsdc } from "../../src/lib/trade";

const moves = (n: number, end = 300): Median[] =>
  Array.from({ length: n + 1 }, (_, i) => [end - (n - i) * 10, 730 + i / 100]);

it("prefers SPY after four moves, then QQQ, then GLD", () => {
  const prices = { SPY: moves(4), QQQ: moves(5), GLD: moves(6) };
  expect(chooseMarket(prices, ETFS, 300)).toBe("SPY");
  expect(chooseMarket({ ...prices, SPY: moves(3) }, ETFS, 300)).toBe("QQQ");
  expect(chooseMarket(prices, ["GLD"], 300)).toBe("GLD");
  expect(chooseMarket({ ...prices, SPY: [], QQQ: moves(3) }, ETFS, 300)).toBe("GLD");
});

it("ignores stale moves, gaps and invisible differences, and handles cold starts", () => {
  const quiet: Median[] = [[200, 730], [210, 730.001], [230, 731], [260, 732], [300, 733]];
  expect(chooseMarket({ SPY: [...moves(8, 100), ...quiet], QQQ: moves(1) }, ETFS, 300)).toBe("QQQ");
  expect(chooseMarket({}, ETFS, 300)).toBe("SPY");
  expect(chooseMarket({}, ["QQQ", "GLD"], 300)).toBe("QQQ");
  expect(chooseMarket({}, [], 300)).toBeUndefined();
});

const pending = { ticker: "QQQ", leverage: 10, until: 75000 };
const order = { id: 3n, ticker: "QQQ", put: toUsdc(10), leverage: 1000, long: true, until: 0n, state: TradeState.Waiting } as TradePosition;

it("keeps checking after the empty ledger, then resumes the same waiting and filled long", () => {
  expect(resumePlay(undefined, pending).checking).toBe(true);
  expect(resumePlay([], pending, 3000).checking).toBe(true);
  expect(resumePlay([order], pending, 6000)).toEqual({ order, checking: false });
  const filled = { ...order, state: TradeState.Open };
  expect(resumePlay([filled], undefined).order).toBe(filled);
});

it("requires a successful empty read after expiry and ignores unrelated positions", () => {
  expect(resumePlay([], pending, 74999).checking).toBe(true);
  expect(resumePlay([], pending, 75001).checking).toBe(false);
  for (const change of [{ long: false }, { put: toUsdc(100) }, { ticker: "NVDA" }, { until: 10n }, { state: TradeState.Back }])
    expect(resumePlay([{ ...order, ...change }], pending, 3000).checking).toBe(true);
});

it("takes the newest eligible order even without browser storage", () => {
  expect(resumePlay([], undefined).order).toBeUndefined();
  expect(resumePlay([order, { ...order, id: 1n, ticker: "SPY" }], undefined).order).toBe(order);
});
