import { SorobanDataBuilder } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { TESTNET } from "../../src/index.js";
import { goodForNextNumbers, numberKey } from "../../src/next-numbers.js";

it.each(["Position", "Note"] as const)("a new one also names the numbers it gets when others are faster: %s", (what) => {
  const contract = TESTNET.d.notes, key = (id: bigint) => numberKey(contract, what, id), at = (id: bigint) => key(id).toXdr("base64");
  const sim = { transactionData: new SorobanDataBuilder().setFootprint([key(1n)], [key(7n)]).setResources(2_000_000, 1_000, 2_000), minResourceFee: "100000" };
  goodForNextNumbers(contract, what, 7n, sim);
  const d = sim.transactionData, r = d.build().resources;
  expect(d.getReadOnly().map((k) => k.toXdr("base64"))).toEqual([at(1n)]);
  // its own first, then the next fifteen
  expect(d.getReadWrite().map((k) => k.toXdr("base64"))).toEqual(Array.from({ length: 16 }, (_, i) => at(7n + BigInt(i))));
  expect([r.instructions, r.diskReadBytes, r.writeBytes, sim.minResourceFee]).toEqual([4_450_000, 1_000, 18_500, "167500"]);
});
