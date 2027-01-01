// Puts the drill on testnet: a second list of reporters whose three keys are test keys, and a second copy of the trade
// contract that listens to it. The code is the same; the prices are made up. Nothing here touches the real contracts, and
// nothing goes into deployments/testnet.json: the drill has deployments/perps-drill.json and keys of its own.
// The drill of the first version, up to 20x, is in deployments/trade-drill.json and its logs.
//   npx tsx drill/setup.ts <folder with both wasm files>          other code than before gets a new copy
//   npx tsx drill/setup.ts <folder with both wasm files> again    a fresh copy of the same code
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { Address, Contract, Keypair, Operation, rpc, TransactionBuilder, xdr, nativeToScVal } from "@stellar/stellar-sdk";
import { buyUsdc, friendbot, hasUsdcTrustline, keypairSigner, networkCost, payWith, rpcServer, sendOnce, TESTNET, tokenBalance, usdcAsset } from "@mochlos/sdk";
import { REPO } from "../src/env.js";

export const NAME = "drill, made-up price";
const KEYS = resolve(REPO, ".keeper/perps-drill.json");
const FILE = resolve(REPO, "deployments/perps-drill.json");
const LOG = resolve(REPO, "deployments/perps-drill-txs.jsonl");
/** The drill's reporters are called what they are. The real contract has five of them. */
export const REPORTERS = ["DRILL_A", "DRILL_B", "DRILL_C"] as const;
/** Forty small orders at once come from these four: ten is the most one account can have. */
export const CROWD = ["dan", "eve", "fay", "gus"] as const;
/** These send an order into every ledger while others want to get out. */
export const FLOOD = Array.from({ length: 24 }, (_, i) => `flood${i + 1}`);
const PEOPLE = ["admin", "lp", "ann", "ben", "cem", ...CROWD, ...REPORTERS] as const;

export function keys(also: string[] = []): Record<(typeof PEOPLE)[number], Keypair> & Record<string, Keypair> {
  const all = [...PEOPLE, ...also];
  mkdirSync(dirname(KEYS), { recursive: true });
  const secrets = (existsSync(KEYS) ? JSON.parse(readFileSync(KEYS, "utf8")) : {}) as Record<string, string>;
  const missing = all.filter((p) => !secrets[p]);
  if (missing.length) {
    for (const p of missing) secrets[p] = Keypair.random().secret();
    writeFileSync(KEYS, JSON.stringify(secrets) + "\n", { mode: 0o600 });
    chmodSync(KEYS, 0o600);
  }
  return Object.fromEntries(all.map((p) => [p, Keypair.fromSecret(secrets[p]!)])) as ReturnType<typeof keys>;
}
/** Accounts for the flood, with 30 XLM and 12 test USDC each. */
export async function floodAccounts(): Promise<Keypair[]> {
  const k = keys(FLOOD), all = FLOOD.map((f) => k[f]!), s = rpcServer(TESTNET), usdc = usdcAsset;
  if ((await fetch(`${TESTNET.horizonUrl}/accounts/${all.at(-1)!.publicKey()}`)).status !== 404) return all;
  await buyUsdc(TESTNET, keypairSigner(k.admin, TESTNET.passphrase), "800");
  const half = all.length / 2;
  // a transaction has room for twenty signatures
  for (const some of [all.slice(0, half), all.slice(half)]) {
    const b = new TransactionBuilder(await s.getAccount(k.admin.publicKey()), { fee: "10000", networkPassphrase: TESTNET.passphrase });
    for (const a of some) {
      b.addOperation(Operation.createAccount({ destination: a.publicKey(), startingBalance: "30" }));
      b.addOperation(Operation.changeTrust({ asset: usdc, source: a.publicKey() }));
      b.addOperation(Operation.payment({ destination: a.publicKey(), asset: usdc, amount: "12" }));
    }
    const tx = b.setTimeout(60).build();
    tx.sign(k.admin, ...some);
    const { hash, got } = await sendOnce(s, tx);
    if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`the flood's accounts failed: ${hash}`);
  }
  return all;
}
export const drill = (): Record<string, string> => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { name: NAME });
const note = (more: Record<string, string>) => writeFileSync(FILE, JSON.stringify({ ...drill(), ...more }, null, 2) + "\n");

