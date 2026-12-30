import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it, vi } from "vitest";
import { outsideRoute } from "../../src/outside-route.js";

it("serves six fixed read-only paths, sharing successes and failures for a minute", async () => {
  let now = 0;
  const read = vi.fn(async (market: string) => {
    if (market === "QQQ") throw new Error("unavailable");
    return { usd: 100, at: 123 };
  });
  const server = createServer(outsideRoute(read, () => now)).listen(0, "127.0.0.1");
  await once(server, "listening");
  const get = (name: string, method = "GET") => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ticks/outside/${name}`, { method });
  try {
    for (const bad of ["TSLA?range=1d", "FAKE", "SPY/QQQ", "SPY%2F"]) expect((await get(bad)).status).toBe(404);
    expect((await get("SPY", "POST")).status).toBe(404);
    expect(read).not.toHaveBeenCalled();
    const [a, b] = await Promise.all([get("SPY"), get("SPY")]);
    expect(await a.json()).toEqual({ usd: 100, at: 123 });
    expect(b.headers.get("access-control-allow-origin")).toBe("*");
    expect(read).toHaveBeenCalledTimes(1);
    expect((await get("QQQ")).status).toBe(503);
    now = 59_999;
    expect((await get("QQQ")).status).toBe(503);
    expect((await get("SPY")).status).toBe(200);
    expect(read).toHaveBeenCalledTimes(2);
    now++;
    for (const t of ["SPY", "GLD", "AAPL", "TSLA", "NVDA"]) expect((await get(t)).status).toBe(200);
    expect(read).toHaveBeenCalledTimes(7);
  } finally {
    server.close();
  }
});
