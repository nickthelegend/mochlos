/** Every line of .env.example, put in a .env: the real server, run from a copy of its source that has a .env of its own. */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { Keypair } from "@stellar/stellar-sdk";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { freePort } from "../../src/port.js";

const REPO = fileURLToPath(new URL("../../../..", import.meta.url));
const EXAMPLE = readFileSync(join(REPO, ".env.example"), "utf8");
const offered = Object.keys(parseEnv(EXAMPLE));
const ipv6 = Object.values(networkInterfaces()).flat().some((a) => a?.address === "::1");

let root: string;
let keeper: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "mochlos-env-"));
  keeper = join(root, "packages/keeper");
  mkdirSync(keeper, { recursive: true });
  cpSync(join(REPO, "packages/keeper/src"), join(keeper, "src"), { recursive: true });
  cpSync(join(REPO, "packages/keeper/package.json"), join(keeper, "package.json"));
  symlinkSync(join(REPO, "packages/keeper/node_modules"), join(keeper, "node_modules"), "dir");
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

let app: ChildProcess | undefined;
afterEach(() => {
  app?.kill("SIGKILL");
  app = undefined;
});

const dotenv = (text: string) => writeFileSync(join(root, ".env"), text);
/** This computer's own environment without any Mochlos setting in it. */
function clean(more: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of [...offered, "VITEST"]) delete env[name];
  return { ...env, ...more };
}
const somePort = () => freePort(20_000 + Math.floor(Math.random() * 11_000));

/** Starts the server and gives back the port in its link. */
function start(env = clean()): Promise<number> {
  const c = (app = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], { cwd: keeper, env }));
  let said = "";
  return new Promise((ok, no) => {
    const hear = (b: Buffer) => {
      said += b;
      const link = /running at http:\/\/localhost:(\d+)/.exec(said);
      if (link) ok(Number(link[1]));
    };
    c.stdout.on("data", hear);
    c.stderr.on("data", hear);
    c.once("exit", (code) => no(new Error(`the server stopped (${code}): ${said}`)));
  });
}
const health = async (port: number, host = "127.0.0.1") => (await fetch(`http://${host}:${port}/api/agent/health`)).json();
/** What a line of code answers inside the copy. */
function ask(code: string, env = clean()): string {
  const r = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { cwd: keeper, env, encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
}

/** One check for each setting. A setting without one fails the first test. */
const works: Record<string, () => Promise<void>> = {
  async MOCHLOS_PORT() {
    const port = await somePort();
    dotenv(`MOCHLOS_PORT=${port} # mine\n`);
    expect(await start()).toBe(port);
  },
  async MOCHLOS_HOST() {
    if (!ipv6) return;
    dotenv(`MOCHLOS_PORT=${await somePort()}\nMOCHLOS_HOST=::1\n`);
    const port = await start();
    expect(await health(port, "[::1]")).toMatchObject({ service: "mochlos" });
    await expect(health(port, "127.0.0.1")).rejects.toThrow();
  },
  async ANTHROPIC_API_KEY() {
    dotenv(`MOCHLOS_PORT=${await somePort()}\nANTHROPIC_API_KEY="not-a-real-key"\n`);
    expect(await health(await start())).toMatchObject({ ready: true });
  },
  async MOCHLOS_ENV_FILE() {
    writeFileSync(join(root, "keys.env"), "export ANTHROPIC_API_KEY=not-a-real-key\n");
    dotenv(`MOCHLOS_PORT=${await somePort()}\nMOCHLOS_ENV_FILE=keys.env\n`);
    expect(await health(await start())).toMatchObject({ ready: true });
  },
  async MOCHLOS_AGENT_MODEL() {
    dotenv(`MOCHLOS_PORT=${await somePort()}\nANTHROPIC_API_KEY=not-a-real-key\nMOCHLOS_AGENT_MODEL=another-model\n`);
    expect(await health(await start())).toMatchObject({ model: "another-model" });
  },
  async MOCHLOS_AGENT_DAILY() {
    dotenv(`MOCHLOS_PORT=${await somePort()}\nANTHROPIC_API_KEY=not-a-real-key\nMOCHLOS_AGENT_DAILY=0\n`);
    const res = await fetch(`http://127.0.0.1:${await start()}/api/agent`, { method: "POST", body: "{}" });
    expect(res.status).toBe(429);
    expect(await res.text()).toContain("its 0 questions");
  },
  async MOCHLOS_AGENT_KEEPER() {
    const on = 'console.log((await import("./src/tools.ts")).KEEPER_WRITES)';
    dotenv("MOCHLOS_AGENT_KEEPER=1\n");
    expect(ask(on)).toBe("true");
    expect(ask(on, clean({ MOCHLOS_AGENT_KEEPER: "0" }))).toBe("false");
  },
  async MOCHLOS_KEEPER_SECRET() {
    const kp = Keypair.random();
    dotenv(`MOCHLOS_KEEPER_SECRET=${kp.secret()}\n`);
    expect(ask('console.log((await (await import("./src/env.ts")).keeperKey()).address)')).toBe(kp.publicKey());
  },
};

describe(".env.example", { timeout: 30_000 }, () => {
  it("offers nothing that is not checked here, also not in a comment", () => {
    expect(offered.filter((name) => !works[name])).toEqual([]);
    expect([...EXAMPLE.matchAll(/^#\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1])).toEqual([]);
  });
  it.each(offered)("%s works from .env", async (name) => works[name]?.() ?? expect.fail("nothing reads it"));
  it("is all defaults when it is copied as it is", async () => {
    dotenv(EXAMPLE);
    const port = (await somePort())!;
    expect(await start(clean({ MOCHLOS_PORT: String(port) }))).toBe(port);
    expect(await health(port)).toMatchObject({ ready: false, setup: "Setup required: ANTHROPIC_API_KEY" });
    expect(ask('const { MODEL } = await import("./src/agent.ts"); console.log(MODEL)')).toBe("claude-haiku-5-5");
  });
  it("gives way to a real environment variable", async () => {
    const [mine, theirs] = [await somePort(), await somePort()];
    dotenv(`MOCHLOS_PORT=${theirs}\n`);
    expect(await start(clean({ MOCHLOS_PORT: String(mine) }))).toBe(mine);
  });
  it("names the setting that is wrong, and does not repeat what it says", async () => {
    dotenv("MOCHLOS_PORT=my-port\n");
    const said = await start().catch((e: Error) => e.message);
    expect(said).toContain("MOCHLOS_PORT");
    expect(said).not.toContain("my-port");
  });
});
