/** One Soroban contract: reads simulate, writes simulate, make sure the fee can be paid, sign and send. */
import { Contract, Keypair, TransactionBuilder, contract, rpc, type Transaction, type xdr } from "@stellar/stellar-sdk";
import { DESK_ERRORS, explain, MochlosError, MovedError, Refused, whyRefused } from "./errors.js";
import { FEE_LIMIT, payWith, sendOnce, SentError, spendable, type Payable } from "./fee-bump.js";
import { FeeError, growthPerLedger, INCLUSION, networkCost, refundableTooLow, topUpsNeeded, type NetworkCost, type Offer, type Priced } from "./fees.js";
import { REFLECTOR, type MochlosNetwork } from "./network.js";
import { queueRead, rpcServer, simulateOne } from "./read.js";
import { SPECS } from "./specs.js";
import { askWallet } from "./signed.js";
import { payFor, sponsorFor, sponsorsNeeded } from "./sponsor.js";
import { EACH, OutOfReachError, topUp, topUpsFor } from "./top-up.js";

export interface Signer {
  publicKey: string;
  signTransaction: contract.SignTransaction;
  signAuthEntry?: contract.SignAuthEntry;
  /** Set when the key is ours to use (the test wallet, the keeper): it can sign and pay a fee bump itself. */
  keypair?: Keypair;
  /** Told when more test XLM is on its way, and when that is over. */
  onTopUp?: (busy: boolean) => void;
  /**
   * Told when others were quicker, so that the call has to be signed once more: "Others were quicker. Sign once more." The wallet
   * opens again as soon as this is through, twice at the most; whoever doesn't want that throws. Without it a person's wallet is
   * asked only once.
   */
  onAgain?: () => void | Promise<void>;
}

export function keypairSigner(kp: Keypair, passphrase: string): Signer {
  return { publicKey: kp.publicKey(), keypair: kp, ...contract.basicNodeSigner(kp, passphrase) };
}

export interface Sent<T> {
  result: T;
  txHash: string;
}

type Also = (sim: rpc.Api.SimulateTransactionSuccessResponse) => void;

const specs = new Map<string, contract.Spec>();

/** Which bundled interface a Mochlos contract speaks; undefined for anything else. */
function specKey(net: MochlosNetwork, id: string): keyof typeof SPECS | undefined {
  const d = net.d as Record<string, string>;
  const name = Object.keys(d).find((k) => d[k] === id);
  if (!name) return id === REFLECTOR.external || id === REFLECTOR.fx ? "reflector" : undefined;
  if (name.startsWith("v2_fund_") || name.startsWith("stock_fund_")) return "fund";
  if (name.startsWith("fund_")) return "fundV1";
  const known: Record<string, keyof typeof SPECS> = {
    notes: "notes",
    notes_old: "notesV1",
    trade: "trade",
    trade_pools: "tradePools",
    stress: "stress",
    lens: "lens",
    pool: "pool",
    v2_pool: "pool",
    stock_pool: "pool",
    desk: "desk",
    v2_desk: "desk",
    stock_desk: "desk",
    oracleAdapter: "adapter",
    v2_adapter: "adapter",
    stock_adapter: "adapter",
    // the stock feed answers the same questions as Reflector
    stockFeed: "reflector",
  };
  return known[name];
}

export class ContractHandle {
  private constructor(
    readonly net: MochlosNetwork,
    readonly contractId: string,
    readonly client: contract.Client,
    private readonly errors: Record<number, string>,
    private readonly signer?: Signer,
  ) {}

