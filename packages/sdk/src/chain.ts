/** Thin wrapper over @stellar/stellar-sdk's contract client: reads simulate, writes sign + send. */
import { Keypair, SorobanDataBuilder, contract, rpc } from "@stellar/stellar-sdk";
import { explain, MochlosError } from "./errors.js";
import type { MochlosNetwork } from "./network.js";

export interface Signer {
  publicKey: string;
  signTransaction: contract.SignTransaction;
  signAuthEntry?: contract.SignAuthEntry;
}

export function keypairSigner(kp: Keypair, passphrase: string): Signer {
  return { publicKey: kp.publicKey(), ...contract.basicNodeSigner(kp, passphrase) };
}

export interface Sent<T> {
  result: T;
  txHash: string;
}

const specCache = new Map<string, contract.Spec>();

export class ContractHandle {
  private constructor(
    readonly net: MochlosNetwork,
    readonly contractId: string,
    readonly client: contract.Client,
    private readonly errors: Record<number, string>,
  ) {}

  static async connect(net: MochlosNetwork, contractId: string, errors: Record<number, string>, signer?: Signer) {
    const opts = {
      contractId,
      networkPassphrase: net.passphrase,
      rpcUrl: net.rpcUrl,
      publicKey: signer?.publicKey ?? net.readAccount,
      signTransaction: signer?.signTransaction,
      signAuthEntry: signer?.signAuthEntry,
    };
    let spec = specCache.get(contractId);
    let client: contract.Client;
    if (spec) {
      client = new contract.Client(spec, opts);
    } else {
      client = await contract.Client.from(opts);
      specCache.set(contractId, client.spec);
    }
    return new ContractHandle(net, contractId, client, errors);
  }

  private method(name: string) {
    const fn = (this.client as unknown as Record<string, unknown>)[name];
    if (typeof fn !== "function") throw new Error(`contract ${this.contractId} has no method ${name}`);
    return fn as (args?: object, opts?: object) => Promise<contract.AssembledTransaction<unknown>>;
  }

  private simError(tx: contract.AssembledTransaction<unknown>): MochlosError | null {
    const sim = tx.simulation;
    if (sim && rpc.Api.isSimulationError(sim)) return explain(sim.error, this.errors);
    return null;
  }

  /** Simulates a call and returns its value (no transaction). */
  async read<T>(name: string, args?: object): Promise<T> {
    try {
      const tx = await this.method(name)(args, { simulate: true });
      const err = this.simError(tx);
      if (err) throw err;
      return tx.result as T;
    } catch (e) {
      if (e instanceof MochlosError) throw e;
      throw explain(e, this.errors);
    }
  }

  /** Simulates, signs and sends a call; resolves once it is in a ledger. */
  async write<T>(name: string, args?: object): Promise<Sent<T>> {
    let tx: contract.AssembledTransaction<unknown>;
    try {
      tx = await this.method(name)(args);
      const err = this.simError(tx);
      if (err) throw err;
      addFeeMargin(tx);
    } catch (e) {
      if (e instanceof MochlosError) throw e;
      throw explain(e, this.errors);
    }
    try {
      const sent = await tx.signAndSend();
      const resp = sent.getTransactionResponse as rpc.Api.GetSuccessfulTransactionResponse | undefined;
      const txHash = resp?.txHash ?? sent.sendTransactionResponse?.hash ?? "";
      if (resp?.status === rpc.Api.GetTransactionStatus.SUCCESS && resp.returnValue === undefined) {
        return { result: undefined as T, txHash };
      }
      return { result: sent.result as T, txHash };
    } catch (e) {
      if (e instanceof MochlosError) throw e;
      throw explain(e, this.errors);
    }
  }
}

/** Adds 25% to the resource fee (rent can grow between simulation and inclusion; unused fee is refunded). */
function addFeeMargin(tx: contract.AssembledTransaction<unknown>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = tx as any;
  const data = t.simulationData?.transactionData;
  if (!data) return;
  const fee = BigInt(data.resourceFee ?? 0);
  t.simulationTransactionData = new SorobanDataBuilder(data).setResourceFee(fee + fee / 4n).build();
}

/** Funds a testnet account with friendbot (retries on network errors). */
export async function friendbot(net: MochlosNetwork, address: string): Promise<void> {
  let last = "";
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(`${net.friendbot}?addr=${encodeURIComponent(address)}`);
      if (res.ok) return;
      const body = await res.text();
      if (res.status === 400 && /createAccountAlreadyExist|already funded/i.test(body)) return;
      last = `HTTP ${res.status}: ${body.slice(0, 200)}`;
      if (res.status < 500) break;
    } catch (e) {
      last = (e as Error).message;
    }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  throw new Error(`friendbot could not fund ${address}: ${last}`);
}
