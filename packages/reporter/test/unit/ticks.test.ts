import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import { Keypair } from "@stellar/stellar-sdk";
import { HISTORY_SECONDS, priceIn, tickFrom, type TickJson } from "@mochlos/sdk";
import { afterEach, expect, it } from "vitest";
import { message } from "../../src/feed.js";
import type { Ask } from "../../src/sources.js";
import { TICK, makeTick, once, Polite, signTick, TickBook, tickJson, tickMessage } from "../../src/ticks.js";

const TRADE = "CCK4ZISNVQWY66RZDG7PBHBWIHHNXGV7O4JGFLPK4AOVNL2PNJRHSRH7";
const PRICES = { SPY: 73_200_000_000_000_000n, QQQ: 67_429_000_000_000_000n };
const keys = { KRAKEN: Keypair.random(), GATE: Keypair.random(), RAYDIUM: Keypair.random() };

it("signs the very bytes the trade contract checks", () => {
  // contracts/trade/src/message_test.rs compares the contract's own message() with the same file
  const file = new URL("../../../../contracts/trade/src/message.hex", import.meta.url);
  const now = tickMessage(TRADE, 1_798_117_040, PRICES).toString("hex");
  if (!existsSync(file)) writeFileSync(file, now + "\n");
  expect(now).toBe(readFileSync(file, "utf8").trim());
  expect(now).not.toBe(message(TRADE, 1_798_117_040, PRICES).toString("hex"));
  const r = signTick(TRADE, keys.GATE, "GATE", 1_798_117_040, PRICES);
  expect(keys.GATE.verify(tickMessage(TRADE, 1_798_117_040, PRICES), Buffer.from(r.sig, "hex"))).toBe(true);
});

/** Kraken answers, Gate is broken, Solana never answers. */
const half: Ask = (async (url: string) => {
  if (url.includes("kraken")) return { date: Math.floor(Date.now() / 1000), data: { error: [], result: { SPYxUSD: { b: ["700"], a: ["700.2"] }, QQQxUSD: { b: ["600"], a: ["606.1"] } } } };
  if (url.includes("coinbase")) return { date: 0, data: { bid: "1", ask: "1" } };
  if (url.includes("gate")) throw new Error("gate said HTTP 500");
  return new Promise(() => {});
}) as Ask;

it("has all three sign, also those whose exchange has nothing", async () => {
  const at = Math.floor(Date.now() / 1000);
  const { tick, left } = await makeTick(TRADE, keys, at, half, 100);
  expect(tick.reports.map((r) => [r.by, Object.keys(r.prices)])).toEqual([["KRAKEN", []], ["GATE", []], ["RAYDIUM", []]]);
  for (const r of tick.reports) expect(keys[r.by as keyof typeof keys].verify(tickMessage(TRADE, at, r.prices), Buffer.from(r.sig, "hex"))).toBe(true);
  expect(left.GATE).toMatch(/HTTP 500/);
  expect(left.RAYDIUM).toMatch(/longer than/);
  expect((left.KRAKEN as Record<string, string>).QQQ).toMatch(/1% apart/);
  expect(tick.shares?.SPY?.pausedSince).toBe(at);
  // A cold start without the mint cannot use even the good Kraken quote.
  expect(priceIn(tick, "SPY", 30)).toBeUndefined();
});

it("asks for the price of a dollar once", async () => {
  let n = 0;
  const ask = once((async () => ({ data: ++n, date: 0 })) as unknown as Ask);
  expect([(await ask("a")).data, (await ask("a")).data, (await ask("b")).data]).toEqual([1, 1, 2]);
});

it("leaves an exchange alone that says too many, asks it half as often then, and doesn't go to another Solana server instead", async () => {
  let now = 1000, code = 429;
  const asked: string[] = [];
  const polite = new Polite({}, () => now);
  const ask = (tick: number, url: string) =>
    polite.at(tick, (async (u: string) => {
      asked.push(new URL(u).host);
      if (code !== 200) throw new Error(`x said HTTP ${code}`);
      return { data: 1, date: 0 };
    }) as unknown as Ask)(url).then(() => "ok", (e: Error) => e.message);
  const first = "https://api.mainnet-beta.solana.com", second = "https://solana-rpc.publicnode.com";
  // an outage is no limit: the second one may be asked
  code = 500;
  await ask(1000, first), await ask(1000, second);
  expect(asked).toHaveLength(2);
  code = 429;
  expect(await ask(1000, first)).toMatch(/429/);
  expect(await ask(1000, second)).toMatch(/left alone for 60 s/);
  expect(await ask(1000, "https://api.kraken.com")).toMatch(/429/); // each for itself
  code = 200;
  now = 1061;
  expect(await ask(1070, first)).toMatch(/every 20 s only/);
  code = 429;
  expect(await ask(1080, first)).toMatch(/429/);
  code = 200;
  now = 1180;
  expect(await ask(1200, first)).toMatch(/left alone for 1 s/);
  now = 1182;
  expect(await ask(1200, first)).toBe("ok");
  expect(await ask(1220, first)).toMatch(/every 40 s only/);
  expect(asked.filter((h) => h === "solana-rpc.publicnode.com")).toHaveLength(1);
});

