import { Address, nativeToScVal, SorobanDataBuilder, xdr } from "@stellar/stellar-sdk";
import type { MochlosNetwork } from "./network.js";
import { usdcAsset } from "./usdc.js";

type Simulated = { transactionData: SorobanDataBuilder; minResourceFee: string };

/** Room for the entry the simulation didn't see: its bytes, and 120 days of its rent (0.06 XLM on Dec 23 2026). The network gives back what isn't used. */
const BYTES = 600;
const RENT = 3_000_000n;

/**
 * Makes a simulated `settle` or `refund` good for both of its endings, money that is sent and money that is owed.
 *
 * A Soroban transaction names everything it may touch in advance, from a simulation that saw only one of the two. An owner who
 * opened or closed the trustline a moment later made it fail, and by doing that again and again could keep the note's payout
 * locked. So the entries of the other ending are named too: the owner's trustline, the contract's USDC and what the owner is owed.
 */
export function goodForBothEndings(net: MochlosNetwork, notes: string, owner: string, sim: Simulated): void {
  const id = (k: xdr.LedgerKey) => k.toXdr("base64");
  const entry = (contract: string, name: string, of: string) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(contract).toScAddress(),
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), nativeToScVal(of, { type: "address" })]),
        durability: xdr.ContractDataDurability.persistent,
      }),
    );
  const usdc = usdcAsset.contractId(net.passphrase);
  const both: xdr.LedgerKey[] = [entry(notes, "Owed", owner), entry(usdc, "Balance", notes)];
  const to = new Address(owner).toScAddress();
  // a contract holds its USDC in an entry of the token instead of a trustline
  if (to.type === "scAddressTypeAccount") both.push(xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({ accountId: to.value, asset: usdcAsset.toTrustLineXDRObject() })));
  else both.push(entry(usdc, "Balance", owner));

  const data = sim.transactionData;
  const written = new Set(data.getReadWrite().map(id));
  const missing = both.filter((k) => !written.has(id(k)));
  const now = new Set(both.map(id));
  // at the end of the list: the simulation refers to archived entries by their place in it
  data.setFootprint(data.getReadOnly().filter((k) => !now.has(id(k))), [...data.getReadWrite(), ...missing]);
  const { instructions, diskReadBytes, writeBytes } = data.build().resources;
  data.setResources(Math.ceil(instructions * 1.2) + 1_000_000, diskReadBytes + BYTES, writeBytes + BYTES);
  sim.minResourceFee = String(BigInt(sim.minResourceFee) + RENT);
}
