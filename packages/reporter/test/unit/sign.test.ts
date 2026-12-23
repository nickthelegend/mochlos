import { readFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { message, sign } from "../../src/feed.js";

const FEED = "CCK4ZISNVQWY66RZDG7PBHBWIHHNXGV7O4JGFLPK4AOVNL2PNJRHSRH7";
const PRICES = { SPY: 73_200_000_000_000_000n, QQQ: 67_429_000_000_000_000n };

it("signs the very bytes the contract checks", () => {
  // contracts/stock-feed/src/test.rs compares the contract's own message() with the same file
  const want = readFileSync(new URL("../../../../contracts/stock-feed/src/message.hex", import.meta.url), "utf8").trim();
  expect(message(FEED, 1_798_050_303, PRICES).toString("hex")).toBe(want);
  // the order in which prices were found doesn't matter
  expect(message(FEED, 1_798_050_303, { QQQ: PRICES.QQQ, SPY: PRICES.SPY }).toString("hex")).toBe(want);
});

it("makes a signature that only fits this time and these prices", () => {
  const key = Keypair.random();
  const r = sign(FEED, key, "GATE", 1_798_050_303, PRICES);
  expect(key.verify(message(FEED, r.at, r.prices), r.sig)).toBe(true);
  expect(key.verify(message(FEED, r.at + 1, r.prices), r.sig)).toBe(false);
  expect(key.verify(message(FEED, r.at, { ...PRICES, SPY: PRICES.SPY + 1n }), r.sig)).toBe(false);
});
