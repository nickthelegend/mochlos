/**
 * Pays testnet storage rent ahead, from outside. No redeploy, no admin key: anyone can extend an entry.
 *
 * Every call tops the storage it uses up again (to 31 days for our contracts), so after a quiet spell the next caller owes
 * that rent, and an entry nobody uses runs out. This pays it up front, by default for as long as the network allows:
 * 180 days. Worth doing while storage is cheap; on Dec 22 2026 the price moved between 0.2 and 190 XLM per KB in one day.
 *
 * What it covers: our contracts, their code, every note, and Blend's pools and backstop with the tokens they hold. The list is
 * read from the ledger: every entry that a transaction in deployments/testnet-txs.jsonl has touched. Entries of the throwaway
 * accounts that sent those transactions are left alone.
 *
 *   pnpm extend:storage          when each part runs out and today's cost, sends nothing
 *   pnpm extend:storage --send   pays it; --days 60 for a shorter time, --max-price 200 to stop above that price
 *
 * The payers are throwaway accounts funded by friendbot, three at most. Their keys stay in .keeper/ (gitignored).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Address, Keypair, nativeToScVal, Operation, rpc, scValToNative, SorobanDataBuilder, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { friendbot, Notes, notesContractOf, notesContracts, rpcServer, SECOND_NOTES_FROM, TESTNET } from "@mochlos/sdk";
import { REPO } from "./env.js";

const DAY = 17_280; // ledgers of 5 s
const STEP_MAX = 400; // XLM one transaction may pay
const HEADROOM = 1.15; // the price can move before the ledger closes; what is not used comes back
const MAX_PAYERS = 3;
const BATCH = 40; // entries in one transaction
const KEYS = resolve(REPO, ".keeper/extend-storage.secret");
const LOG = resolve(REPO, "deployments/extend-storage.jsonl");
const TXS = resolve(REPO, "deployments/testnet-txs.jsonl");

const send = process.argv.includes("--send");
/** XLM for a new 1 KB entry for 30 days. No limit unless the person paying sets one. */
const maxPrice = process.argv.includes("--max-price") ? Number(process.argv[process.argv.indexOf("--max-price") + 1]) : Infinity;
if (Number.isNaN(maxPrice)) throw new Error("--max-price needs a number of XLM");
const server = rpcServer(TESTNET);
const d = TESTNET.d;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const day = (ledger: number, now: number) => new Date(Date.now() + (ledger - now) * 5000).toISOString().slice(0, 16).replace("T", " ");

/** 180 days, less one ledger: the longest the network lets an entry live. */
const LONGEST = 3_110_399;
const asked = process.argv.includes("--days") ? Number(process.argv[process.argv.indexOf("--days") + 1]) : Infinity;
if (!(asked > 0)) throw new Error("--days needs a number of days");
const goal = Math.min(LONGEST, Math.ceil(asked * DAY));

const instanceKey = (id: string) =>
  xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(id).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent }));
