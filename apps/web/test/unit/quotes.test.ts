import { expect, it } from "vitest";
import type { Tick } from "@mochlos/sdk";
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
