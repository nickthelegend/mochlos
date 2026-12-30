import { expect, it } from "vitest";
import type { Tick } from "@mochlos/sdk";
import { tickCandles } from "../../src/lib/candles";
import { currentTick, dayBase } from "../../src/lib/ticks";

it("expires an idle stream at 30 seconds and rejects old first messages", () => {
  const t = { at: 100 } as Tick;
  expect(currentTick(undefined, 104, 100)).toBeUndefined();
  expect(currentTick(undefined, 105, 100)).toBeNull();
  expect(currentTick(t, 129, 100)).toBe(t);
  expect(currentTick(t, 130, 100)).toBeNull();
  expect(currentTick(t, 160, 160)).toBeNull();
  expect(currentTick({ ...t, at: 160 }, 161, 100)?.at).toBe(160);
});

it("derives yesterday from the last trade regardless of a changing book", () => {
  for (const mid of [728, 730, 732]) expect(dayBase({ mid, last: 735, change: 0.05 })).toBeCloseTo(700);
  expect(dayBase({ mid: 730, last: 735, change: -1 })).toBeUndefined();
});

it("buckets actual observations in time order without filling holes or carrying a prior close", () => {
  const points: [number, number][] = [[90, 732], [60, 731], [80, 733], [70, 730], [190, 734], [190, 735], [310, 736]];
  expect(tickCandles(points, 60, 310)).toEqual([
    { time: 60, open: 731, high: 733, low: 730, close: 732 },
    { time: 180, open: 735, high: 735, low: 735, close: 735 },
    { time: 300, open: 736, high: 736, low: 736, close: 736 },
  ]);
  expect(tickCandles(points, 300, 310)[0]).toEqual({ time: 0, open: 731, high: 735, low: 730, close: 735 });
});

it("draws a single live tick after a restart or missing history and ignores expired and future points", () => {
  expect(tickCandles([], 60, 22000)).toEqual([]);
  expect(tickCandles([[400, 730], [22000, 732], [22010, 733]], 60, 22000)).toEqual([
    { time: 21960, open: 732, high: 732, low: 732, close: 732 },
  ]);
});