/** What a transaction asked the network for and what it paid, as the ledger has it. */
export async function measure(label: string, hash: string) {
  const got = await rpcServer(TESTNET).getTransaction(hash);
  if (got.status === rpc.Api.GetTransactionStatus.NOT_FOUND) throw new Error(`${hash} isn't there`);
  const env = got.envelopeXdr, tx = env.type === "envelopeTypeTx" ? env.value.tx : undefined;
  const r = tx?.ext.type === "sorobanData" ? tx.ext.value.resources : undefined;
  const row = {
    label, hash, ledger: got.ledger, at: new Date(got.createdAt * 1000).toISOString(), ok: got.status === rpc.Api.GetTransactionStatus.SUCCESS,
    instructions: r?.instructions, read: r?.footprint.readOnly.length, write: r?.footprint.readWrite.length, readBytes: r?.diskReadBytes, writeBytes: r?.writeBytes,
    xlm: Number(got.resultXdr.feeCharged) / 1e7,
  };
  appendFileSync(LOG, JSON.stringify(row) + "\n");
  return row;
}

async function send(label: string, who: Keypair, op: xdr.Operation) {
  const s = rpcServer(TESTNET);
  const tx = new TransactionBuilder(await s.getAccount(who.publicKey()), { fee: "10000", networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(60).build();
  const sim = await s.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`${label}: ${sim.error}`);
  const { hash, got } = await sendOnce(s, payWith(who, tx, sim, Number(networkCost(BigInt(sim.minResourceFee)).max)));
  if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`${label} failed: ${hash}`);
  const m = await measure(label, hash);
  console.log(label, hash, `${m.xlm} XLM`);
  return got.returnValue!;
}
const created = (v: xdr.ScVal) => Address.fromScVal(v).toString();
const wasmOf = async (id: string) => {
  const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(id).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent }));
  const v = (await rpcServer(TESTNET).getLedgerEntries(key)).entries[0]!.val as unknown as { value: { val: { value: { executable: { value: { value: Uint8Array } } } } } };
  return Buffer.from(v.value.val.value.executable.value.value);
};

if (/setup\.(ts|js)$/.test(process.argv[1] ?? "")) {
  const wasm = readFileSync(resolve(process.argv[2]!, "mochlos_trade.wasm")), hash = createHash("sha256").update(wasm).digest();
  const k = keys(), me = k.admin.publicKey();
  for (const p of ["admin", "lp", "ann", "ben", "cem", ...CROWD] as const) if ((await fetch(`${TESTNET.horizonUrl}/accounts/${k[p].publicKey()}`)).status === 404) await friendbot(TESTNET, k[p].publicKey());
  for (const [p, xlm] of [["lp", "3000"], ["ann", "300"], ["ben", "300"], ["cem", "300"], ...CROWD.map((p) => [p, "100"] as const)] as const)
    if (!(await hasUsdcTrustline(TESTNET, k[p].publicKey())) || (p === "lp" && (await tokenBalance(TESTNET, TESTNET.d.token_USDC, k.lp.publicKey())) < 17_000_000_000n)) console.log(p, "buys test USDC", (await buyUsdc(TESTNET, keypairSigner(k[p], TESTNET.passphrase), xlm)).hash);
  if (!drill().feed) {
    const args = [
      new Address(me).toScVal(),
      xdr.ScVal.scvVec(REPORTERS.map((r) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(r), xdr.ScVal.scvBytes(k[r].rawPublicKey())]))),
    ];
    const list = readFileSync(resolve(process.argv[2]!, "mochlos_reporters.wasm"));
    await send(`upload the list of reporters' code (${NAME})`, k.admin, Operation.uploadContractWasm({ wasm: list }));
    note({ feed: created(await send(`deploy the list of reporters (${NAME})`, k.admin, Operation.createCustomContract({ address: new Address(me), wasmHash: createHash("sha256").update(list).digest(), constructorArgs: args }))) });
  }
  const same = drill().wasm === hash.toString("hex");
  if (!same || process.argv[3] === "again") {
    if (!same) await send(`upload the trade contract's code (${NAME})`, k.admin, Operation.uploadContractWasm({ wasm }));
    const trade = created(
      await send(`deploy the trade contract (${NAME})`, k.admin, Operation.createCustomContract({ address: new Address(me), wasmHash: hash, constructorArgs: [new Address(me).toScVal(), new Address(TESTNET.d.token_USDC).toScVal(), new Address(drill().feed!).toScVal()] })),
    );
    if (!(await wasmOf(trade)).equals(hash)) throw new Error("testnet has other code there");
    note({ trade, wasm: hash.toString("hex") });
    const market = (ticker: string) =>
      xdr.ScVal.scvMap(
        Object.entries({ largest_bps: 5_000, max_leverage: 5_000, net_bps: 10_000, spread_bps: 0, ticker, tolerance_bps: 30, total_bps: 20_000 }).map(
          ([key, v]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val: typeof v === "string" ? xdr.ScVal.scvSymbol(v) : nativeToScVal(v, { type: "u32" }) }),
        ),
      );
    for (const t of ["SPY", "QQQ"]) await send(`set_market ${t} (${NAME})`, k.admin, new Contract(trade).call("set_market", market(t)));
  }
  console.log(drill());
}
