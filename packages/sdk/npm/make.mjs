// Makes the npm package of this SDK from a fresh build:  node packages/sdk/npm/make.mjs [folder for the .tgz]
// The name on npm differs from the one inside this repository, because npm had already given that scope to somebody else.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), sdk = dirname(here), repo = resolve(sdk, "../..");
const inside = JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")), { data, ...pub } = JSON.parse(readFileSync(join(here, "public.json"), "utf8"));
const linked = Object.entries(inside.dependencies ?? {}).filter(([, v]) => String(v).startsWith("workspace:"));
if (linked.length) throw new Error(`${linked.map(([n]) => n).join(", ")} would not exist on npm`);

const out = mkdtempSync(join(tmpdir(), `${pub.name}-`));
const tsc = [sdk, repo].map((d) => join(d, "node_modules/.bin/tsc")).find(existsSync);
if (!tsc) throw new Error("Run pnpm install first.");
execFileSync(tsc, ["-p", "tsconfig.json", "--outDir", join(out, "dist"), "--sourceMap", "false"], { cwd: sdk, stdio: "inherit" });
for (const f of ["README.md", "example.mjs"]) cpSync(join(here, f), join(out, f));
cpSync(join(repo, "LICENSE"), join(out, "LICENSE"));
const exports = { ".": { types: "./dist/index.d.ts", default: "./dist/index.js" } };
for (const [name, { from, without = [] }] of Object.entries(data ?? {})) {
  const all = JSON.parse(readFileSync(join(repo, from), "utf8"));
  for (const k of without) delete all[k];
  writeFileSync(join(out, name), JSON.stringify(all, null, 1) + "\n");
  exports[`./${name}`] = `./${name}`;
}
writeFileSync(join(out, "package.json"), JSON.stringify({
  ...pub, version: inside.version, license: "MIT", author: "Nivesh Gajengi", type: "module", main: "./dist/index.js", types: "./dist/index.d.ts",
  exports, files: ["dist", "example.mjs", ...Object.keys(data ?? {})], engines: { node: ">=22" }, sideEffects: inside.sideEffects, dependencies: inside.dependencies,
}, null, 2) + "\n");

const to = resolve(process.argv[2] ?? join(sdk, "npm", "out"));
if (!existsSync(to)) mkdirSync(to, { recursive: true });
const [made] = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", to], { cwd: out, encoding: "utf8" }));
const odd = readdirSync(join(out, "dist"), { recursive: true }).filter((f) => !/\.(js|d\.ts|json)$/.test(String(f)) && String(f).includes("."));
if (odd.length) throw new Error(`unexpected files: ${odd.slice(0, 5).join(", ")}`);
rmSync(out, { recursive: true });
console.log(`${join(to, made.filename)}\n${made.files.length} files, ${made.size} bytes, sha1 ${made.shasum}`);
