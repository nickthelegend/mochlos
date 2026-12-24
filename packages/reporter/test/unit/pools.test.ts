import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Pools, type Line } from "../../src/pools.js";
import { look, SOLANA_KEYS, type Account, type Ask } from "../../src/sources.js";

// recorded from Solana's public server on Dec 24 2026: the answers to 13 subscriptions, three changes of the clock and one of a
// pool, and what all 13 accounts held when it was asked once
interface Msg { id?: number; result?: number; params?: { subscription: number; result: { context: { slot: number }; value: Account } } }
const real = JSON.parse(readFileSync(new URL("./fixtures/solana-line.json", import.meta.url), "utf8")) as { messages: Msg[]; http: { result: { context: { slot: number }; value: Account[] } } };
const answers = real.messages.filter((m) => m.id !== undefined), changes = real.messages.filter((m) => m.params);
const keyOf = (m: Msg) => SOLANA_KEYS[answers.find((a) => a.result === m.params!.subscription)!.id!]!;
const clock = changes.filter((m) => keyOf(m) === SOLANA_KEYS.at(-1)).at(-1)!, pool = changes.find((m) => keyOf(m) !== SOLANA_KEYS.at(-1))!;

let lines: (Line & { sent: string[]; closed: boolean })[], asked: string[], said: string[], pools: Pools, http: typeof real.http, refuse = false;
const ask: Ask = (async (url: string) => {
  asked.push(new URL(url).host);
  if (refuse) throw new Error("HTTP 429");
  return { data: url.includes("coinbase") ? { bid: "1", ask: "1" } : http, date: 0 };
}) as Ask;
const tell = (m: unknown) => lines.at(-1)!.onmessage!({ data: JSON.stringify(m) });
const known = async () => {
  await vi.advanceTimersByTimeAsync(0);
};

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_798_120_000_000 });
  refuse = false;
  [lines, asked, said, http] = [[], [], [], structuredClone(real.http)];
  pools = new Pools(ask, (t) => said.push(t), () => {
    const line = { sent: [] as string[], closed: false, send: (t: string) => line.sent.push(t), close: () => ((line.closed = true), line.onclose?.({ code: 1000, reason: "" })), onopen: null, onmessage: null, onclose: null, onerror: null } as unknown as (typeof lines)[number];
    lines.push(line);
    return line;
  });
  pools.start();
  lines[0]!.onopen!(undefined as never);
});
afterEach(() => (pools.stop(), vi.useRealTimers()));

/** Which servers were asked for Raydium's prices. */
async function hosts() {
  asked = [];
  const at = Number(Buffer.from(clock.params!.result.value.data[0], "base64").readBigInt64LE(32));
  const { prices } = await look("RAYDIUM", pools.before(ask), at);
  return { solana: asked.some((h) => h.includes("solana")), prices };
}

it("asks once, then answers from what it is told, for as long as the clock ticks", async () => {
  expect(lines[0]!.sent).toHaveLength(13);
  for (const a of answers.slice(0, -1)) tell(a);
  await known();
  expect(asked).toEqual([]);
  tell(answers.at(-1));
  await known();
  expect(asked).toEqual(["api.mainnet-beta.solana.com"]);
  // no word from the clock yet: that isn't alive
  expect(pools.alive).toBe(false);
  tell(clock);
  expect(pools.alive).toBe(true);
  const first = await hosts();
  expect(first.solana).toBe(false);
  expect(pools.state).toEqual({ way: "line", line: "alive", nextTry: undefined });
  expect(Object.keys(first.prices)).toHaveLength(6);
  // the same to the last digit as asking
  vi.setSystemTime(Date.now() + 5_001);
  const old = await hosts();
  expect(old.solana).toBe(true);
  expect(pools.state.way).toBe("question");
  expect(old.prices).toEqual(first.prices);
  tell(clock);
  expect((await hosts()).solana).toBe(false);
});

it("takes a change, and not an older one that comes late", async () => {
  answers.forEach(tell);
  await known();
  tell(clock);
  const i = SOLANA_KEYS.indexOf(keyOf(pool)), slot = http.result.context.slot;
  const known_ = async () => (await pools.before(ask)<typeof real.http>("https://api.mainnet-beta.solana.com", { method: "getMultipleAccounts", params: [SOLANA_KEYS] })).data.result.value[i]!.data[0];
  const other = (s: number, text: string) => tell({ ...pool, params: { ...pool.params!, result: { context: { slot: s }, value: { ...pool.params!.result.value, data: [text, "base64"] } } } });
  other(slot + 5, "bmV3");
  expect(await known_()).toBe("bmV3");
  other(slot + 4, "b2xk");
  expect(await known_()).toBe("bmV3");
});

it("forgets everything when the line breaks, and waits longer each time", async () => {
  answers.forEach(tell);
  await known();
  tell(clock);
  lines[0]!.onclose!({ code: 1006, reason: "" });
  expect((await hosts()).solana).toBe(true);
  await vi.advanceTimersByTimeAsync(59_000);
  expect(lines).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(lines).toHaveLength(2);
  // turned away at the door
  lines[1]!.onclose!({ code: 1006, reason: "" });
  await vi.advanceTimersByTimeAsync(119_000);
  expect(lines).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(lines).toHaveLength(3);
  expect(said.at(-1)).toMatch(/before it was open.*120 s/);
});

it("gives up a line that went silent without a word, and one whose accounts can't be read", async () => {
  answers.forEach(tell);
  await known();
  tell(clock);
  await vi.advanceTimersByTimeAsync(36_000);
  expect(lines[0]!.closed).toBe(true);
  expect(said.at(-1)).toMatch(/silent, after 3\d s\), the next try is in 60 s/);
  expect(pools.state).toMatchObject({ line: "down", nextTry: expect.stringMatching(/^20/) });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(lines).toHaveLength(2);
  refuse = true;
  lines[1]!.onopen!(undefined as never);
  answers.forEach(tell);
  await known();
  expect(said.at(-1)).toMatch(/couldn't be read: HTTP 429.*120 s/);
  expect(lines[1]!.closed).toBe(true);
});

it("ends the line when a change was never told", async () => {
  answers.forEach(tell);
  await known();
  tell(clock);
  http = structuredClone(http);
  http.result.context.slot += 1_000;
  http.result.value[0]!.data[0] = "bG9zdA==";
  for (let i = 0; i < 16; i++) await vi.advanceTimersByTimeAsync(20_000), tell(clock);
  await hosts();
  await known();
  expect(said.some((t) => /was never told/.test(t))).toBe(true);
  expect(lines[0]!.closed).toBe(true);
  expect(pools.alive).toBe(false);
});
