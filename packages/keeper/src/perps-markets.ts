// One line of JSON for each market, as `set_market` of the trade contract takes it. scripts/perps-markets.sh sends them.
import { PERP_MARKETS } from "@mochlos/sdk";
for (const m of PERP_MARKETS)
  console.log(JSON.stringify({ largest_bps: m.largestBps, max_leverage: m.maxLeverage * 100, net_bps: m.netBps, spread_bps: m.spreadBps, ticker: m.id, tolerance_bps: m.toleranceBps, total_bps: m.totalBps }));
