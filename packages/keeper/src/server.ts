/**
 * One small server for the whole app: the built web app, plus the agent and keeper API on the same origin.
 * GET  /                    -> apps/web/dist (single-page app)
 * GET  /api/agent/health    -> {service, ready, model} or Setup required
 * POST /api/agent           {messages:[{role,content}]} -> {reply, steps, model}
 * GET  /api/keeper/check    -> keeper dry run (read only)
 * With MOCHLOS_SITE set it is the chat behind that page and nothing else, with the limits of online.ts.
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { loadAnthropicKey, numberSetting, REPO, setting } from "./env.js";
import { MODEL, runAgent, type Send } from "./agent.js";
import { inspect } from "./keeper.js";
import { KEEPER_WRITES } from "./tools.js";
import { cost, Full, FULL, KEPT, Ledger, most, priced, visitor, Visitors } from "./online.js";
import { freePort } from "./port.js";

const HOST = setting("MOCHLOS_HOST") ?? "127.0.0.1";
const PORT = numberSetting("MOCHLOS_PORT", 5260, 1, 65_535);
/** Questions a day the agent answers, over all visitors, so a public deploy cannot drain the key. */
const DAILY = numberSetting("MOCHLOS_AGENT_DAILY", 200, 0);
const WEB = resolve(REPO, "apps/web/dist");
const MAX_BODY = 64 * 1024;
/** A question has to be here after this long. */
const SLOW_MS = 15_000;
/** Online: how long a quiet connection stays open. Traefik keeps its side for 90 seconds, so it is always the one to hang up. */
const QUIET_MS = 120_000;

const key = loadAnthropicKey();
const online = goOnline();
// online every try is booked, so the client may not try again by itself
const client = key ? new Anthropic({ apiKey: key, ...(online && { maxRetries: 0, timeout: 60_000 }) }) : null;

/** The page we answer online and what we count for it, or null on your own computer. Half a setup does not start. */
function goOnline() {
  const site = setting("MOCHLOS_SITE");
  if (!site) return null;
  const gate = setting("MOCHLOS_GATE") ?? "";
  const spent = setting("MOCHLOS_SPENT");
  try {
    if (new URL(site).origin !== site) throw new Error("MOCHLOS_SITE has to look like https://example.com");
    if (gate.length < 32) throw new Error("MOCHLOS_GATE needs 32 characters or more, the same as in the page's Vercel project");
    if (!spent) throw new Error("MOCHLOS_SPENT has to name the file for the day's cost");
    if (KEEPER_WRITES) throw new Error("MOCHLOS_AGENT_KEEPER would let strangers send our transactions");
    if (!priced(MODEL)) throw new Error(`The price of ${MODEL} is not known, so its cost can't be limited`);
    return { site, gate, ledger: new Ledger(spent), visitors: new Visitors() };
  } catch (e) {
    console.error(`Mochlos does not go online: ${(e as Error).message}`);
    process.exit(1);
  }
}

const json = (res: ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
};

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
};

/** The file under dist for a URL path, or index.html for the app's own routes. Never leaves dist. */
export function webFile(path: string, root = WEB): string | null {
  let rel: string;
  try {
    rel = normalize(decodeURIComponent(path)).replace(/^([/\\])+/, "");
  } catch {
    return null;
  }
  const file = join(root, rel);
  if (file !== root && !file.startsWith(root + sep)) return null;
  if (existsSync(file) && statSync(file).isFile()) return file;
  // a missing asset is a 404; anything without an extension is a page of the app
  return extname(rel) ? null : join(root, "index.html");
}

function web(res: ServerResponse, path: string, head: boolean) {
  if (!existsSync(join(WEB, "index.html"))) {
    res.writeHead(503, { "content-type": "text/plain" });
    return res.end("The web app is not built yet. Run: pnpm start\n");
  }
  const file = webFile(path);
  if (!file) {
    res.writeHead(404, { "content-type": "text/plain" });
    return res.end("Not found\n");
  }
  res.writeHead(200, {
    "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    "cache-control": file.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
  });
  if (head) return res.end();
  createReadStream(file).pipe(res);
}

const OFF = "The chat isn't answering.";
let day = "";
let used = 0;
let busy = false;

interface Said {
  role: "user" | "assistant";
  content: string;
}
/** The end of a conversation, cut to size. It has to begin with the visitor, so an answer left at the front goes. */
export function lastOf(messages: Said[], keep: { messages: number; letters: number }): Said[] {
  const said = messages.slice(-keep.messages).map((m): Said => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content ?? "").slice(0, keep.letters) }));
  const some = said.filter((m) => m.content.trim());
  return some.slice(Math.max(0, some.findIndex((m) => m.role === "user")));
}

/** Why this question has to wait, or null. */
function wait(who: string | null): string | null {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) [day, used] = [today, 0];
  if (online?.ledger.full) return FULL;
  if (used >= DAILY) return `The agent has answered its ${DAILY} questions for today`;
  const mine = online && who ? online.visitors.wait(who) : null;
  return mine ?? (busy ? "The agent is answering someone else. Try again in 20 seconds." : null);
}