const codeKey = (hash: Buffer) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash }));
const noteKey = (id: bigint) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({ contract: new Address(notesContractOf(TESTNET, id)).toScAddress(), key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Note"), nativeToScVal(id, { type: "u64" })]), durability: xdr.ContractDataDurability.persistent }),
  );

/** When each of these runs out. Entries the ledger does not have are left out. */
async function lives(keys: xdr.LedgerKey[]) {
  const out: { key: xdr.LedgerKey; until: number; val: xdr.LedgerEntryData }[] = [];
  let now = 0;
  for (let i = 0; i < keys.length; i += 150) {
    const res = await server.getLedgerEntries(...keys.slice(i, i + 150));
    now = res.latestLedger;
    for (const e of res.entries) if (e.liveUntilLedgerSeq) out.push({ key: e.key, until: e.liveUntilLedgerSeq, val: e.val });
  }
  return { now, entries: out };
}

/** Every storage key our recorded transactions have read or written. */
async function touched(): Promise<Map<string, xdr.LedgerKey>> {
  const hashes = [...new Set(readFileSync(TXS, "utf8").split("\n").filter(Boolean).map((l) => (JSON.parse(l) as { hash: string }).hash))];
  const keys = new Map<string, xdr.LedgerKey>();
  const one = async (hash: string) => {
    for (let i = 0; ; i++) {
      const r = await fetch(`${TESTNET.horizonUrl}/transactions/${hash}`).catch(() => undefined);
      if (r?.ok) {
        const e = xdr.TransactionEnvelope.fromXDR(((await r.json()) as { envelope_xdr: string }).envelope_xdr, "base64") as unknown as Envelope;
        const f = (e.feeBump?.tx.innerTx.v1 ?? e.v1)?.tx.ext.sorobanData?.resources.footprint;
        for (const k of [...(f?.readOnly ?? []), ...(f?.readWrite ?? [])]) keys.set(k.toXDR("base64"), k);
        return;
      }
      if (i === 5) throw new Error(`Horizon does not answer for ${hash}`);
      await wait(1500 * (i + 1));
    }
  };
  await Promise.all(Array.from({ length: 8 }, async () => { while (hashes.length) await one(hashes.pop()!); }));
  return keys;
}
interface Inner {
  tx: { ext: { sorobanData?: { resources: { footprint: { readOnly: xdr.LedgerKey[]; readWrite: xdr.LedgerKey[] } } } } };
}
interface Envelope {
  v1?: Inner;
  feeBump?: { tx: { innerTx: { v1: Inner } } };
}
type DataKey = { type: string; contractData?: { contract: xdr.ScAddress; key: xdr.ScVal; durability: unknown } };

/** XLM for a new 1 KB entry for 30 days: the network's own rent formula on its live settings. */
async function price(): Promise<number> {
  const id = xdr.ConfigSettingId as unknown as Record<string, unknown>;
  const setting = (name: string) => xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: id[name] as never }));
  const res = await server.getLedgerEntries(setting("configSettingContractLedgerCostV0"), setting("configSettingStateArchival"), setting("configSettingLiveSorobanStateSizeWindow"));
  const f: Record<string, unknown> = {};
  const walk = (o: unknown): void => {
    if (!o || typeof o !== "object") return;
    for (const [k, v] of Object.entries(o)) {
      if (Array.isArray(v) || typeof v === "bigint" || typeof v === "number") f[k] = v;
      if (typeof v === "object") walk(v);
    }
  };
  res.entries.forEach((e) => walk(e.val));
  const num = (re: RegExp) => Number(Object.entries(f).find(([k, v]) => re.test(k) && !Array.isArray(v))?.[1]);
  const w = (Object.entries(f).find(([k, v]) => /window/i.test(k) && Array.isArray(v))?.[1] as bigint[]).map(Number);
  const size = w.reduce((a, b) => a + b, 0) / w.length;
  const low = num(/rentFee1.*Low/i);
  const span = num(/rentFee1.*High/i) - low;
  const target = num(/sorobanStateTargetSizeBytes/i);
  const rate = size < target ? Math.max(1000, low + (span * size) / target) : low + span + (num(/sorobanStateRentFeeGrowthFactor/i) * span * (size - target)) / target;
  const xlm = (rate * 30 * DAY) / num(/persistentRentRateDenominator/i) / 1e7;
  if (!Number.isFinite(xlm)) throw new Error(`could not read the rent price from the network settings: ${Object.keys(f).join(", ")}`);
  return xlm;
}

async function simulate(keys: xdr.LedgerKey[], extendTo: number, source: string) {
  const build = async (data: xdr.SorobanTransactionData, fee: string) =>
    new TransactionBuilder(await server.getAccount(source), { fee, networkPassphrase: TESTNET.passphrase }).addOperation(Operation.extendFootprintTtl({ extendTo })).setSorobanData(data).setTimeout(60).build();
  const sim = await server.simulateTransaction(await build(new SorobanDataBuilder().setReadOnly(keys).build(), "100"));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`simulation failed: ${sim.error}`);
  return {
    cost: Number(sim.minResourceFee) / 1e7,
    tx: () => build(sim.transactionData.setResourceFee(String(Math.ceil(Number(sim.minResourceFee) * HEADROOM))).build(), "1000"),
  };
}

