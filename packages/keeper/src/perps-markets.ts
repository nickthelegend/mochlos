// One line of JSON for each market, as `set_market` of the trade contract takes it. scripts/perps-markets.sh sends them.
//   npx tsx src/perps-markets.ts         for the contract with one pool
//   npx tsx src/perps-markets.ts own     for the one with a pool for each market (scripts/deploy-pools.sh)
//   npx tsx src/perps-markets.ts seeds   what we put into each of those pools: ticker and USDC with 7 decimals
import { PERP_MARKETS } from "@mochlos/sdk";

const [what] = process.argv.slice(2), U = 10_000_000;
for (const m of PERP_MARKETS) {
  const all = { max_leverage: m.maxLeverage * 100, spread_bps: m.spreadBps, ticker: m.id, tolerance_bps: m.toleranceBps };
  const limits = (l: { largestBps: number; netBps: number; totalBps: number }) => ({ largest_bps: l.largestBps, net_bps: l.netBps, total_bps: l.totalBps });
  if (what === "seeds") console.log(m.id, m.own.seed * U);
  else console.log(JSON.stringify(what === "own" ? { ...all, ...limits(m.own), counted: String(m.own.counted * U) } : { ...all, ...limits(m) }));
}