async function agent(req: IncomingMessage, res: ServerResponse) {
  const who = online && visitor(req.headers, online.gate);
  if (online && (!who || req.headers.origin !== online.site)) return json(res, 403, { error: "Ask on the page." });
  if (!client) return json(res, 503, { error: online ? OFF : "Setup required: ANTHROPIC_API_KEY" });
  const early = wait(who);
  if (early) return json(res, 429, { error: early, full: early === FULL });
  let body = "";
  const slow = setTimeout(() => {
    res.once("finish", () => req.destroy());
    json(res, 408, { error: OFF });
  }, SLOW_MS);
  try {
    for await (const c of req) {
      body += c;
      if (body.length > MAX_BODY) return json(res, 413, { error: "That conversation is too long" });
    }
  } finally {
    clearTimeout(slow);
  }
  const keep = online ? KEPT : { messages: 12, letters: 4000 };
  let history: Said[];
  try {
    history = lastOf((JSON.parse(body) as { messages: Said[] }).messages, keep);
    if (history.at(-1)?.role !== "user") throw new Error("no question");
  } catch {
    return json(res, 400, { error: "Send {messages: [{role, content}]}" });
  }
  // the body took a moment, and somebody else may have asked meanwhile
  const late = wait(who);
  if (late) return json(res, 429, { error: late, full: late === FULL });
  busy = true;
  used++;
  try {
    if (online && who) {
      online.visitors.count(who);
      online.ledger.question();
    }
    // the page waits 110 seconds, so nothing starts after 100
    const end = AbortSignal.timeout(100_000);
    const send: Send = (call) => client.messages.create(call, { signal: end });
    return json(res, 200, { model: MODEL, ...(await runAgent(online ? paid(online.ledger, send) : send, history)) });
  } catch (e) {
    if (!online) throw e;
    if (e instanceof Full) return json(res, 429, { error: FULL, full: true });
    // what happened is for our log; a stranger gets one sentence
    console.error(`no answer: ${(e as Error).name} ${e instanceof Anthropic.APIError ? (e.status ?? "") : (e as Error).message}`);
    return json(res, 503, { error: OFF });
  } finally {
    busy = false;
    if (online) console.log(`${new Date().toISOString()} a question; today $${online.ledger.usd.toFixed(4)}`);
  }
}

/** Books the most a call can cost, makes it, and puts the real price in its place. */
function paid(ledger: Ledger, send: Send): Send {
  return async (call) => {
    const settle = ledger.book(most(call));
    try {
      const answer = await send(call);
      settle(cost(call.model, answer.usage.input_tokens, answer.usage.output_tokens));
      return answer;
    } catch (e) {
      // refused by Claude's server: free. No answer at all: it may have cost something, so it stays booked.
      if (e instanceof Anthropic.APIError && e.status) settle(0);
      throw e;
    }
  };
}

const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url ?? "/", "http://localhost");
    if (online && !pathname.startsWith("/api/agent")) return json(res, 404, { error: "not found" });
    if (online && pathname === "/api/agent/health") return json(res, 200, client && !online.ledger.full ? { service: "mochlos", ready: true, model: MODEL } : { service: "mochlos", ready: false, full: online.ledger.full });
    if (pathname === "/api/agent/health") return json(res, 200, client ? { service: "mochlos", ready: true, model: MODEL } : { service: "mochlos", ready: false, setup: "Setup required: ANTHROPIC_API_KEY" });
    if (pathname === "/api/keeper/check") return json(res, 200, await inspect());
    if (pathname === "/api/agent") return req.method === "POST" ? await agent(req, res) : json(res, 405, { error: "POST only" });
    if (pathname.startsWith("/api/")) return json(res, 404, { error: "not found" });
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "GET only" });
    web(res, pathname, req.method === "HEAD");
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: online ? OFF : (e as Error).message });
    else res.end();
  }
});

// If we hung up first, Traefik would now and then send a question into a closing connection and the visitor would get a 502.
// The last two also run on a connection that has not been used yet.
if (online) server.keepAliveTimeout = server.headersTimeout = server.requestTimeout = QUIET_MS;

/** Starts on `from` or the next free port, and prints the link once it answers there. */
async function start(from: number) {
  const port = await freePort(from);
  if (port !== from) console.log(`\n  Port ${from} is taken by another app, so Mochlos uses ${port}.`);
  server.once("error", (e) => {
    console.error(`Mochlos could not start on port ${port}: ${e.message}`);
    process.exit(1);
  });
  server.listen(port, HOST, () =>
    console.log(`\n  Mochlos is running at http://localhost:${port}\n  Guided try: http://localhost:${port}/try\n  Agent chat: ${client ? `ready (${MODEL})` : "Setup required: put ANTHROPIC_API_KEY in .env (everything else works without it)"}\n  Stop with Ctrl-C\n`),
  );
}

function stop() {
  server.close(() => process.exit(0));
  server.closeAllConnections();
}

if (!process.env.VITEST) {
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  start(PORT).catch((e: Error) => {
    console.error(e.message);
    process.exit(1);
  });
}