async function spare(pk: string) {
  const res = await server.getLedgerEntries(xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(pk).xdrAccountId() })));
  const v = res.entries[0]?.val as unknown as { account?: { balance: bigint } } | undefined;
  return v?.account ? Number(v.account.balance) / 1e7 - 5 : 0;
}

/** A payer with at least `need` XLM: one we have, or a new one from friendbot. */
async function payer(need: number): Promise<Keypair> {
  const all = existsSync(KEYS) ? readFileSync(KEYS, "utf8").split("\n").filter(Boolean).map((s) => Keypair.fromSecret(s)) : [];
  for (const k of all) if ((await spare(k.publicKey())) >= need) return k;
  if (all.length >= MAX_PAYERS) throw new Error(`all ${MAX_PAYERS} payers are spent; stopped here`);
  const k = Keypair.random();
  mkdirSync(resolve(REPO, ".keeper"), { recursive: true });
  if (!existsSync(KEYS)) writeFileSync(KEYS, "", { mode: 0o600 });
  appendFileSync(KEYS, k.secret() + "\n");
  await friendbot(TESTNET, k.publicKey());
  for (let i = 0; i < 15 && (await spare(k.publicKey())) < need; i++) await wait(1000);
  console.log(`payer ${all.length + 1} of ${MAX_PAYERS}: ${k.publicKey()}`);
  return k;
}

// ---- the plan: one group per contract, and one for all the code
const nameOf = new Map(Object.entries(d as Record<string, string>).filter(([, v]) => /^C[A-Z2-7]{55}$/.test(v)).map(([k, v]) => [v, k]));
const ours = new Set(Object.values(d as Record<string, string>).filter((v) => /^[CG][A-Z2-7]{55}$/.test(v)));
const everything = await touched();
for (const id of nameOf.keys()) {
  const k = instanceKey(id);
  everything.set(k.toXDR("base64"), k);
}
for (const contract of notesContracts(TESTNET)) {
  const next = await (await Notes.connect(TESTNET, undefined, contract)).nextId();
  for (let id = next > SECOND_NOTES_FROM ? SECOND_NOTES_FROM : 1n; id < next; id++) {
    const k = noteKey(id);
    everything.set(k.toXDR("base64"), k);
  }
}

const groups = new Map<string, xdr.LedgerKey[]>();
for (const k of everything.values()) {
  const c = (k as unknown as DataKey).contractData;
  const name = c && nameOf.get(Address.fromScAddress(c.contract).toString());
  if (!c || !name || !/persistent/i.test(JSON.stringify(c.durability))) continue;
  // somebody's own balance or note list, unless it is one of our accounts or contracts
  const people = String(JSON.stringify(scValToNative(c.key), (_, v) => (typeof v === "bigint" ? String(v) : v))).match(/[CG][A-Z2-7]{55}/g) ?? [];
  if (people.every((a) => ours.has(a))) groups.set(name, [...(groups.get(name) ?? []), k]);
}
const code = new Map<string, xdr.LedgerKey>();
for (const { val } of (await lives([...nameOf.keys()].map(instanceKey))).entries) {
  const v = val as unknown as { contractData: { val: { instance: { executable: { wasmHash?: { value: Uint8Array } } } } } };
  const hash = v.contractData.val.instance.executable.wasmHash?.value; // a Stellar asset contract has none
  if (hash) code.set(Buffer.from(hash).toString("hex"), codeKey(Buffer.from(hash)));
}
groups.set("contract code", [...code.values()]);

