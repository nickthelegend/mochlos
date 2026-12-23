import { createServer, type Server } from "node:http";

/** Answers GET .../health and nothing else. */
export function serve(port: number, health: () => { code: number; body: object }): Server {
  const server = createServer((req, res) => {
    const known = req.method === "GET" && new URL(req.url ?? "/", "http://localhost").pathname.endsWith("/health");
    const { code, body } = known ? health() : { code: 404, body: { error: "not found" } };
    res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
  });
  // Traefik keeps a quiet connection for 90 s. Hanging up before it does gives a visitor a 502.
  server.keepAliveTimeout = server.headersTimeout = server.requestTimeout = 120_000;
  return server.listen(port);
}
