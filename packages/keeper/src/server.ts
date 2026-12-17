/**
 * Agent + keeper HTTP API for the web app (localhost).
 * POST /api/agent {messages:[{role,content}]} -> {reply, steps, model}
 * GET  /api/agent/health                       -> {ready, model} or Setup required
 * GET  /api/keeper/check                       -> keeper dry run (read only)
 */
import { createServer, type ServerResponse } from "node:http";
import Anthropic from "@anthropic-ai/sdk";
import { loadAnthropicKey } from "./env.js";
import { MODEL, runAgent } from "./agent.js";
import { inspect } from "./keeper.js";

const PORT = Number(process.env.MOCHLOS_AGENT_PORT ?? 8787);
const key = loadAnthropicKey();
const client = key ? new Anthropic({ apiKey: key }) : null;

const json = (res: ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" });
  res.end(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
};

createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") return json(res, 204, {});
    if (req.url === "/api/agent/health") {
      return json(res, 200, client ? { ready: true, model: MODEL } : { ready: false, setup: "Setup required: ANTHROPIC_API_KEY" });
    }
    if (req.url === "/api/keeper/check") return json(res, 200, await inspect());
    if (req.url === "/api/agent" && req.method === "POST") {
      if (!client) return json(res, 503, { error: "Setup required: ANTHROPIC_API_KEY" });
      let body = "";
      for await (const c of req) body += c;
      const { messages } = JSON.parse(body) as { messages: { role: "user" | "assistant"; content: string }[] };
      const history = messages.slice(-12).map((m) => ({ role: m.role, content: String(m.content).slice(0, 4000) }));
      const turn = await runAgent(client, history);
      return json(res, 200, { model: MODEL, ...turn });
    }
    json(res, 404, { error: "not found" });
  } catch (e) {
    json(res, 500, { error: (e as Error).message });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`mochlos agent on :${PORT} model=${MODEL} key=${client ? "loaded" : "MISSING (Setup required)"}`));