/** The ones that gain at least a day, soonest first. */
async function due(keys: xdr.LedgerKey[]) {
  const { now, entries } = await lives(keys);
  return { now, first: Math.min(...entries.map((e) => e.until)), found: entries.length, keys: entries.filter((e) => e.until < now + goal - DAY).sort((a, b) => a.until - b.until) };
}

console.log(`a new 1 KB entry costs ${(await price()).toFixed(2)} XLM for 30 days`);
let total = 0;
for (const [name, keys] of groups) {
  const x = await due(keys);
  let cost = 0;
  for (let i = 0; i < x.keys.length; i += BATCH) cost += (await simulate(x.keys.slice(i, i + BATCH).map((e) => e.key), goal, d.admin)).cost;
  total += cost;
  console.log(`${name.padEnd(16)} ${String(x.found).padStart(3)} entries, the first runs out ${day(x.first, x.now)}  ${x.keys.length ? `${x.keys.length} to ${day(x.now + goal, x.now)}: ${cost.toFixed(2)} XLM` : "far enough"}`);
}
console.log(`${total.toFixed(2)} XLM in all`);
if (!send) {
  console.log("Nothing sent. Add --send to pay it.");
  process.exit(0);
}

/** One transaction for these entries, split when it would cost more than one may carry. */
async function pay(name: string, keys: xdr.LedgerKey[]): Promise<number> {
  for (;;) {
    const p = await price();
    if (p > maxPrice) throw new Error(`a new 1 KB entry now costs ${p.toFixed(1)} XLM for 30 days, over ${maxPrice}; stopped before ${name}`);
    const x = await due(keys);
    if (!x.keys.length) return 0;
    const all = x.keys.map((e) => e.key);
    const from = await payer(STEP_MAX);
    let to = goal;
    let s = await simulate(all, to, from.publicKey());
    if (s.cost * HEADROOM > STEP_MAX) {
      if (all.length > 1) return (await pay(name, all.slice(0, all.length >> 1))) + (await pay(name, all.slice(all.length >> 1)));
      const left = x.first - x.now;
      to = left + Math.floor(((goal - left) * STEP_MAX * 0.95) / HEADROOM / s.cost);
      s = await simulate(all, to, from.publicKey());
      if (s.cost * HEADROOM > STEP_MAX) continue; // the price rose in between: size the step again
    }
    const before = await spare(from.publicKey());
    const tx = await s.tx();
    tx.sign(from);
    const sent = await server.sendTransaction(tx);
    if (sent.status === "TRY_AGAIN_LATER") {
      await wait(5000);
      continue;
    }
    if (sent.status !== "PENDING") throw new Error(`${name}: testnet refused ${sent.hash}: ${sent.status}`);
    const res = await server.pollTransaction(sent.hash, { attempts: 60, sleepStrategy: () => 1000 });
    if (res.status !== "SUCCESS") throw new Error(`${name}: ${sent.hash} ended ${res.status}`);
    const paid = before - (await spare(from.publicKey()));
    const until = day(res.ledger + to, res.ledger);
    const at = new Date().toISOString();
    appendFileSync(LOG, JSON.stringify({ entry: name, entries: all.length, hash: sent.hash, until, xlm: +paid.toFixed(4), at }) + "\n");
    appendFileSync(TXS, JSON.stringify({ label: `storage: ${name}, ${all.length} ${all.length === 1 ? "entry" : "entries"} to ${until.slice(0, 10)}`, hash: sent.hash, at }) + "\n");
    console.log(`${name}: ${all.length} to ${until}, paid ${paid.toFixed(2)} XLM  ${sent.hash}`);
    if (to === goal) return paid;
  }
}

let spent = 0;
for (const [name, keys] of groups) for (let i = 0; i < keys.length; i += BATCH) spent += await pay(name, keys.slice(i, i + BATCH));
const end = await due([...groups.values()].flat());
console.log(`${spent.toFixed(2)} XLM paid. ${end.found} entries, the first runs out ${day(end.first, end.now)} UTC`);
