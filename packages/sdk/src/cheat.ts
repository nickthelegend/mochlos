/**
 * What a stranger can try against the live Trade contract, and what it answers. Each attempt is one real testnet transaction from a
 * throwaway account that holds nothing but Friendbot's test XLM. The contract's own error decides what is shown: nothing here
 * knows the answer beforehand, and an attempt that isn't refused is told as exactly that.
 *
 * An app simulates a call first and never sends one that will fail. These have to fail in a ledger, where everybody can look them
 * up, so what a call may touch is taken from an allowed read of the same position.
 */
import { Contract, Keypair, nativeToScVal, Operation, rpc, SorobanDataBuilder, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { friendbot } from "./chain.js";
import { MochlosError } from "./errors.js";
import { sendOnce } from "./fee-bump.js";
import type { MochlosNetwork } from "./network.js";
import { rpcServer } from "./read.js";
import { connectTrade, priceIn, tickArg, TRADE, TradeState, worthAt, type Tick, type Ticks, type TradeCalls, type TradePosition } from "./trade.js";

/**
 * - `old`: liquidate with two prices from five minutes ago, signed by all reporters.
 * - `one`: liquidate with new prices that only one reporter signed.
 * - `forged`: liquidate with a made-up crash in the reporters' names, signed with the stranger's own key.
 * - `split`: claim ten shares for one, with a tenth of each real tick and a stranger’s signature.
 * - `healthy`: liquidate with two new and good prices, though the position isn't past its line.
 * - `theirs`: close a position that belongs to somebody else.
 * - `leverage`: open at 100x, more than the market allows.
 */
export const CHEATS = ["old", "one", "forged", "split", "healthy", "theirs", "leverage"] as const;
export type Cheat = (typeof CHEATS)[number];

/** Why the contract said no, read from the network's own diagnostic events. */
export interface Reason {
  /** The contract's name for it (`NotFresh`), or the host's when it stopped the call before the contract could (`Auth, InvalidAction`). */
  name: string;
  /** The number of a contract error. */
  code?: number;
  says: string;
}
export interface Answer {
  cheat: Cheat;
  hash: string;
  /** False: the transaction went through. Then the contract is broken. */
  refused: boolean;
  /** Missing when testnet refused it without a word about why. */
  why?: Reason;
  /** Which call it was. */
  call: "liquidate" | "close" | "open";
  /** The position it went for, as it is after the attempt. */
  target?: TradePosition;
  /** That position is as it was: open, with the same owner and the same stake. */
  untouched?: boolean;
}

/** In a few words, by the contract's own error. One meant for another case still says what happened. */
const SAYS: Record<string, string> = {
  BadLeverage: "That is more than it allows.",
  UnknownPosition: "There is no such position.",
  WrongState: "That position isn't open.",
  Closing: "Its owner is closing it already.",
  NotFresh: "That price is too old.",
  UnknownReporter: "Nobody here knows that reporter.",
  TwoTooEarly: "The third reporter may still answer.",
  NoPrice: "It takes two reporters that agree.",
  NotReached: "It isn't past its line.",
  NotApart: "Those two prices don't fit together.",
  "Auth, InvalidAction": "Only its owner can do that.",
  "Crypto, InvalidInput": "No reporter signed that.",
};

const pascal = (s: string) => s.replace(/(^|_)([a-z])/g, (_, _u, c: string) => c.toUpperCase());

/**
 * The reason in a failed transaction's diagnostic events. Undefined when they don't name one. Throws when the attempt never got as
 * far as a rule, because it named too little of what it would touch: that is our mistake and no refusal.
 */
export function reasonIn(events: unknown[] | undefined, names: Record<number, string>): Reason | undefined {
  const raw = (events ?? []).map((e) => JSON.stringify(e, (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v))).join("\n");
  if (!raw.includes('"host_fn_failed"')) return undefined;
  const last = /"error":\{"(\w+)":("(\w+)"|\d+)\}/.exec(raw.slice(raw.lastIndexOf('"host_fn_failed"')));
  if (!last) return undefined;
  const [, kind, value, word] = last;
  if (kind === "contract") {
    const code = Number(value), name = names[code] ?? `error ${code}`;
    return { name, code, says: SAYS[name] ?? "The contract said no." };
  }
  if (kind === "storage" || kind === "budget") throw new MochlosError("This attempt broke before the contract could judge it.", undefined, raw);
  const name = `${pascal(kind!)}, ${pascal(word ?? "")}`;
  return { name, says: SAYS[name] ?? "Stellar stopped it." };
}

const COULDNT = "No signed prices right now. Try again in a minute.";
/** What an attempt may cost, in stroops: 0.2 XLM offered, about 0.001 taken. Instructions: six signatures and room. */
const OFFER = 2_000_000, WORK = 20_000_000, BID = "10000";
/** How long ago the old prices are from, and how far back the server's ten minutes reach. */
const OLD = 300, OLDEST = 560;

/** Nobody has an open position that an attempt could go for. */
export class NobodyThere extends MochlosError {
  constructor() {
    super("Nobody has a trade open right now.");
  }
}

/**
 * Somebody's open position to go for: the one furthest from its line, so that nobody is liquidated by a page that only shows how
 * that fails. `before`: opened earlier than this. `not`: whose it must not be.
 */
export async function somebodys(trade: TradeCalls, tick: Tick, before = tick.at, not?: string): Promise<TradePosition> {
  const last = (await trade.nextId()) - 1n;
  let best: { p: TradePosition; room: number } | undefined;
  for (let to = last; to > 0n && !best && last - to < 1_200n; to -= 150n) {
    const ids = Array.from({ length: Number(to < 150n ? to : 150n) }, (_, i) => to - BigInt(i));
    for (const p of await trade.positionsAt(ids)) {
      if (p.state !== TradeState.Open || p.closing_bps > 0 || p.owner === not || Number(p.opened) >= before) continue;
      const room = roomLeft(p, tick);
      if (room > (best?.room ?? 0)) best = { p, room };
    }
  }
  if (!best) throw new NobodyThere();
  return best.p;
}

/**
 * How far a position is from its line, as a share of its size; 0 when it is nearer than twice what the line leaves. Nobody goes for
 * such a one: it could become a real liquidation on the way.
 */
export function roomLeft(p: TradePosition, tick: Tick): number {
  const price = priceIn(tick, p.ticker, p.tolerance_bps);
  if (!price) return 0;
  const left = worthAt(p, price.toOpen(p.long), tick.at + 60).left;
  return left * 10_000n > p.size * 2n * TRADE.lineBps ? Number(left) / Number(p.size) : 0;
}

export class Cheater {
  private constructor(
    readonly net: MochlosNetwork,
    readonly trade: TradeCalls,
    private readonly me: Keypair,
    private readonly ticks: Pick<Ticks, "latest" | "at">,
  ) {}

  /** A new account with a key that was made for this and is kept nowhere, filled by Friendbot. `ticks` are the ones signed for `contract`. */
  static async start(net: MochlosNetwork, ticks: Pick<Ticks, "latest" | "at">, contract?: string): Promise<Cheater> {
    const me = Keypair.random();
    const [trade] = await Promise.all([connectTrade(net, undefined, contract), friendbot(net, me.publicKey())]);
    return new Cheater(net, trade, me, ticks);
  }
  get address() {
    return this.me.publicKey();
  }

  /** Makes one attempt. `onSent` hears the hash before the ledger answers. Throws when testnet or the prices can't be reached. */
  async attempt(cheat: Cheat, onSent?: (hash: string) => void): Promise<Answer> {
    if (cheat === "leverage") {
      const order = { trader: this.address, ticker: "SPY", long: true, stake: 100_000_000n, leverage: 10_000, limit: 0n, rest: false, take: 0n, stop: 0n };
      return { cheat, call: "open", ...(await this.send("open", order, await this.reads("market", { ticker: "SPY" }), onSent)) };
    }
    // the prices come from a server of their own: when it is away, that is what is wrong, not testnet
    const now = await this.ticks.latest().catch(() => undefined);
    if (!now) throw new MochlosError(COULDNT);
    const pair = cheat === "old" ? await this.pair(now.at - OLD, now.at - OLDEST) : cheat === "one" ? await this.pair(now.at, now.at - 60, 20) : await this.pair(now.at, now.at - 60);
    const p = await somebodys(this.trade, now, pair.first.at, this.address);
    const [call, args] =
      cheat === "theirs"
        ? (["close", { id: p.id, share_bps: 10_000 }] as const)
        : (["liquidate", { id: p.id, ...(await this.prices(cheat, p, pair)), to: this.address }] as const);
    const got = await this.send(call, args, await this.reads("position", { id: p.id }), onSent);
    const target = await this.trade.position(p.id);
    return { cheat, call, ...got, target, untouched: target.state === TradeState.Open && target.owner === p.owner && target.stake === p.stake };
  }

  /** Two prices signed by all reporters, the newer one no later than `from`, at least `apart` seconds between them. */
  private async pair(from: number, to: number, apart: number = TRADE.tick): Promise<{ first: Tick; second: Tick }> {
    let second: Tick | undefined;
    for (let at = from; at >= to; at -= TRADE.tick) {
      if (second && second.at - at < apart) continue;
      if (second && second.at - at > 60) break;
      const t = await this.ticks.at(at).catch(() => undefined);
      if (!t || t.reports.length < 3) continue;
      if (second) return { first: t, second };
      second = t;
    }
    throw new MochlosError(COULDNT);
  }

  private async prices(cheat: Cheat, p: TradePosition, { first, second }: { first: Tick; second: Tick }) {
    if (cheat === "one") return { first: tickArg({ ...first, reports: first.reports.slice(0, 1) }), second: tickArg({ ...second, reports: second.reports.slice(0, 1) }) };
    if (cheat !== "forged" && cheat !== "split") return { first: tickArg(first), second: tickArg(second) };
    const [a, b] = await Promise.all([this.forge(p, first, cheat), this.forge(p, second, cheat)]);
    return { first: tickArg(a), second: tickArg(b) };
  }

  /** The reporters' names under a false price, signed over the very bytes the contract checks, with the wrong key. */
  private async forge(p: TradePosition, like: Tick, cheat: "split" | "forged"): Promise<Tick> {
    const prices = { [p.ticker]: cheat === "split" ? splitPrice(p, like) : crash(p) };
    const bytes = await this.trade.h.read<Uint8Array>("message", { at: BigInt(like.at), prices: new Map(Object.entries(prices)) });
    const sig = Array.from(this.me.sign(bytes), (x) => x.toString(16).padStart(2, "0")).join("");
    return { at: like.at, reports: like.reports.map(({ by }) => ({ by, prices, sig })) };
  }

  /** What an allowed read of the contract touches: its code, its own entry and, for a position, that one. */
  private async reads(name: string, args: object): Promise<rpc.Api.SimulateTransactionSuccessResponse> {
    const server = rpcServer(this.net), { contractId, client } = this.trade.h;
    const tx = new TransactionBuilder(await server.getAccount(this.address), { fee: BID, networkPassphrase: this.net.passphrase })
      .addOperation(new Contract(contractId).call(name, ...client.spec.funcArgsToScVals(name, args)))
      .setTimeout(60)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim)) throw new MochlosError("Testnet can't read the contract right now.", undefined, sim.error);
    return sim;
  }

  private async send(name: string, args: object, sim: rpc.Api.SimulateTransactionSuccessResponse, onSent?: (hash: string) => void): Promise<Pick<Answer, "hash" | "refused" | "why">> {
    const server = rpcServer(this.net), { contractId, client } = this.trade.h;
    const vals = client.spec.funcArgsToScVals(name, args);
    const data = sim.transactionData, { diskReadBytes } = data.build().resources;
    const tx = new TransactionBuilder(await server.getAccount(this.address), { fee: BID, networkPassphrase: this.net.passphrase })
      .addOperation(Operation.invokeContractFunction({ contract: contractId, function: name, args: vals, auth: [ownWord(contractId, name, vals)] }))
      .setSorobanData(new SorobanDataBuilder().setFootprint(data.getReadOnly(), []).setResources(WORK, diskReadBytes, 0).setResourceFee(OFFER).build())
      .setTimeout(60)
      .build();
    tx.sign(this.me);
    const { hash, got } = await sendOnce(server, tx, onSent);
    if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) return { hash, refused: false };
    const names = Object.fromEntries(client.spec.errorCases().map((e) => [e.value, String(e.name)]));
    return { hash, refused: true, why: reasonIn(got.diagnosticEventsXdr, names) };
  }
}

/** The invented ten-for-one split starts from this tick's actual consensus. */
export function splitPrice(p: Pick<TradePosition, "ticker" | "tolerance_bps">, tick: Tick): bigint {
  const quote = priceIn(tick, p.ticker, p.tolerance_bps);
  if (!quote) throw new MochlosError(COULDNT);
  return quote.price / 10n;
}

/** A price at which nothing of this position's stake would be left. */
export const crash = (p: Pick<TradePosition, "long" | "entry">) => (p.long ? p.entry / 2n : p.entry * 2n);

/** The stranger agrees to the call themselves: with their own account, and nobody else's. */
const ownWord = (contract: string, name: string, args: xdr.ScVal[]) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: new Contract(contract).address().toScAddress(), functionName: name, args }),
      ),
      subInvocations: [],
    }),
  });
