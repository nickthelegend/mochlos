/** The stock-feed contract from outside: what a reporter signs, one transaction for one slot, and the reads we need. */
import { Address, Contract, Keypair, nativeToScVal, rpc, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { INCLUSION, networkCost, payWith, rpcServer, sendOnce, TESTNET } from "@mochlos/sdk";
import { hash } from "@stellar/stellar-sdk";
import type { Exchange, Ticker } from "./sources.js";

export const SLOT = 300;
export const slotOf = (seconds: number) => Math.floor(seconds / SLOT) * SLOT;

export type Prices = Partial<Record<Ticker, bigint>>;
export interface Report { by: Exchange; at: number; prices: Prices; sig: Buffer }

const symbol = (s: string) => xdr.ScVal.scvSymbol(s);
const u64 = (n: number) => nativeToScVal(n, { type: "u64" });
/** A map as the contract keeps it: sorted by key. */
const map = (entries: [string, xdr.ScVal][]) => xdr.ScVal.scvMap(entries.sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, val]) => new xdr.ScMapEntry({ key: symbol(k), val })));
const priceMap = (p: Prices) => map(Object.entries(p).map(([t, v]) => [t, nativeToScVal(v, { type: "i128" })]));

/** The bytes a reporter signs: the same as the contract's `message(at, prices)`. */
export const message = (feed: string, at: number, prices: Prices): Buffer =>
  Buffer.from(xdr.ScVal.scvVec([symbol("mochlos_stock_feed"), xdr.ScVal.scvBytes(hash(Buffer.from(TESTNET.passphrase))), new Address(feed).toScVal(), u64(at), priceMap(prices)]).toXDR());

export const sign = (feed: string, key: Keypair, by: Exchange, at: number, prices: Prices): Report => ({ by, at, prices, sig: Buffer.from(key.sign(message(feed, at, prices))) });

const reportVal = (r: Report) => map([["at", u64(r.at)], ["by", symbol(r.by)], ["prices", priceMap(r.prices)], ["sig", xdr.ScVal.scvBytes(r.sig)]]);

/** Why the contract said no, by its error number. */
const ERRORS: Record<number, string> = {
  3: "a reporter the contract doesn't know",
  4: "the same reporter twice",
  5: "a report that isn't newer than the last one",
  6: "a time later than the ledger's",
  7: "an impossible price",
  8: "a ticker the contract doesn't list",
  9: "reports from different slots",
  10: "fewer than two fresh reports",
  11: "nothing new that two reporters agree on",
};
const why = (e: string) => {
  const code = /Error\(Contract, #(\d+)\)/.exec(e)?.[1];
  return code ? `the contract refused: ${ERRORS[Number(code)] ?? `error ${code}`}` : /Crypto/.test(e) ? "the contract refused: a signature that doesn't fit its reporter" : e.split("\n")[0]!;
};

export class Feed {
  readonly server = rpcServer(TESTNET);
  constructor(readonly id: string) {}

  private async call(from: string, name: string, args: xdr.ScVal[]) {
    const tx = new TransactionBuilder(await this.server.getAccount(from), { fee: String(INCLUSION), networkPassphrase: TESTNET.passphrase })
      .addOperation(new Contract(this.id).call(name, ...args))
      .setTimeout(60)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(why(sim.error));
    return { tx, sim };
  }
  async read<T>(name: string, ...args: xdr.ScVal[]): Promise<T> {
    const { sim } = await this.call(TESTNET.readAccount, name, args);
    return scValToNative(sim.result!.retval) as T;
  }
  /** What the contract has stored for this slot so far. */
  async stored(slot: number): Promise<Prices> {
    return (await this.read<Prices | null>("slot", u64(slot))) ?? {};
  }
  last(t: Ticker) {
    return this.read<{ price: bigint; timestamp: bigint } | null>("lastprice", xdr.ScVal.scvVec([symbol("Other"), symbol(t)]));
  }

  /** Stores one slot. Resolves once it is in a ledger, with what was stored and what it cost. */
  async submit(payer: Keypair, reports: Report[], mostXlm: number): Promise<{ hash: string; stored: Prices; xlm: number }> {
    const args = [xdr.ScVal.scvVec(reports.map(reportVal))];
    // The contract refuses a time later than its ledger's, and a ledger is some seconds behind what was read just now: wait for it.
    const ready = async (tries: number): ReturnType<Feed["call"]> => {
      try {
        return await this.call(payer.publicKey(), "submit", args);
      } catch (e) {
        if (!tries || !(e as Error).message.includes(ERRORS[6]!)) throw e;
        await new Promise((r) => setTimeout(r, 1500));
        return ready(tries - 1);
      }
    };
    const { tx, sim } = await ready(15);
    const offer = networkCost(BigInt(sim.minResourceFee));
    if (Number(offer.fee) / 1e7 > mostXlm) throw new Error(`one round would cost ${(Number(offer.fee) / 1e7).toFixed(2)} XLM, and ${mostXlm.toFixed(2)} is the most it may`);
    const { hash, got } = await sendOnce(this.server, payWith(payer, tx, sim, Number(offer.max - INCLUSION)));
    if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`${why(JSON.stringify(got.diagnosticEventsXdr ?? "it failed in its ledger"))} (${hash})`);
    return { hash, stored: scValToNative(got.returnValue!) as Prices, xlm: Number(got.resultXdr.feeCharged) / 1e7 };
  }
}
