/**
 * Pays testnet storage rent for the live contracts from outside. No redeploy, no admin key: anyone can extend an entry.
 *
 * Every call to a fund, the desk, the notes or the adapter tops its contract up to 31 days, so after a few quiet days
 * the next caller owes that rent in one transaction. When testnet rent spikes, that can pass the 429 XLM a transaction
 * may carry, and the call fails. The stress replay and the lens never extend themselves and simply run out. This
 * moves both problems past January, in steps that each stay under 400 XLM.
 *
 *   pnpm extend:storage          expiry dates and today's cost, sends nothing
 *   pnpm extend:storage --send   pays it, in the order printed; add --max-price 200 to stop above that price
 *
 * The payers are throwaway accounts funded by friendbot, three at most. Their keys stay in .keeper/ (gitignored).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Address, Keypair, Operation, rpc, SorobanDataBuilder, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { friendbot, funds, rpcServer, TESTNET } from "@mochlos/sdk";
import { REPO } from "./env.js";

const DAY = 17_280; // ledgers of 5 s
const STEP_MAX = 400; // XLM one transaction may pay
const HEADROOM = 1.15; // the price can move before the ledger closes; what is not used comes back
const MAX_PAYERS = 3;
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

const REPLAY = new Date("2027-01-31T00:00:00Z");
/** 31 days more than Jan 24: until then no call finds less than its 31 days and none pays a top-up. */
const LIVE = new Date("2027-02-24T12:00:00Z");

interface Entry {
  name: string;
  until: Date;
  key: xdr.LedgerKey;
}
const instanceKey = (id: string) =>
  xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(id).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent }));
const codeKey = (hash: Buffer) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash }));

async function entry(key: xdr.LedgerKey) {
  const res = await server.getLedgerEntries(key);
  const e = res.entries[0];
  if (!e?.liveUntilLedgerSeq) throw new Error("testnet returned no expiry for this entry");
  return { e, until: e.liveUntilLedgerSeq, now: res.latestLedger };
}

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

async function simulate(key: xdr.LedgerKey, extendTo: number, source: string) {
  const build = async (data: xdr.SorobanTransactionData, fee: string) =>
    new TransactionBuilder(await server.getAccount(source), { fee, networkPassphrase: TESTNET.passphrase }).addOperation(Operation.extendFootprintTtl({ extendTo })).setSorobanData(data).setTimeout(60).build();
  const sim = await server.simulateTransaction(await build(new SorobanDataBuilder().setReadOnly([key]).build(), "100"));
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

// ---- the plan: the two that run out first, then the ones that top themselves up. A shared code entry is listed once.
const contracts: [string, string, Date][] = [
  ["stress", d.stress, REPLAY],
  ["lens", d.lens, REPLAY],
  // tokens top themselves up when used, but only by a week
  ["BTC token", d.token_BTC, REPLAY],
  ["ETH token", d.token_ETH, REPLAY],
  ["GOLD token", d.token_GOLD, REPLAY],
  ...funds(TESTNET).filter((f) => f.version === 2).map((f): [string, string, Date] => [`fund ${f.symbol}`, f.id, LIVE]),
  ["desk", d.v2_desk, LIVE],
  ["notes", d.notes, LIVE],
  ["adapter", d.v2_adapter, LIVE],
];
const plan: Entry[] = [];
const seen = new Set<string>();
for (const [name, id, until] of contracts) {
  const key = instanceKey(id);
  const { e } = await entry(key);
  const v = e.val as unknown as { contractData: { val: { instance: { executable: { wasmHash?: { value: Uint8Array } } } } } };
  const wasm = v.contractData.val.instance.executable.wasmHash?.value; // a Stellar asset contract has none
  const hex = wasm && Buffer.from(wasm).toString("hex");
  if (wasm && hex && !seen.has(hex)) {
    plan.push({ name: `${name.startsWith("fund ") ? "funds" : name} code`, until, key: codeKey(Buffer.from(wasm)) });
    seen.add(hex);
  }
  plan.push({ name: `${name} instance`, until, key });
}

const goalOf = (e: Entry, now: number) => now + Math.ceil((e.until.getTime() - Date.now()) / 5000);
console.log(`a new 1 KB entry costs ${(await price()).toFixed(2)} XLM for 30 days`);
let total = 0;
for (const x of plan) {
  const { until, now } = await entry(x.key);
  const goal = goalOf(x, now);
  const cost = goal > until ? (await simulate(x.key, goal - now, d.admin)).cost : 0;
  total += cost;
  console.log(`${x.name.padEnd(22)} runs out ${day(until, now)}  ${goal > until ? `to ${day(goal, now)}: ${cost.toFixed(2)} XLM` : "far enough"}`);
}
console.log(`${total.toFixed(2)} XLM in all`);
if (!send) {
  console.log("Nothing sent. Add --send to pay it.");
  process.exit(0);
}

for (const x of plan) {
  let spent = 0;
  for (;;) {
    const { until, now } = await entry(x.key);
    const missing = goalOf(x, now) - until;
    if (missing < 720) break; // within an hour
    const p = await price();
    if (p > maxPrice) throw new Error(`a new 1 KB entry now costs ${p.toFixed(1)} XLM for 30 days, over ${maxPrice}; stopped before ${x.name}`);
    const all = await simulate(x.key, until - now + missing, d.admin);
    const step = all.cost * HEADROOM <= STEP_MAX ? missing : Math.floor((missing * STEP_MAX * 0.95) / HEADROOM / all.cost);
    const from = await payer(STEP_MAX);
    const s = await simulate(x.key, until - now + step, from.publicKey());
    if (s.cost * HEADROOM > STEP_MAX) continue; // the price rose in between: size the step again
    const before = await spare(from.publicKey());
    const tx = await s.tx();
    tx.sign(from);
    const sent = await server.sendTransaction(tx);
    if (sent.status === "TRY_AGAIN_LATER") {
      await wait(5000);
      continue;
    }
    if (sent.status !== "PENDING") throw new Error(`${x.name}: testnet refused ${sent.hash}: ${sent.status}`);
    const res = await server.pollTransaction(sent.hash, { attempts: 60, sleepStrategy: () => 1000 });
    if (res.status !== "SUCCESS") throw new Error(`${x.name}: ${sent.hash} ended ${res.status}`);
    const paid = before - (await spare(from.publicKey()));
    spent += paid;
    const at = new Date().toISOString();
    appendFileSync(LOG, JSON.stringify({ entry: x.name, hash: sent.hash, days: +(step / DAY).toFixed(2), xlm: +paid.toFixed(4), at }) + "\n");
    appendFileSync(TXS, JSON.stringify({ label: `storage: ${x.name}, ${(step / DAY).toFixed(1)} days more`, hash: sent.hash, at }) + "\n");
    console.log(`${x.name}: +${(step / DAY).toFixed(1)} days, paid ${paid.toFixed(2)} XLM  ${sent.hash}`);
  }
  const { until, now } = await entry(x.key);
  console.log(`${x.name.padEnd(22)} done: runs out ${day(until, now)} UTC, ${spent.toFixed(2)} XLM`);
}
