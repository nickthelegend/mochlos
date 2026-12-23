/**
 * Real rounds: the real exchanges, the real contract code on testnet, new throwaway feeds and keys. An exchange that is
 * "down" here is one whose address this computer refuses to call; nothing else is replaced. About a minute.
 */
import { createHash, randomBytes } from "node:crypto";
import { Address, Keypair, Operation, rpc, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { friendbot, INCLUSION, networkCost, payWith, sendOnce, TESTNET } from "@mochlos/sdk";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import deployment from "../../../../deployments/testnet.json" with { type: "json" };
import { Feed, sign, slotOf, type Prices } from "../../src/feed.js";
import { attempt, inSlot, lookAround, type Keys } from "../../src/reporter.js";
import { EXCHANGES, TICKERS } from "../../src/sources.js";

const payer = Keypair.random();
const keys: Keys = { payer, reporters: { KRAKEN: Keypair.random(), GATE: Keypair.random(), RAYDIUM: Keypair.random() } };
const live = new Feed(deployment.stockFeed);
const symbol = (s: string) => xdr.ScVal.scvSymbol(s);

/** A new feed that runs the same code as the live one. */
async function newFeed(): Promise<Feed> {
  const { server } = live;
  const code = await server.getContractWasmByContractId(live.id);
  const tx = new TransactionBuilder(await server.getAccount(payer.publicKey()), { fee: String(INCLUSION), networkPassphrase: TESTNET.passphrase })
    .addOperation(
      Operation.createCustomContract({
        address: new Address(payer.publicKey()),
        wasmHash: createHash("sha256").update(code).digest(),
        salt: randomBytes(32),
        constructorArgs: [
          new Address(payer.publicKey()).toScVal(),
          xdr.ScVal.scvVec(EXCHANGES.map((e) => xdr.ScVal.scvVec([symbol(e), xdr.ScVal.scvBytes(Buffer.from(keys.reporters[e].rawPublicKey()))]))),
          xdr.ScVal.scvVec(TICKERS.map(symbol)),
        ],
      }),
    )
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(sim.error);
  const { got } = await sendOnce(server, payWith(payer, tx, sim, Number(networkCost(BigInt(sim.minResourceFee)).max - INCLUSION)));
  if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error("the feed wasn't deployed");
  return new Feed(scValToNative(got.returnValue!) as string);
}

const down = (...hosts: string[]) => {
  const real = fetch;
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => {
    const to = String(url instanceof Request ? url.url : url);
    return hosts.some((h) => to.includes(h)) ? Promise.reject(new Error("no way there")) : real(url, init);
  });
};
afterEach(() => vi.unstubAllGlobals());

/** This slot, or the next one when this one is nearly over. */
async function slot(): Promise<number> {
  const now = Date.now() / 1000, s = slotOf(now);
  if (now - s > 8 && now - s < 230) return s;
  await new Promise((r) => setTimeout(r, ((now - s <= 8 ? s : s + 300) + 9 - now) * 1000));
  return slotOf(Date.now() / 1000);
}

describe("on testnet", { timeout: 200_000 }, () => {
  beforeAll(async () => friendbot(TESTNET, payer.publicKey()), 60_000);

  it("three exchanges: six prices, final for this slot", async () => {
    const feed = await newFeed(), s = await slot(), last: Prices = {};
    const r = await attempt(feed, keys, s, last, 5);
    expect(r.without).toEqual({});
    expect(Object.keys(r.stored).sort()).toEqual([...TICKERS].sort());
    expect(await feed.stored(s)).toEqual(r.stored);
    expect(await feed.last("SPY")).toEqual({ price: r.stored.SPY, timestamp: BigInt(s) });
    console.log(`three: ${feed.id} ${r.tx} ${r.xlm} XLM`);
    // again in the same slot: nothing left to do, nothing sent
    expect((await attempt(feed, keys, s, last, 5)).tx).toBeUndefined();
    // a newer report for the same slot is refused, and so is one that somebody else signed
    const looked = await lookAround();
    const reports = inSlot(s, looked).map(([e, x]) => sign(feed.id, keys.reporters[e], e, x.at, x.prices));
    await expect(feed.submit(payer, reports, 5)).rejects.toThrow("nothing new that two reporters agree on");
    reports[1] = sign(feed.id, Keypair.random(), "GATE", reports[1]!.at, reports[1]!.prices);
    await expect(feed.submit(payer, reports, 5)).rejects.toThrow("a signature that doesn't fit its reporter");
  });

  it("one exchange down: the other two are enough", async () => {
    const feed = await newFeed(), s = await slot();
    down("gateio.ws");
    const r = await attempt(feed, keys, s, {}, 5);
    expect(r.looked.GATE).toContain("didn't answer");
    expect(Object.keys(r.stored)).toHaveLength(6);
    console.log(`two: ${feed.id} ${r.tx} ${r.xlm} XLM`);
  });

  it("two exchanges down: no price, no transaction, and the reason", async () => {
    const feed = await newFeed(), s = await slot();
    down("gateio.ws", "solana");
    const r = await attempt(feed, keys, s, {}, 5);
    expect(r.tx).toBeUndefined();
    expect(r.stored).toEqual({});
    for (const t of TICKERS) expect(r.without[t]).toMatch(/^only KRAKEN \d+\.\d\d had a price$/);
    expect(await feed.last("SPY")).toBeFalsy();
  });
});
