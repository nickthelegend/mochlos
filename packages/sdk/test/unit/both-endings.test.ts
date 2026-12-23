import { Address, Keypair, nativeToScVal, SorobanDataBuilder, xdr } from "@stellar/stellar-sdk";
import { expect, it } from "vitest";
import { goodForBothEndings } from "../../src/both-endings.js";
import { TESTNET, usdcAsset } from "../../src/index.js";

const notes = TESTNET.d.notes, usdc = usdcAsset.contractId(TESTNET.passphrase);
const entry = (contract: string, name: string, of: string) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contract).toScAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), nativeToScVal(of, { type: "address" })]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
const line = (kp: Keypair) => xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({ accountId: kp.xdrAccountId(), asset: usdcAsset.toTrustLineXDRObject() }));
const text = (k: xdr.LedgerKey[]) => k.map((x) => x.toXdr("base64"));

it("names what the other ending touches, whichever one the simulation saw", () => {
  const owner = Keypair.random(), who = owner.publicKey();
  const [owed, held, trust] = [entry(notes, "Owed", who), entry(usdc, "Balance", notes), line(owner)];
  const other = entry(usdc, "Balance", TESTNET.d.stockFeed);
  const cases: [string, xdr.LedgerKey[], xdr.LedgerKey[]][] = [
    ["paid", [other], [held, trust]],
    ["owed", [trust, other], [held, owed]],
  ];
  for (const [ending, reads, writes] of cases) {
    const sim = { transactionData: new SorobanDataBuilder().setFootprint(reads, writes).setResources(2_000_000, 1_000, 2_000), minResourceFee: "100000" };
    goodForBothEndings(TESTNET, notes, who, sim);
    const d = sim.transactionData;
    expect(text(d.getReadOnly()), ending).toEqual(text([other]));
    // the ones the simulation named keep their places
    expect(text(d.getReadWrite()).slice(0, 2), ending).toEqual(text(writes));
    expect(new Set(text(d.getReadWrite())), ending).toEqual(new Set(text([owed, held, trust])));
    expect(d.getReadWrite()).toHaveLength(3);
    const r = d.build().resources;
    expect([r.instructions, r.diskReadBytes, r.writeBytes]).toEqual([3_400_000, 1_600, 2_600]);
    expect(sim.minResourceFee).toBe("3100000");
  }
});

it("a contract that owns a note has no trustline", () => {
  const sim = { transactionData: new SorobanDataBuilder(), minResourceFee: "0" };
  goodForBothEndings(TESTNET, notes, TESTNET.d.stockFeed, sim);
  expect(text(sim.transactionData.getReadWrite())).toEqual(text([entry(notes, "Owed", TESTNET.d.stockFeed), entry(usdc, "Balance", notes), entry(usdc, "Balance", TESTNET.d.stockFeed)]));
});
