/**
 * One small server for the whole app: the built web app, plus the agent and keeper API on the same origin.
 * GET  /                    -> apps/web/dist (single-page app)
 * GET  /api/agent/health    -> {service, ready, model} or Setup required
 * POST /api/agent           {messages:[{role,content}]} -> {reply, steps, model}
 * GET  /api/keeper/check    -> keeper dry run (read only)
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { loadAnthropicKey, numberSetting, REPO, setting } from "./env.js";
import { MODEL, runAgent } from "./agent.js";
import { inspect } from "./keeper.js";
import { freePort } from "./port.js";

const HOST = setting("MOCHLOS_HOST") ?? "127.0.0.1";
const PORT = numberSetting("MOCHLOS_PORT", 5260, 1, 65_535);
/** Questions a day the agent answers, over all visitors, so a public deploy cannot drain the key. */
const DAILY = numberSetting("MOCHLOS_AGENT_DAILY", 200, 0);
const WEB = resolve(REPO, "apps/web/dist");
const MAX_BODY = 64 * 1024;

const key = loadAnthropicKey();
const client = key ? new Anthropic({ apiKey: key }) : null;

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

let day = "";
let used = 0;
let busy = false;

async function agent(req: IncomingMessage, res: ServerResponse) {
  if (!client) return json(res, 503, { error: "Setup required: ANTHROPIC_API_KEY" });
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) [day, used] = [today, 0];
  if (used >= DAILY) return json(res, 429, { error: `The agent has answered its ${DAILY} questions for today` });
  if (busy) return json(res, 429, { error: "The agent is answering someone else. Try again in 20 seconds." });
  let body = "";
  for await (const c of req) {
    body += c;
    if (body.length > MAX_BODY) return json(res, 413, { error: "That conversation is too long" });
  }
  let history: { role: "user" | "assistant"; content: string }[];
  try {
    const { messages } = JSON.parse(body) as { messages: { role: "user" | "assistant"; content: string }[] };
    history = messages.slice(-12).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content).slice(0, 4000) }));
  } catch {
    return json(res, 400, { error: "Send {messages: [{role, content}]}" });
  }
  busy = true;
  used++;
  try {
    return json(res, 200, { model: MODEL, ...(await runAgent(client, history)) });
  } finally {
    busy = false;
  }
}

const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url ?? "/", "http://localhost");
    if (pathname === "/api/agent/health") return json(res, 200, client ? { service: "mochlos", ready: true, model: MODEL } : { service: "mochlos", ready: false, setup: "Setup required: ANTHROPIC_API_KEY" });
    if (pathname === "/api/keeper/check") return json(res, 200, await inspect());
    if (pathname === "/api/agent") return req.method === "POST" ? await agent(req, res) : json(res, 405, { error: "POST only" });
    if (pathname.startsWith("/api/")) return json(res, 404, { error: "not found" });
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "GET only" });
    web(res, pathname, req.method === "HEAD");
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: (e as Error).message });
    else res.end();
  }
});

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
