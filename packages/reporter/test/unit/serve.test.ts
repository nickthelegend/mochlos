import type { AddressInfo } from "node:net";
import { connect } from "node:net";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, it } from "vitest";
import { serve } from "../../src/serve.js";

it("says how it is, and a proxy's quiet connection is still good after 8 seconds", { timeout: 20_000 }, async () => {
  const server = serve(0, () => ({ code: 503, body: { ok: false, why: "no price for GLD in the last 15 minutes" } }));
  await once(server, "listening");
  const socket = connect((server.address() as AddressInfo).port, "127.0.0.1");
  let heard = "";
  socket.on("data", (b) => (heard += b));
  let closed = false;
  socket.on("close", () => (closed = true));
  const ask = (path: string) => socket.write(`GET ${path} HTTP/1.1\r\nhost: x\r\n\r\n`);
  ask("/api/stock-feed/health");
  await sleep(200);
  expect(heard).toContain("HTTP/1.1 503");
  expect(heard).toContain("no price for GLD");
  // Node's own setting hangs up after 5 to 6 seconds
  await sleep(8_000);
  expect(closed).toBe(false);
  heard = "";
  ask("/");
  await sleep(200);
  expect(heard).toContain("HTTP/1.1 404");
  socket.destroy();
  server.close();
});
