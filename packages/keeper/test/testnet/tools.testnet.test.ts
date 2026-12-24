/** Every read-only agent tool, called for real against Stellar testnet. No key, no transaction. */
import { describe, expect, it } from "vitest";
import { TESTNET } from "@mochlos/sdk";
import { runTool, tools } from "../../src/tools.js";

const admin = TESTNET.d.admin;
type Row = Record<string, unknown>;

const calls: [string, unknown, (r: never) => void][] = [
  ["trade_markets", {}, (r: { markets: Row[]; pool: Row }) => {
    expect(r.markets.map((m) => m.ticker)).toEqual(expect.arrayContaining(["SPY", "QQQ", "GLD", "NVDA", "AAPL", "TSLA"]));
    expect(r.pool.free as number).toBeLessThanOrEqual(r.pool.usdc as number);
  }],
  ["quote_trade", { ticker: "SPY", long: true, stake_usdc: 100, leverage: 5 }, (r: Row) => {
    expect(r.size_usd).toBe(500);
    expect(r.fee_to_open_usdc).toBe(0.25);
    expect((r.largest_stake_now_usdc as { long: number }).long).toBeGreaterThan(100);
    expect(r.liquidated_at as number).toBeLessThan(r.price_now as number);
  }],
  ["positions", { address: admin }, (r: { open: Row[] }) => expect(Array.isArray(r.open)).toBe(true)],
  ["list_funds", {}, (r: Row[]) => expect(r.length).toBe(13)],
  ["get_fund", { fund: "SPY3L" }, (r: Row) => expect(r.leverage as number).toBeGreaterThan(2)],
  ["stress_fund", { fund: "BTC3L", multiplier: 6 }, (r: Row) => {
    expect(r.fund_end_usd as number).toBeGreaterThan(0);
    expect(new Date(r.from as string).getTime()).toBeLessThan(new Date(r.to as string).getTime());
  }],
  ["holdings", { address: admin }, (r: Row) => expect(r).toHaveProperty("XLM3L")],
  ["get_price", { asset: "SPY" }, (r: Row) => {
    expect(r.price_usd as number).toBeGreaterThan(100);
    expect(r.source).toMatch(/^SPYx, the tokenized S&P 500 ETF: median of Kraken, Gate and Raydium/);
  }],
  ["get_price", { asset: "EUR" }, (r: Row) => expect(r.price_usd as number).toBeGreaterThan(0.5)],
  ["quote_note", { market: "EUR", up: true, leverage: 3, cap_pct: 2, notional_usdc: 100, tenor_hours: 24 }, (r: Row) => {
    expect(r.max_payout_usdc as number).toBeCloseTo(6, 4);
    expect(r.premium_usdc as number).toBeLessThan(6);
  }],
  ["quote_note", { market: "NVDA", up: false, leverage: 3, cap_pct: 3, notional_usdc: 100, tenor_hours: 24 }, (r: Row) => expect(r.max_payout_usdc as number).toBeCloseTo(9, 4)],
  ["get_vault", {}, (r: Row) => expect(r.free as number).toBeLessThanOrEqual(r.usdc_held as number)],
  ["get_note", { id: 1 }, (r: Row) => expect(r.market).toBe("XLM")],
  ["keeper_check", {}, (r: unknown) => expect(r).toBeTruthy()],
  ["run_keeper", {}, (r: Row) => expect(r.enabled).toBe(false)],
];

describe("agent tools on testnet", () => {
  for (const [name, input, check] of calls) it(`${name} ${JSON.stringify(input)}`, async () => check((await runTool(name, input)) as never));
  it("covers every tool the agent has", () => expect(new Set(calls.map((c) => c[0]))).toEqual(new Set(tools.map((t) => t.name))));
});
