import { Address, nativeToScVal, type SorobanDataBuilder, xdr } from "@stellar/stellar-sdk";

type Simulated = { transactionData: SorobanDataBuilder; minResourceFee: string };

/**
 * How many orders of others may get in before this one, between its simulation and its own ledger. A ledger takes 297,000 bytes of
 * writes and one of these orders asks for up to 20,000, so with more places fewer orders would fit into a ledger.
 */
export const OTHERS = 15;
/** Per place, in stroops: the entry and its bytes (about 3,700 on Dec 24 2026). What isn't used comes back. */
const EACH = 4_500n;
/** What the network computes for each place: 23,000 instructions for an empty one, more for one that somebody just filled. */
const LOOKS = 150_000;
/** What somebody else just wrote counts as written here too, although this order leaves it as it is: a position has 976 bytes, a note 648. */
const BYTES = 1_100;

export type Numbered = "Position" | "Note";
/** Where a contract keeps its position or note number `id`. */
export const numberKey = (contract: string, what: Numbered, id: bigint) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contract).toScAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(what), nativeToScVal(id, { type: "u64" })]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );

/**
 * Makes a simulated order, or the purchase of a note, good for the next numbers too.
 *
 * Positions and notes are numbered one after the other, and a transaction names everything it may write in advance. The simulation saw
 * number `id`. If somebody else's order gets into a ledger first, this one becomes `id + 1`, which it didn't name, and it would
 * fail. So of all the orders sent for the same ledger only one would get in, and with a small order in every ledger somebody
 * could keep everybody else out.
 */
export function goodForNextNumbers(contract: string, what: Numbered, id: bigint, sim: Simulated): void {
  const data = sim.transactionData;
  // at the end of the list: the simulation refers to archived entries by their place in it
  data.setFootprint(data.getReadOnly(), [...data.getReadWrite(), ...Array.from({ length: OTHERS }, (_, i) => numberKey(contract, what, id + 1n + BigInt(i)))]);
  const { instructions, diskReadBytes, writeBytes } = data.build().resources;
  data.setResources(Math.ceil(instructions * 1.1) + LOOKS * OTHERS, diskReadBytes, writeBytes + BYTES * OTHERS);
  sim.minResourceFee = String(BigInt(sim.minResourceFee) + EACH * BigInt(OTHERS));
}
