/** Thin wrapper over @stellar/stellar-sdk's contract client: reads simulate, writes sign + send. */
import { Keypair, SorobanDataBuilder, contract, rpc, type xdr } from "@stellar/stellar-sdk";
import { explain, MochlosError, whyRefused } from "./errors.js";
import { FeeError, feeLimitText, networkCost, refundableTooLow, spendableXlm, xlm, type NetworkCost } from "./fees.js";
import { REFLECTOR, type MochlosNetwork } from "./network.js";
import { queueRead, simulateOne } from "./read.js";
import { SPECS } from "./specs.js";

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

const specs = new Map<string, contract.Spec>();

/** Which bundled interface a Mochlos contract speaks; undefined for anything else. */
function specKey(net: MochlosNetwork, id: string): keyof typeof SPECS | undefined {
  const d = net.d as Record<string, string>;
  const name = Object.keys(d).find((k) => d[k] === id);
  if (!name) return id === REFLECTOR.external || id === REFLECTOR.fx ? "reflector" : undefined;
  if (name.startsWith("v2_fund_")) return "fund";
  if (name.startsWith("fund_")) return "fundV1";
  const known: Record<string, keyof typeof SPECS> = {
    notes: "notes",
    stress: "stress",
    lens: "lens",
    pool: "pool",
    v2_pool: "pool",
    desk: "desk",
    v2_desk: "desk",
    oracleAdapter: "adapter",
    v2_adapter: "adapter",
  };
  return known[name];
}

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
    const key = specKey(net, contractId) ?? contractId;
    let spec = specs.get(key);
    if (!spec && key in SPECS) {
      spec = new contract.Spec(SPECS[key as keyof typeof SPECS]);
      specs.set(key, spec);
    }
    // a contract we do not know: read its interface from chain
    const client = spec ? new contract.Client(spec, opts) : await contract.Client.from(opts);
    if (!spec) specs.set(key, client.spec);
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

  /**
   * Simulates a call and returns its value (no transaction). Reads made in the
   * same tick travel as one simulation through the lens contract; `alone` keeps
   * a heavy read (a stress replay) out of that batch.
   */
  async read<T>(name: string, args?: object, opts: { alone?: boolean } = {}): Promise<T> {
    try {
      const params: xdr.ScVal[] = this.client.spec.funcArgsToScVals(name, args ?? {});
      const call = { contract: this.contractId, func: name, args: params };
      const val = opts.alone ? await simulateOne(this.net, call) : await queueRead(this.net, call);
      return this.client.spec.funcResToNative(name, val) as T;
    } catch (e) {
      if (e instanceof MochlosError) throw e;
      throw explain(e, this.errors);
    }
  }

  /** Simulates a call from the signer's account; throws the contract's reason when it would be refused. */
  private async assemble(name: string, args?: object) {
    try {
      const tx = await this.method(name)(args);
      const err = this.simError(tx);
      if (err) throw err;
      return tx;
    } catch (e) {
      if (e instanceof MochlosError) throw e;
      throw explain(e, this.errors);
    }
  }

  /** What this call would cost in network fees right now (a simulation, nothing is sent). */
  async cost(name: string, args?: object): Promise<NetworkCost> {
    return networkCost(resourceFee(await this.assemble(name, args)));
  }

  /**
   * Simulates, signs and sends a call; resolves once it is in a ledger. Rent can rise between the simulation and
   * the ledger: if the network says the refundable fee was too low, it is simulated and sent once more with a
   * wider margin. Nothing else is retried.
   */
  async write<T>(name: string, args?: object): Promise<Sent<T>> {
    const first = await this.attempt<T>(name, args, networkCost);
    if (first !== "fee") return first;
    const second = await this.attempt<T>(name, args, (f) => networkCost(f, 3n));
    if (second !== "fee") return second;
    throw new MochlosError("Testnet storage got dearer twice while sending. Nothing changed; try again.");
  }

  private async attempt<T>(name: string, args: object | undefined, price: (resourceFee: bigint) => NetworkCost): Promise<Sent<T> | "fee"> {
    const tx = await this.assemble(name, args);
    const { fee, max, tooHigh } = price(resourceFee(tx));
    if (tooHigh) throw new FeeError(feeLimitText(fee), "limit");
    const have = await spendableXlm(this.net, tx.options.publicKey ?? "");
    if (have !== undefined && have < max) throw new FeeError(`Not enough XLM for the network fee: it can take ${xlm(max)} and this account can spend ${xlm(have)}.`, "balance");
    setResourceFee(tx, max);
    try {
      const sent = await tx.signAndSend();
      const resp = sent.getTransactionResponse;
      const txHash = (resp as { txHash?: string } | undefined)?.txHash ?? sent.sendTransactionResponse?.hash ?? "";
      if (resp?.status === rpc.Api.GetTransactionStatus.FAILED) {
        if (refundableTooLow(resp.resultXdr)) return "fee";
        throw whyRefused(resp.diagnosticEventsXdr, this.errors);
      }
      if (resp?.status === rpc.Api.GetTransactionStatus.SUCCESS && resp.returnValue === undefined) return { result: undefined as T, txHash };
      return { result: sent.result as T, txHash };
    } catch (e) {
      if (e instanceof MochlosError) throw e;
      throw explain(e, this.errors);
    }
  }
}

const resourceFee = (tx: contract.AssembledTransaction<unknown>) => BigInt((tx.simulationData.transactionData as unknown as { resourceFee?: bigint }).resourceFee ?? 0);

/** Signs for at most `max` stroops. The client library has no option for this, so it sets the data the signer will use. */
function setResourceFee(tx: contract.AssembledTransaction<unknown>, max: bigint) {
  const t = tx as unknown as { simulationTransactionData: xdr.SorobanTransactionData };
  t.simulationTransactionData = new SorobanDataBuilder(tx.simulationData.transactionData).setResourceFee(max - 100n).build();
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
