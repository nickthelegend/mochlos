/**
 * Read-only calls. Everything asked for in the same tick is packed into one
 * simulation of the lens contract, so a page with nine funds and twenty markets
 * costs one RPC round trip instead of dozens.
 */
import { Account, Address, BASE_FEE, Contract, Keypair, rpc, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { BusyError, isBusy, Refused } from "./errors.js";
import type { MochlosNetwork } from "./network.js";

export interface ReadCall {
  contract: string;
  func: string;
  args: xdr.ScVal[];
}

/** Calls per simulation; a simulation has the same resource limits as a transaction. */
const MAX_BATCH = 24;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The library's server, with patience where a payment asks: what an account holds, and what a call would do. While testnet is busy the
 * same question is asked up to five times in about eight seconds. Only questions: nothing here sends.
 */
export class PatientServer extends rpc.Server {
  /** Before each new try, in ms. */
  waits = [500, 1000, 2000, 4000];

  private async patient<T>(ask: () => Promise<T>): Promise<T> {
    for (let i = 0; ; i++) {
      try {
        return await ask();
      } catch (e) {
        if (!isBusy(e)) throw e;
        if (i >= this.waits.length) throw e instanceof BusyError ? e : new BusyError(String((e as Error).message ?? JSON.stringify(e)));
        await wait(this.waits[i]);
      }
    }
  }

  override simulateTransaction(...a: Parameters<rpc.Server["simulateTransaction"]>) {
    return this.patient(async () => {
      const sim = await super.simulateTransaction(...a);
      // a full queue can also come as a simulation's error; every other error is the contract's answer
      if (rpc.Api.isSimulationError(sim) && isBusy(sim.error)) throw new BusyError(sim.error);
      return sim;
    });
  }

  /** The library says "Account not found" whatever went wrong, also when nobody looked. Here only an empty answer means that. */
  override async getAccountEntry(address: string): Promise<xdr.AccountEntry> {
    const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(address).xdrPublicKey() }));
    const { entries } = await this.patient(() => this.getLedgerEntries(key));
    const val = entries[0]?.val;
    if (val?.type !== "account") throw new Error(`Account not found: ${address}`);
    return val.value;
  }
}

const servers = new Map<string, PatientServer>();

export function rpcServer(net: MochlosNetwork): PatientServer {
  let s = servers.get(net.rpcUrl);
  if (!s) {
    s = new PatientServer(net.rpcUrl);
    servers.set(net.rpcUrl, s);
  }
  return s;
}

/** Simulates one contract call. Nothing is signed or sent; network hiccups are retried. */
export async function simulateOne(net: MochlosNetwork, c: ReadCall): Promise<xdr.ScVal> {
  // simulation never checks the sequence number, so the account is not fetched
  const tx = new TransactionBuilder(new Account(net.readAccount, "0"), { fee: BASE_FEE, networkPassphrase: net.passphrase })
    .addOperation(new Contract(c.contract).call(c.func, ...c.args))
    .setTimeout(60)
    .build();
  for (let i = 0; ; i++) {
    let sim: rpc.Api.SimulateTransactionResponse;
    try {
      sim = await rpcServer(net).simulateTransaction(tx);
    } catch (e) {
      if (i >= 3 || isBusy(e)) throw e; // asked often enough already
      await wait(400 * 2 ** i);
      continue;
    }
    if (rpc.Api.isSimulationError(sim)) throw new Refused(sim.error, sim.events);
    if (!sim.result) throw new Error(`${c.func}: the RPC returned no value`);
    return sim.result.retval;
  }
}

interface Waiting extends ReadCall {
  resolve: (v: xdr.ScVal) => void;
  reject: (e: unknown) => void;
}
const queues = new Map<MochlosNetwork, Waiting[]>();

export function queueRead(net: MochlosNetwork, c: ReadCall): Promise<xdr.ScVal> {
  return new Promise((resolve, reject) => {
    let q = queues.get(net);
    if (!q) {
      q = [];
      queues.set(net, q);
      setTimeout(() => flush(net), 4);
    }
    q.push({ ...c, resolve, reject });
  });
}

function flush(net: MochlosNetwork) {
  const all = queues.get(net) ?? [];
  queues.delete(net);
  for (let i = 0; i < all.length; i += MAX_BATCH) void runBatch(net, all.slice(i, i + MAX_BATCH));
}

/** The lens contract's `Call` struct; Soroban maps are keyed in alphabetical order. */
function callVal(c: ReadCall): xdr.ScVal {
  const field = (k: string, val: xdr.ScVal) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val });
  return xdr.ScVal.scvMap([
    field("args", xdr.ScVal.scvVec(c.args)),
    field("contract", new Address(c.contract).toScVal()),
    field("func", xdr.ScVal.scvSymbol(c.func)),
  ]);
}

const items = (v: xdr.ScVal): readonly xdr.ScVal[] => (v.type === "scvVec" ? (v.vec ?? []) : []);

async function runBatch(net: MochlosNetwork, calls: Waiting[]) {
  const alone = (c: Waiting) => simulateOne(net, c).then(c.resolve, c.reject);
  if (calls.length === 1) return void alone(calls[0]);
  try {
    const out = await simulateOne(net, { contract: net.d.lens, func: "read", args: [xdr.ScVal.scvVec(calls.map(callVal))] });
    const rows = items(out);
    calls.forEach((c, i) => {
      const v = rows[i] && items(rows[i])[0];
      // an empty slot is a call that failed: run it by itself to get its real error
      if (v) c.resolve(v);
      else void alone(c);
    });
  } catch (e) {
    if (isBusy(e)) return calls.forEach((c) => c.reject(e)); // two halves would only be more questions
    // too big for one simulation: split it
    const mid = Math.ceil(calls.length / 2);
    void runBatch(net, calls.slice(0, mid));
    void runBatch(net, calls.slice(mid));
  }
}
