/**
 * Proves that the contracts on testnet are this source: builds the source and compares the sha256 of every file with what
 * the ledger holds. Blend's contracts are compared with the hashes Blend publishes. Sends nothing, needs no key.
 *
 * The bytes depend on the compiler, so it only builds with the Rust and the Stellar CLI that the deployed files name in their
 * own metadata. Without them it says that nothing was compared. The three funds of the first version, their desk, their
 * adapter, the first notes contract and both Trades with one pool are built from the commits they were deployed from.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { arch, platform } from "node:os";
import { resolve } from "node:path";
import { rpc } from "@stellar/stellar-sdk";
import { TESTNET } from "@mochlos/sdk";
import { REPO } from "./env.js";

/** The last commit before the second version changed the contracts. */
const FIRST = "91921b2";
/** The first Trade: up to 20x and 12 markets. Its source did not change until the second version. */
const TRADE_V1 = "50aff1d";
/** Trade with 40 markets and one pool for all of them: the last commit before every market got its own. */
const TRADE_V2 = "9dce7e4";
const d = TESTNET.d as unknown as Record<string, string>;
const NOW: [name: string, id: string, file: string][] = [
  ...["XLM3L", "BTC3L", "ETH3L", "XLM2S", "BTC2S", "GOLD2L"].map((k): [string, string, string] => [`fund ${k}`, d[`v2_fund_${k}`], "mochlos_fund"]),
  ...["SPY3L", "QQQ3L", "NVDA3L", "QQQ2S"].map((k): [string, string, string] => [`fund ${k}`, d[`stock_fund_${k}`], "mochlos_fund"]),
  ["stock swap desk", d.stock_desk, "mochlos_desk"],
  ["stock pool adapter", d.stock_adapter, "mochlos_oracle_adapter"],
  ["stock feed", d.stockFeed, "mochlos_stock_feed"],
  ["notes and vault", d.notes, "mochlos_notes"],
  ...(d.trade_pools ? [["trade, many pools", d.trade_pools, "mochlos_trade"] as [string, string, string]] : []),
  ["trade's reporters", d.reporters, "mochlos_reporters"],
  ["swap desk", d.v2_desk, "mochlos_desk"],
  ["stress replay", d.stress, "mochlos_stress"],
  ["batch reader", d.lens, "mochlos_lens"],
  ["Reflector adapter", d.v2_adapter, "mochlos_oracle_adapter"],
];
const THEN: typeof NOW = [
  ...["XLM3L", "XLM2S", "GOLD2L"].map((k): [string, string, string] => [`first fund ${k}`, d[`fund_${k}`], "mochlos_fund"]),
  ["first swap desk", d.desk, "mochlos_desk"],
  ["first adapter", d.oracleAdapter, "mochlos_oracle_adapter"],
  // from Dec 17 to Dec 23; its source did not change in that time
  ...(d.notes_old ? [["first notes and vault", d.notes_old, "mochlos_notes"] as [string, string, string]] : []),
];
const TRADE_FIRST: typeof NOW = [["first trade", d.trade_v1, "mochlos_trade"]];
const TRADE_ONE: typeof NOW = [["trade, one pool", d.trade, "mochlos_trade"]];
const BLEND: typeof NOW = [
  ["Blend stock pool", d.stock_pool, "lendingPoolV2"],
  ["Blend pool", d.v2_pool, "lendingPoolV2"],
  ["first Blend pool", d.pool, "lendingPoolV2"],
  ["Blend backstop", d.backstop, "backstopV2"],
  ["Blend pool factory", d.poolFactory, "poolFactoryV2"],
  ["Blend emitter", d.emitter, "emitter"],
  ["Blend comet", d.comet, "comet"],
];

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const server = new rpc.Server(TESTNET.rpcUrl);
let wrong = 0;
let same = 0;
const compare = (name: string, id: string, theirs: string, mine: string | undefined) => {
  const ok = theirs === mine;
  if (ok) same++;
  else wrong++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name.padEnd(21)} ${id}  ${ok ? theirs.slice(0, 16) : `on testnet ${theirs.slice(0, 16)}, from the source ${mine?.slice(0, 16) ?? "nothing"}`}`);
};

const deployed = new Map<string, Buffer>();
await Promise.all([...NOW, ...THEN, ...TRADE_FIRST, ...TRADE_ONE, ...BLEND].map(async ([, id]) => deployed.set(id, Buffer.from(await server.getContractWasmByContractId(id)))));

const published = new Map(readFileSync(resolve(REPO, "contracts/vendor/blend/SHA256SUMS"), "utf8").trim().split("\n").map((l) => [l.split(/\s+/)[1].replace(".wasm", ""), l.split(/\s+/)[0]]));
for (const [name, id, file] of BLEND) compare(name, id, sha(deployed.get(id)!), published.get(file));

/** What the deployed files say they were built with. */
const says = (key: string) => [...new Set([...NOW, ...THEN, ...TRADE_FIRST, ...TRADE_ONE].map(([, id]) => deployed.get(id)!.toString("latin1").match(new RegExp(`${key}[^0-9]*([0-9.]+)`))?.[1]))].join(" and ");
const [rust, cli] = [says("rsver"), says("cliver")];
const run = (cmd: string, args: string[], cwd = REPO, env = {}) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env }, maxBuffer: 1 << 26 });
const tried = (cmd: string, args: string[]) => {
  try {
    return run(cmd, args);
  } catch {
    return "";
  }
};
const here = tried("rustc", ["--version"]).match(/[\d.]+/)?.[0];
const env = here !== rust && tried("rustup", ["toolchain", "list"]).includes(`${rust}-`) ? { RUSTUP_TOOLCHAIN: rust } : {};
const cliHere = tried("stellar", ["--version"]).match(/^stellar (\S+)/m)?.[1];
const need = [
  here !== rust && !("RUSTUP_TOOLCHAIN" in env) && `Rust ${rust}: rustup toolchain install ${rust} --profile minimal --target wasm32v1-none`,
  cliHere !== cli && `Stellar CLI ${cli}: https://github.com/stellar/stellar-cli/releases/tag/v${cli}`,
].filter(Boolean);

