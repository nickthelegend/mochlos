import { writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { scValToNative, type rpc } from "@stellar/stellar-sdk";
import { difference, exchangeHours, rpcServer, TESTNET } from "@mochlos/sdk";
import { bars } from "./outside.js";
import { TICKERS, type Ticker } from "./sources.js";

interface Round {
  slot: number;
  ledger: number;
  tx: string;
  // Preserve the exact i128 as text. The outside price is the open of this slot's first minute.
  prices: Partial<Record<Ticker, [string, number | null]>>;
}

async function storedRounds() {
  const server = rpcServer(TESTNET);
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [TESTNET.d.stockFeed] }];
  let { oldestLedger, latestLedger } = await server.getHealth();
  const rounds: Round[] = [];
  // The RPC scans at most 10,000 ledgers per request. Pin the upper bound even if new ledgers close.
  for (let start = oldestLedger; start <= latestLedger; start += 10_000) {
    const end = Math.min(start + 10_000, latestLedger + 1);
    let page;
    try {
      page = await server.getEvents({ startLedger: start, endLedger: end, filters, limit: 1000 });
    } catch (error) {
      // The oldest ledger can expire between getHealth and the first page.
      if (start !== oldestLedger) throw error;
      const head = await server.getHealth();
      if (head.oldestLedger <= start) throw error;
      oldestLedger = head.oldestLedger;
      page = await server.getEvents({ startLedger: oldestLedger, endLedger: end, filters, limit: 1000 });
    }
    for (;;) {
      for (const e of page.events) {
        if (e.ledger >= end || e.inSuccessfulContractCall === false) continue;
        const [app, kind, slot] = e.topic.map(v => scValToNative(v));
        if (app !== "mochlos" || kind !== "stock_prices") continue;
        const { prices } = scValToNative(e.value) as { prices: Record<string, bigint> };
        const round: Round = { slot: Number(slot), ledger: e.ledger, tx: e.txHash, prices: {} };
        for (const t of TICKERS) if (prices[t] !== undefined) round.prices[t] = [String(prices[t]), null];
        rounds.push(round);
      }
      if (page.events.length < 1000 || page.events.at(-1)!.ledger >= end) break;
      page = await server.getEvents({ cursor: page.cursor, filters, limit: 1000 });
    }
  }
  if (!rounds.length) throw new Error("The RPC returned no stock price events.");
  return { oldestLedger, latestLedger, rounds };
}

export function matchBars(rounds: Round[], t: Ticker, outside: Map<number, number>) {
  const matched = [];
  let missing = 0;
  for (const r of rounds) {
    const pair = r.prices[t];
    if (!pair) continue;
    const bar = exchangeHours(r.slot * 1000) === "open" ? outside.get(r.slot) : undefined;
    pair[1] = bar ?? null;
    if (bar === undefined) {
      missing++;
      continue;
    }
    const ours = Number(pair[0]) / 1e14;
    matched.push({ slot: r.slot, tx: r.tx, ours, bar, gap: Math.abs(difference(ours, bar)) });
  }
  matched.sort((a, b) => a.gap - b.gap);
  const n = matched.length;
  const median = n ? (matched[Math.floor((n - 1) / 2)].gap + matched[Math.floor(n / 2)].gap) / 2 : null;
  return { compared: n, missing, median, p99: matched[Math.ceil(n * 0.99) - 1]?.gap ?? null, worst: matched.at(-1) ?? null };
}

export async function history() {
  const { oldestLedger, latestLedger, rounds } = await storedRounds();
  const summary: Partial<Record<Ticker, ReturnType<typeof matchBars>>> = {};
  const errors: Partial<Record<Ticker, string>> = {};
  for (const t of TICKERS) {
    const prices = await bars(t).catch((e: Error) => {
      errors[t] = e.message;
      return new Map<number, number>();
    });
    summary[t] = matchBars(rounds, t, prices);
    await sleep(500);
  }
  const info = { feed: TESTNET.d.stockFeed, oldestLedger, latestLedger, source: "Yahoo Finance, 1m open USD", errors, summary };
  console.log(JSON.stringify(info, null, 2));
  const lines = rounds.map(r => JSON.stringify(r)).join(",\n");
  await writeFile(new URL("../../../docs/prices.json", import.meta.url), JSON.stringify(info, null, 2).slice(0, -2) + ',\n  "rounds": [\n' + lines + '\n  ]\n}\n');
  // The page shows this part while the exchange is closed: the rounds themselves are too big for it.
  const week = Object.fromEntries(Object.entries(summary).map(([t, s]) => [t, { compared: s.compared, median: s.median, worst: s.worst && { gap: s.worst.gap, tx: s.worst.tx } }]));
  await writeFile(new URL("../../../apps/web/src/lib/price-week.json", import.meta.url), JSON.stringify({ from: rounds[0]?.slot, to: rounds.at(-1)?.slot, week }, null, 2) + "\n");
  if (TICKERS.some(t => !summary[t]?.compared)) process.exitCode = 2;
}
