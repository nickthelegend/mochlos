/**
 * The proxy in front of the chat keeps its connections for 90 seconds and sends the next question into one of them.
 * Node's own settings hang up after 6 seconds, or after 30 on a connection that was never used, and a question that is just
 * on its way gets a 502. This runs the real server with a closed port as Claude's address, and waits longer than both.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { freePort } from "../../src/port.js";
import { copyOfKeeper } from "./copy.js";

const GATE = "g".repeat(40);
const SITE = "https://page.example";
const HEALTH = "GET /api/agent/health HTTP/1.1\r\nhost: x\r\n\r\n";
const BODY = JSON.stringify({ messages: [{ role: "user", content: "What is XLM3L?" }] });
const question = (ip: string) => `POST /api/agent HTTP/1.1\r\nhost: x\r\norigin: ${SITE}\r\nx-mochlos-gate: ${GATE}\r\nx-vercel-forwarded-for: ${ip}\r\ncontent-length: ${BODY.length}\r\n\r\n`;

let dir: string;
let copy: ReturnType<typeof copyOfKeeper>;
let app: ChildProcess;
let port: number;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "mochlos-connections-"));
  copy = copyOfKeeper();
  port = await freePort(20_000 + Math.floor(Math.random() * 11_000));
  const env: NodeJS.ProcessEnv = { ...process.env, MOCHLOS_PORT: String(port), MOCHLOS_HOST: "127.0.0.1", MOCHLOS_SITE: SITE, MOCHLOS_GATE: GATE, MOCHLOS_SPENT: join(dir, "spent.json"), ANTHROPIC_API_KEY: "not-a-real-key", ANTHROPIC_BASE_URL: "http://127.0.0.1:9" };
  delete env.VITEST;
  app = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], { cwd: copy.keeper, env });
  await new Promise<void>((ok, no) => {
    app.stdout!.on("data", (b: Buffer) => `${b}`.includes("running at") && ok());
    app.once("exit", () => no(new Error("the server did not start")));
  });
}, 30_000);
afterAll(() => {
  app.kill("SIGKILL");
  for (const d of [dir, copy.root]) rmSync(d, { recursive: true, force: true });
});

/** A connection that stays open, as a proxy holds it: what came in, and whether the server hung up. */
async function line(): Promise<{ socket: Socket; heard: () => string; closed: () => boolean; until: (text: string) => Promise<void> }> {
  const socket = connect(port, "127.0.0.1");
  let text = "";
  let closed = false;
  socket.on("data", (b) => (text += b));
  socket.on("error", () => {});
  socket.on("close", () => (closed = true));
  await new Promise((ok) => socket.once("connect", ok));
  const until = async (want: string) => {
    for (const end = Date.now() + 10_000; !text.includes(want) && !closed && Date.now() < end; ) await sleep(20);
  };
  return { socket, heard: () => text, closed: () => closed, until };
}

describe("a connection from the proxy", { timeout: 60_000 }, () => {
  it.concurrent("still takes a question after 35 quiet seconds, used before or not", async ({ expect }) => {
    const [used, fresh] = await Promise.all([line(), line()]);
    used.socket.write(HEALTH);
    await used.until('"ready":true');
    await sleep(35_000);
    expect([used.closed(), fresh.closed()]).toEqual([false, false]);
    for (const [i, c] of [used, fresh].entries()) {
      c.socket.write(question(`203.0.113.${i + 1}`) + BODY);
      await c.until("The chat isn't answering.");
      expect(c.heard()).toContain("HTTP/1.1 503");
      c.socket.destroy();
    }
  });
  it.concurrent("is closed when a question comes in too slowly", async ({ expect }) => {
    const c = await line();
    c.socket.write(question("203.0.113.9") + BODY.slice(0, 10));
    await sleep(13_000);
    expect([c.heard(), c.closed()]).toEqual(["", false]);
    await c.until("isn't answering");
    expect(c.heard()).toContain("HTTP/1.1 408");
    await sleep(500);
    expect(c.closed()).toBe(true);
  });
});

it("does not hold up a clean stop", async () => {
  const c = await line();
  c.socket.write(HEALTH);
  await c.until('"ready":true');
  const gone = new Promise((ok) => app.once("exit", (code, signal) => ok([code, signal])));
  const at = Date.now();
  app.kill("SIGTERM");
  expect(await gone).toEqual([0, null]);
  expect(Date.now() - at).toBeLessThan(2000);
  await c.until("never");
  expect(c.closed()).toBe(true);
});
