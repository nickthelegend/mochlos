import type { IncomingMessage, ServerResponse } from "node:http";
import { quote } from "./outside.js";
import { TICKERS, type Ticker } from "./sources.js";

/** Share each in-flight read and cache failures too. Visitors cannot select an upstream, range or interval. */
export function outsideRoute(read = quote, clock = Date.now) {
  const cache = new Map<Ticker, { until: number; result: ReturnType<typeof quote> }>();
  return async (req: IncomingMessage, res: ServerResponse) => {
    const send = (code: number, body: object) => {
      res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" });
      res.end(JSON.stringify(body));
    };
    const market = /^\/(?:api\/)?ticks\/outside\/([A-Z]+)$/.exec(req.url ?? "")?.[1];
    const t = TICKERS.find(t => t === market);
    if (req.method !== "GET" || !t) return send(404, { error: "No such price." });
    let cached = cache.get(t);
    if (!cached || clock() >= cached.until) {
      cached = { until: clock() + 60_000, result: read(t) };
      cache.set(t, cached);
    }
    try {
      send(200, await cached.result);
    } catch {
      send(503, { error: "No comparison. Yahoo Finance is unavailable." });
    }
  };
}