  /** The address that signs and pays for what this sends. */
  get signerKey(): string | undefined {
    return this.signer?.publicKey;
  }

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
    return new ContractHandle(net, contractId, client, errors, signer);
  }

  /** Whether the contract has a call of this name. */
  has(name: string): boolean {
    return this.client.spec.funcs().some((f) => f.name.toString() === name);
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
      throw explain(e, this.errors, this.tableOf);
    }
  }

  /** A fund and the notes call the desk, whose error numbers mean other things. */
  private tableOf = (id: string) => ([this.net.d.desk, this.net.d.v2_desk, this.net.d.stock_desk].includes(id as never) ? DESK_ERRORS : undefined);

  /**
   * What a call bids for its place when a ledger is full, in stroops on top of what it costs. In a ledger with room everybody pays
   * the network's 100, whatever they bid.
   */
  bid: (name: string) => bigint = () => INCLUSION;

  /** The call from the signer's own account, with its simulation; throws the contract's reason when it would be refused. */
  private async simulate(name: string, args?: object, also?: Also) {
    try {
      const server = rpcServer(this.net);
      const from = this.signer?.publicKey ?? this.net.readAccount;
      const tx = new TransactionBuilder(await server.getAccount(from), { fee: String(this.bid(name)), networkPassphrase: this.net.passphrase })
        .addOperation(new Contract(this.contractId).call(name, ...this.client.spec.funcArgsToScVals(name, args ?? {})))
        .setTimeout(this.signer?.keypair ? 60 : 300) // a person needs time to read what their wallet shows
        .build();
      const sim = await server.simulateTransaction(tx);
      if (!rpc.Api.isSimulationSuccess(sim)) throw new Refused(sim.error, sim.events);
      also?.(sim);
      return { tx, sim, fee: BigInt(sim.minResourceFee) };
    } catch (e) {
      throw explain(e, this.errors, this.tableOf);
    }
  }

  /** What this call would cost in network fees right now, and how much extra XLM it needs first. Nothing is sent. */
  async cost(name: string, args?: object, also?: Also): Promise<NetworkCost> {
    const offer = networkCost((await this.simulate(name, args, also)).fee);
    const server = rpcServer(this.net);
    const { signer } = this;
    // nobody connected yet: a new wallet, which starts with friendbot's first 10,000
    if (!signer) return { ...offer, topUps: topUpsFor(offer.max - EACH) };
    return { ...offer, topUps: signer.keypair || fits(offer.max) ? await topUpsNeeded(server, signer.publicKey, offer.max) : await sponsorsNeeded(this.net, server, signer.publicKey, offer.max) };
  }

  /**
   * Simulates, signs and sends a call; resolves once it is in a ledger. Rent can rise between the simulation and
   * the ledger: if the network says the refundable fee was too low, it is simulated and sent once more, with
   * room for what it got dearer in between. The same up to twice when somebody else was faster (`MovedError`), with a key of our
   * own, or with a person's wallet if `onAgain` can tell them why it opens again. The arguments stay, so the limits on the price
   * stay too. Nothing else is retried. `also` may add to what a simulation says the call needs.
   */
  async write<T>(name: string, args?: object, also?: Also): Promise<Sent<T>> {
    const seen: Priced[] = [];
    // as many ledgers as the signature stays good for: a minute, or five when a person reads it in a wallet
    const ledgers = this.signer?.keypair ? 12n : 60n;
    for (let dearer = false, moved = 0; ; ) {
      const got = await this.attempt<T>(name, args, (p) => (dearer ? networkCost(p.fee, 3n, growthPerLedger(seen.at(-1), p) * ledgers) : (seen.push(p), networkCost(p.fee))), also);
      if (got === "fee") {
        if (dearer) throw new MochlosError("Testnet storage got dearer while sending. Nothing changed; try again.");
        dearer = true;
      } else if (got instanceof MovedError) {
        if (++moved > 2) throw got;
        await this.signer?.onAgain?.();
      } else return got;
    }
  }

  private async attempt<T>(name: string, args: object | undefined, price: (now: Priced) => Offer, also?: Also): Promise<Sent<T> | "fee" | MovedError> {
    const { signer } = this;
    if (!signer) throw new Error("a signer is needed to send a transaction");
    const server = rpcServer(this.net);
    try {
      let { tx, sim, fee } = await this.simulate(name, args, also);
      let sponsor: Keypair | undefined;
      // getting more XLM takes some seconds and the price moves with every ledger, so the call is simulated again after it
      for (let i = 0; i < 3; i++) {
        const offer = price({ fee, ledger: sim.latestLedger });
        const got = await this.makeRoom(signer, offer).catch((e: unknown) => {
          throw e instanceof OutOfReachError ? new FeeError(offer.fee) : e;
        });
        sponsor = got.sponsor;
        if (!got.waited) break;
        ({ tx, sim, fee } = await this.simulate(name, args, also));
      }
      if (sim.result?.auth.some((a) => a.credentials.type !== "sorobanCredentialsSourceAccount")) throw new MochlosError("This call needs somebody else's signature too.");
      const offer = Number(price({ fee, ledger: sim.latestLedger }).max - INCLUSION);
      const ready = signer.keypair ? payWith(signer.keypair, tx, sim, offer) : sponsor ? await payFor(signer, sponsor, tx, sim, offer) : await this.ordinary(signer, tx, sim, offer);
      const { hash, got } = await sendOnce(server, ready);
      if (got.status === rpc.Api.GetTransactionStatus.FAILED) {
        if (refundableTooLow(got.resultXdr)) return "fee";
        const why = whyRefused(got.diagnosticEventsXdr, this.errors, this.tableOf);
        if (why instanceof MovedError && (signer.keypair || signer.onAgain)) return why;
        throw why;
      }
      return { result: (got.returnValue && got.returnValue.type !== "scvVoid" ? this.client.spec.funcResToNative(name, got.returnValue) : undefined) as T, txHash: hash };
    } catch (e) {
      // SentError: it may be on the ledger, and its hash says where to look
      if (e instanceof MochlosError || e instanceof SentError) throw e;
      throw explain(e, this.errors, this.tableOf);
    }
  }

  /** The paying account can offer `max` after this. `waited`: it had to get more test XLM first. */
  private async makeRoom(signer: Signer, { max }: Offer): Promise<{ waited: boolean; sponsor?: Keypair }> {
    const server = rpcServer(this.net);
    const wide = !signer.keypair && !fits(max);
    const missing = wide ? await sponsorsNeeded(this.net, server, signer.publicKey, max) : await topUpsNeeded(server, signer.publicKey, max);
    if (missing !== 0) signer.onTopUp?.(true);
    try {
      if (wide) return { waited: missing !== 0, sponsor: await sponsorFor(this.net, server, signer.publicKey, max) };
      if (missing !== 0) await topUp(server, signer.publicKey, max - (await spendable(server, signer.publicKey)), { horizon: this.net.horizonUrl });
      return { waited: missing !== 0 };
    } finally {
      if (missing !== 0) signer.onTopUp?.(false);
    }
  }

  /** An ordinary transaction, signed by the wallet that pays for it. */
  private async ordinary(signer: Signer, tx: Transaction, sim: rpc.Api.SimulateTransactionSuccessResponse, resourceFee: number): Promise<Payable> {
    sim.transactionData.setResourceFee(resourceFee);
    return askWallet(signer, rpc.assembleTransaction(tx, sim).build(), this.net.passphrase);
  }
}

/** Whether an ordinary transaction can offer this much. */
const fits = (max: bigint) => max <= BigInt(FEE_LIMIT);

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