if (need.length) {
  console.log(`\nNOT COMPARED: our own ${NOW.length + THEN.length + TRADE_FIRST.length + TRADE_ONE.length} contracts with this source. The same bytes need the same tools. Missing here:\n  ${need.join("\n  ")}`);
} else {
  const out = resolve(REPO, "target/verify");
  /** One build of a contracts folder, in a target folder of its own so that nothing it leaves is deployed by mistake. */
  const build = (contracts: string, name: string) => {
    const to = resolve(out, name);
    rmSync(to, { recursive: true, force: true });
    mkdirSync(to, { recursive: true });
    try {
      run("stellar", ["contract", "build", "--locked", "--out-dir", to], contracts, { ...env, CARGO_TARGET_DIR: resolve(out, `target-${name}`) });
    } catch (e) {
      console.error(String((e as { stderr?: string }).stderr ?? e).split("\n").slice(-30).join("\n"));
      console.error(`FAIL: the contracts did not build with Rust ${rust}`);
      process.exit(1);
    }
    return (file: string) => (existsSync(resolve(to, `${file}.wasm`)) ? sha(readFileSync(resolve(to, `${file}.wasm`))) : undefined);
  };
  const now = build(resolve(REPO, "contracts"), "now");
  for (const [name, id, file] of NOW) compare(name, id, sha(deployed.get(id)!), now(file));
  for (const [commit, label, list] of [[FIRST, "first", THEN], [TRADE_V1, "trade-first", TRADE_FIRST], [TRADE_V2, "trade-one", TRADE_ONE]] as const) {
    if (tried("git", ["cat-file", "-t", commit]).trim() !== "commit") {
      console.log(`\nNOT COMPARED: ${list.map(([name]) => name).join(", ")}. This copy has no history; the source is commit ${commit}.`);
      continue;
    }
    const src = resolve(out, `source-${label}`);
    rmSync(src, { recursive: true, force: true });
    mkdirSync(src, { recursive: true });
    run("git", ["archive", "-o", resolve(src, "contracts.tar"), commit, "contracts"]);
    run("tar", ["-xf", "contracts.tar"], src);
    const then = build(resolve(src, "contracts"), label);
    for (const [name, id, file] of list) compare(name, id, sha(deployed.get(id)!), then(file));
  }
}
console.log(`\n${same} deployed contracts are the published files or this source, byte for byte. Rust ${here ?? "none"}, Stellar CLI ${cliHere ?? "none"}, ${platform()} ${arch()}.`);
if (wrong) {
  console.log(`${wrong} differ. We ran this on macOS (arm64); another kind of machine may build other bytes.`);
  process.exit(1);
}