let close = () => {};
afterEach(() => close());
async function served(book: TickBook) {
  const s = createServer((q, r) => void book.answer(q, r)).listen(0);
  close = () => (s.closeAllConnections(), s.close());
  await new Promise((r) => s.once("listening", r));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}/api/ticks`;
}
const made = (at: number, prices: object = PRICES) => ({ tick: { at, reports: (["KRAKEN", "GATE", "RAYDIUM"] as const).map((e) => signTick(TRADE, keys[e], e, at, prices as typeof PRICES)) }, left: {} });

it("hands out the newest tick, any of the last ten minutes, and never an old one as new", async () => {
  const book = new TickBook();
  const url = await served(book);
  expect((await fetch(`${url}/latest`)).status).toBe(503);
  const now = Math.floor(Date.now() / 10_000) * 10;
  for (const at of [now - 700, now - 600, now - 40]) book.add(made(at));
  expect((await fetch(`${url}/latest`)).status).toBe(503);
  expect((await fetch(`${url}/${now - 40}`)).status).toBe(200);
  expect((await fetch(`${url}/${now - 30}`)).status).toBe(404);
  book.add(made(now));
  expect((await fetch(`${url}/${now - 700}`)).status).toBe(404);
  const r = await fetch(`${url}/latest`);
  expect(r.headers.get("access-control-allow-origin")).toBe("*");
  const t = tickFrom((await r.json()) as TickJson);
  expect(t).toEqual(tickFrom(tickJson(made(now).tick)));
  expect(priceIn(t, "SPY", 30)?.price).toBe(PRICES.SPY);
  expect((await fetch(url.replace("ticks", "x"))).status).toBe(404);
});

it("tells listeners every tick, and health which ticker has none", async () => {
  const book = new TickBook(1);
  const url = await served(book);
  const now = Math.floor(Date.now() / 10_000) * 10;
  book.add(made(now - 10));
  const r = await fetch(`${url}/stream`);
  expect((await fetch(`${url}/stream`)).status).toBe(503);
  const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  let text = (await reader.read()).value!;
  book.add(made(now));
  while (!text.includes(`id: ${now}\n`)) text += (await reader.read()).value;
  expect(text.match(/^event: tick$/gm)).toHaveLength(2);
  await reader.cancel();
  const h = await fetch(`${url}/health`);
  expect(h.status).toBe(503);
  expect(((await h.json()) as { why: string }).why).toBe("no tick with two exchanges for NVDA, AAPL, TSLA, GLD in the last minute");
});

it("bounds display medians by time and count, drops gaps and starts empty after restart", async () => {
  const book = new TickBook();
  const url = await served(book);
  const sample = made(100);
  // Exercise retention independently of signing (the timestamp is not verified by TickBook).
  const add = (at: number) => book.add({ ...sample, tick: { ...sample.tick, at } });
  for (let at = 100; at <= 100 + HISTORY_SECONDS; at += TICK) add(at);
  const history = await (await fetch(url + "/history?market=SPY")).json();
  expect(Object.keys(history.prices)).toEqual(["SPY"]);
  expect(history.prices.SPY).toHaveLength(HISTORY_SECONDS / TICK);
  expect(history.prices.SPY[0]).toEqual([110, 732]);
  expect(book.history(null).prices.SPY).toHaveLength(19);
  expect(book.history(null).prices.GLD).toEqual([]);
  book.add(made(200 + 2 * HISTORY_SECONDS, {}));
  expect(book.history("SPY").prices.SPY).toEqual([]);
  expect(new TickBook().history("SPY").prices.SPY).toEqual([]);
});

it("serves the same median as priceIn at the deployed tolerance and never exports signatures in history", async () => {
  const book = new TickBook();
  const url = await served(book);
  const sample = made(100);
  sample.tick.reports[1] = signTick(TRADE, keys.GATE, "GATE", 100, { SPY: PRICES.SPY + 100_000_000_000_000n });
  sample.tick.reports[2] = signTick(TRADE, keys.RAYDIUM, "RAYDIUM", 100, {});
  book.add(sample);
  book.add(made(110, {}));
  const history = await (await fetch(url + "/history?market=SPY")).json();
  expect(history).toEqual({ tolerance: 25, prices: { SPY: [[100, 732.5]] } });
  expect((await fetch(url + "/history", { method: "POST" })).status).toBe(404);
});

it("keeps a late signed tick for its order without moving the stream backwards", async () => {
  const book = new TickBook();
  const url = await served(book);
  book.add(made(110));
  book.add(made(100));
  book.add(made(110));
  expect(book.latest?.tick.at).toBe(110);
  expect(book.last("SPY")).toBe(110);
  expect(book.history("SPY").prices.SPY).toEqual([[100, 732], [110, 732]]);
  expect((await fetch(url + "/100")).status).toBe(200);
});
