#!/usr/bin/env node
/**
 * One command: installs what is missing, builds what changed, then serves the web app and the
 * agent API on one port. Everything on chain is already live on Stellar testnet.
 *   pnpm start            http://localhost:5190 (or the next free port)
 *   pnpm start --fresh    rebuild even if nothing changed
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (Number(process.versions.node.split(".")[0]) < 22) {
  console.error(`Mochlos needs Node 22 or newer. This is ${process.version}.`);
  process.exit(1);
}

const pnpm = (...args) => {
  const viaNode = process.env.npm_execpath?.includes("pnpm") && /\.c?js$/.test(process.env.npm_execpath);
  const r = viaNode ? spawnSync(process.execPath, [process.env.npm_execpath, ...args], { cwd: root, stdio: "inherit" }) : spawnSync("pnpm", args, { cwd: root, stdio: "inherit" });
  if (r.error) {
    console.error("pnpm is not installed. Run: corepack enable");
    process.exit(1);
  }
  if (r.status !== 0) process.exit(r.status ?? 1);
};

const SKIP = new Set(["node_modules", "dist", "test"]);
function newest(path) {
  if (!existsSync(path)) return 0;
  const s = statSync(path);
  if (!s.isDirectory()) return s.mtimeMs;
  return Math.max(0, ...readdirSync(path).filter((n) => !SKIP.has(n)).map((n) => newest(join(path, n))));
}

if (!existsSync(join(root, "node_modules/.modules.yaml"))) {
  console.log("Installing packages (first run only)…");
  pnpm("install", "--frozen-lockfile");
}
const built = join(root, "apps/web/dist/index.html");
const sources = ["apps/web", "packages/sdk", "deployments"].map((p) => newest(join(root, p)));
if (process.argv.includes("--fresh") || !existsSync(built) || Math.max(...sources) > statSync(built).mtimeMs) {
  console.log("Building the web app…");
  pnpm("run", "build");
}

const tsx = pathToFileURL(createRequire(join(root, "package.json")).resolve("tsx")).href;
const child = spawn(process.execPath, ["--import", tsx, "src/server.ts"], { cwd: join(root, "packages/keeper"), stdio: "inherit" });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code) => process.exit(code ?? 0));
