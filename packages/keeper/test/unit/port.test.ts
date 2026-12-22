/** The real server, started next to a small server that already holds its port on one address of this computer. */
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const KEEPER = fileURLToPath(new URL("../..", import.meta.url));
const ipv6 = Object.values(networkInterfaces()).flat().some((a) => a?.address === "::1");
const ADDRESSES = ["127.0.0.1", "0.0.0.0", ...(ipv6 ? ["::1", "::"] : [])];

const open: Server[] = [];
let app: ChildProcess | undefined;
afterEach(async () => {
  app?.kill("SIGKILL");
  app = undefined;
  await Promise.all(open.splice(0).map(close));
});

const close = (s: Server) => new Promise((r) => s.close(r));

/** Another app: it answers "somebody else" on this address only. */
function other(port: number, host: string) {
  const s = createServer((_, res) => res.end("somebody else"));
  return new Promise<Server>((ok, no) => s.once("error", no).listen(port, host, () => ok(s)));
}
/** A port that nobody holds, nor the next one. Below the ports the system hands out for outgoing connections. */
async function pair(): Promise<number> {
  for (;;) {
    const port = 20_000 + Math.floor(Math.random() * 12_000);
    try {
      for (const p of [port, port + 1]) for (const a of ADDRESSES) await close(await other(p, a));
      return port;
    } catch {
      // taken: try another
    }
  }
}
/** Starts Mochlos as `pnpm start` does and returns the port in the link it prints. */
function start(port: number): Promise<number> {
  const env: NodeJS.ProcessEnv = { ...process.env, MOCHLOS_PORT: String(port) };
  delete env.VITEST; // under vitest the server only exports its functions
  const c = (app = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], { cwd: KEEPER, env }));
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
const whoAnswers = async (port: number) => (await (await fetch(`http://localhost:${port}/api/agent/health`)).text()).slice(0, 60);

describe("the port", { timeout: 30_000 }, () => {
  it.each(ADDRESSES)("is the next one when another app holds it on %s only", async (address) => {
    const port = await pair();
    open.push(await other(port, address));
    const printed = await start(port);
    expect(printed).toBe(port + 1);
    expect(await whoAnswers(printed)).toContain('"service":"mochlos"');
  });
  it("is the one asked for when nobody has it", async () => {
    const port = await pair();
    expect(await start(port)).toBe(port);
    expect(await whoAnswers(port)).toContain('"service":"mochlos"');
  });
});
