/** What the keeper does about a note, by its end, its feed's newest price and the contract it is in. */
import { describe, expect, it } from "vitest";
import { noteDue } from "../../src/index.js";

const END = 1_800_000_100;
const SLOT = 1_800_000_300;
const WEEK = 7 * 86_400;

describe("a note", () => {
  it("is left alone until it ends, and until its price is there", () => {
    expect(noteDue(END, SLOT, END - 1, false).action).toBe("none");
    for (const last of [undefined, SLOT - 300]) expect(noteDue(END, last, END + 900, false).action).toBe("none");
  });
  it("is settled as soon as there is a price, however late", () => {
    for (const now of [END + 300, END + 2 * WEEK]) for (const old of [false, true]) expect(noteDue(END, SLOT, now, old).action).toBe("settle");
  });
  it("is refunded after 7 days without a price, not sooner", () => {
    for (const last of [undefined, SLOT - 300]) {
      expect(noteDue(END, last, END + WEEK, false).action).toBe("none");
      expect(noteDue(END, last, END + WEEK + 60, false).action).toBe("refund");
    }
  });
  it("waits on in the first contract, which knows no refund", () => {
    expect(noteDue(END, undefined, END + 2 * WEEK, true).action).toBe("none");
  });
});
