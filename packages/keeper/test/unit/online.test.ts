/** The chat's limits online. No key and no call to Claude: where a question would go out, the address is a closed port. */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ALL_DAY, CEILING_USD, cost, Full, FULL, Ledger, most, network, PER_DAY, PER_HOUR, visitor, Visitors } from "../../src/online.js";
import { freePort } from "../../src/port.js";
import { copyOfKeeper } from "./copy.js";

const GATE = "g".repeat(40);
const SITE = "https://page.example";
const NOON = Date.parse("2026-12-23T12:00:00Z");
const HOUR = 3_600_000;
const HAIKU = "claude-haiku-5-5";

let dir: string;
let spent: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mochlos-online-"));
  spent = join(dir, "spent.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const onDisk = () => JSON.parse(readFileSync(spent, "utf8")) as { day: string; nano: number; asked: number };

describe("the price of a call", () => {
  it("is Haiku's, and five times that above 100,000 input tokens", () => {
    // a real question of Dec 17 2026: 4,508 tokens in, 871 out
    expect(cost(HAIKU, 4508, 871)).toBe(886_300);
    expect(cost(HAIKU, 100_000, 0)).toBe(10_000_000);
    expect(cost(HAIKU, 100_001, 1)).toBe(50_003_000);
  });
  it("is refused for a model without a known price", () => {
    expect(() => cost("another-model", 1, 1)).toThrow("no price");
  });
  it("is never more than what was booked for it, also for letters of several bytes", () => {
    const call = { model: HAIKU, max_tokens: 2000, messages: [{ role: "user", content: "레버리지🙂".repeat(100) }] };
    expect(most(call)).toBeGreaterThanOrEqual(cost(HAIKU, Buffer.byteLength("레버리지🙂") * 100, 2000));
  });
});

// every step is written to the disk, which can be slow on a busy computer
describe("the day's cost", { timeout: 60_000 }, () => {
  it("is still there after a restart", () => {
    const a = new Ledger(spent, () => NOON);
    a.question();
    a.book(3_000_000)(886_300);
    const b = new Ledger(spent, () => NOON);
    expect(b.usd).toBeCloseTo(0.0008863, 10);
    expect(onDisk()).toEqual({ day: "2026-12-23", nano: 886_300, asked: 1 });
  });
  it("is on disk before the call is made", () => {
    new Ledger(spent, () => NOON).book(3_000_000);
    expect(onDisk().nano).toBe(3_000_000);
  });
  it("never passes the ceiling, whatever the calls cost", () => {
    const l = new Ledger(spent, () => NOON);
    for (let i = 0; i < 142; i++) l.book(7_000_000)(6_999_999);
    expect(l.full).toBe(false);
    expect(() => l.book(7_000_000)).toThrow(Full);
    expect(l.full).toBe(true);
    expect(l.usd).toBeLessThanOrEqual(CEILING_USD);
  });
  it("ends after 200 questions and starts again at midnight UTC", () => {
    let now = NOON;
    const l = new Ledger(spent, () => now);
    for (let i = 0; i < ALL_DAY; i++) l.question();
    expect(l.full).toBe(true);
    now += 11 * HOUR;
    expect(l.full).toBe(true);
    now += HOUR;
    expect(l.full).toBe(false);
    expect(l.usd).toBe(0);
  });
  it("does not start at zero when its file is damaged", () => {
    for (const bad of ["", "{}", '{"day":"2026-12-23","nano":-5,"asked":0}']) {
      writeFileSync(spent, bad);
      expect(() => new Ledger(spent, () => NOON)).toThrow();
    }
  });
});

describe("one visitor", () => {
  it("asks 10 questions in an hour and 30 in 24 hours", () => {
    let now = NOON;
    const v = new Visitors(() => now);
    const ask = (n: number) => {
      for (let i = 0; i < n; i++) {
        expect(v.wait("a")).toBeNull();
        v.count("a");
      }
    };
    ask(PER_HOUR);
    now += 50 * 60_000;
    expect(v.wait("a")).toBe("You asked 10 questions this hour. Try again in 10 minutes.");
    expect(v.wait("b")).toBeNull();
    now += 10 * 60_000;
    ask(PER_HOUR);
    now += HOUR;
    ask(PER_DAY - 2 * PER_HOUR);
    now += HOUR;
    expect(v.wait("a")).toBe("You asked 30 questions today. Come back tomorrow.");
    now = NOON + 24 * HOUR;
    ask(PER_HOUR);
  });
  it("is one address, or one IPv6 network however it is written", () => {
    expect(network("203.0.113.7")).toBe("203.0.113.7");
    expect(network("::ffff:203.0.113.7")).toBe("203.0.113.7");
    for (const ip of ["2001:db8:1:2::1", "2001:0DB8:0001:0002:ffff:ffff:ffff:ffff"]) expect(network(ip)).toBe("2001:db8:1:2::/64");
    expect(network("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(network("::1")).toBe("0:0:0:0::/64");
    for (const no of ["", "somebody", "1.2.3.4, 5.6.7.8", "999.1.1.1"]) expect(network(no)).toBeNull();
  });
  it("is believed only when the request came through Vercel", () => {
    const from = { "x-vercel-forwarded-for": "203.0.113.7", "x-forwarded-for": "198.51.100.1", "x-real-ip": "198.51.100.2" };
    expect(visitor({ ...from, "x-mochlos-gate": GATE }, GATE)).toBe("203.0.113.7");
    expect(visitor(from, GATE)).toBeNull();
    expect(visitor({ ...from, "x-mochlos-gate": "g".repeat(39) + "h" }, GATE)).toBeNull();
    expect(visitor({ "x-forwarded-for": "198.51.100.1", "x-mochlos-gate": GATE }, GATE)).toBeNull();
  });
});

describe("the server online", { timeout: 30_000 }, () => {
  let copy: ReturnType<typeof copyOfKeeper>;
  beforeAll(() => void (copy = copyOfKeeper()));
  afterAll(() => rmSync(copy.root, { recursive: true, force: true }));
  let app: ChildProcess | undefined;
  let said = "";
  afterEach(() => {
    app?.kill("SIGKILL");
    app = undefined;
  });

  /** The real server. Its key is not a key, and Claude's address is a port where nothing listens. */
  function start(more: Record<string, string> = {}): Promise<number> {
    said = "";
    return new Promise(async (ok, no) => {
      const env: NodeJS.ProcessEnv = { ...process.env, MOCHLOS_PORT: String(await freePort(20_000 + Math.floor(Math.random() * 11_000))), MOCHLOS_HOST: "127.0.0.1", MOCHLOS_SITE: SITE, MOCHLOS_GATE: GATE, MOCHLOS_SPENT: spent, MOCHLOS_AGENT_MODEL: HAIKU, MOCHLOS_AGENT_DAILY: "200", ANTHROPIC_API_KEY: "not-a-real-key", ANTHROPIC_BASE_URL: "http://127.0.0.1:9", ...more };
      delete env.VITEST;
      const c = (app = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], { cwd: copy.keeper, env }));
      const hear = (b: Buffer) => {
        said += b;
        const link = /running at http:\/\/localhost:(\d+)/.exec(said);
        if (link) ok(Number(link[1]));
      };
      c.stdout.on("data", hear);
      c.stderr.on("data", hear);
      c.once("exit", () => no(new Error(said)));
    });
  }
  function ask(port: number, headers: Record<string, string>, path = "/api/agent", method = "POST"): Promise<{ status: number; headers: NodeJS.Dict<string | string[]>; body: { error?: string; full?: boolean; ready?: boolean } }> {
    return new Promise((ok, no) => {
      const r = request({ port, path, method, headers }, (res) => {
        let text = "";
        res.on("data", (b) => (text += b));
        res.on("end", () => ok({ status: res.statusCode!, headers: res.headers, body: JSON.parse(text) }));
      });
      r.once("error", no);
      r.end(method === "POST" ? JSON.stringify({ messages: [{ role: "user", content: "What is XLM3L?" }] }) : undefined);
    });
  }
  const from = (ip: string) => ({ origin: SITE, "x-mochlos-gate": GATE, "x-vercel-forwarded-for": ip });

  it("answers only the page's own origin, and only through Vercel", async () => {
    const port = await start();
    const { "x-mochlos-gate": _, ...direct } = from("203.0.113.7");
    const { origin: __, ...noOrigin } = from("203.0.113.7");
    for (const h of [direct, noOrigin, { ...from("203.0.113.7"), origin: "https://other.example" }, { ...from("203.0.113.7"), origin: "null" }]) {
      const r = await ask(port, h);
      expect([r.status, r.body.error]).toEqual([403, "Ask on the page."]);
      expect(r.headers["access-control-allow-origin"]).toBeUndefined();
    }
    expect((await ask(port, {}, "/api/keeper/check", "GET")).status).toBe(404);
    expect((await ask(port, {}, "/", "GET")).status).toBe(404);
    expect(onDisk().asked).toBe(0);
  });
  it("stops one visitor after 10 questions and not the next, says one plain sentence when Claude is away, and keeps the count over a restart", async () => {
    let port = await start();
    for (let i = 0; i < PER_HOUR; i++) {
      // the visitor adds addresses of its own, which changes nothing
      const r = await ask(port, { ...from("203.0.113.7"), "x-forwarded-for": `198.51.100.${i}`, "x-real-ip": `198.51.100.${i}` });
      expect([r.status, r.body.error]).toEqual([503, "The chat isn't answering."]);
    }
    const eleventh = await ask(port, from("203.0.113.7"));
    expect(eleventh.status).toBe(429);
    expect(eleventh.body.error).toMatch(/^You asked 10 questions this hour\. Try again in \d+ minutes\.$/);
    expect((await ask(port, from("203.0.113.8"))).status).toBe(503);
    // no answer came back, so what those 11 calls may have cost stays booked
    const before = onDisk();
    expect(before.asked).toBe(11);
    expect(before.nano).toBeGreaterThan(11 * 1_000_000);
    expect(said).not.toContain("203.0.113");
    app!.kill("SIGKILL");
    port = await start();
    expect(onDisk()).toEqual(before);
    expect((await ask(port, {}, "/api/agent/health", "GET")).body).toMatchObject({ ready: true });
  });
  it("is full for everybody once the day's dollar is spent", async () => {
    const day = new Date().toISOString().slice(0, 10);
    writeFileSync(spent, JSON.stringify({ day, nano: CEILING_USD * 1e9 - 1000, asked: 5 }));
    let port = await start();
    const r = await ask(port, from("203.0.113.7"));
    expect([r.status, r.body.error]).toEqual([429, FULL]);
    expect((await ask(port, {}, "/api/agent/health", "GET")).body).toMatchObject({ ready: false, full: true });
    app!.kill("SIGKILL");
    writeFileSync(spent, JSON.stringify({ day, nano: 0, asked: ALL_DAY }));
    port = await start();
    expect((await ask(port, {}, "/api/agent/health", "GET")).body).toEqual({ service: "mochlos", ready: false, full: true });
    expect((await ask(port, from("203.0.113.7"))).body).toEqual({ error: FULL, full: true });
  });
  it("without a key says it is off and does not say why", async () => {
    const port = await start({ ANTHROPIC_API_KEY: "", MOCHLOS_ENV_FILE: "" });
    expect((await ask(port, {}, "/api/agent/health", "GET")).body).toEqual({ service: "mochlos", ready: false, full: false });
    const r = await ask(port, from("203.0.113.7"));
    expect([r.status, r.body.error]).toEqual([503, "The chat isn't answering."]);
  });
  it("does not start with half a setup", async () => {
    const wrong: [Record<string, string>, string][] = [
      [{ MOCHLOS_GATE: "short" }, "MOCHLOS_GATE"],
      [{ MOCHLOS_SITE: "https://page.example/" }, "MOCHLOS_SITE"],
      [{ MOCHLOS_SPENT: "" }, "MOCHLOS_SPENT"],
      [{ MOCHLOS_SPENT: join(dir, "no/such/folder/spent.json") }, "ENOENT"],
      [{ MOCHLOS_AGENT_KEEPER: "1" }, "MOCHLOS_AGENT_KEEPER"],
      [{ MOCHLOS_AGENT_MODEL: "another-model" }, "The price of another-model"],
    ];
    for (const [more, why] of wrong) {
      const e = await start(more).then(() => "it started", (x: Error) => x.message);
      expect(e).toContain(why);
      expect(e).not.toContain("short\n");
    }
    expect(existsSync(spent)).toBe(false);
  });
});
