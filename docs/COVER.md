# Thirty days with Cover

**At 2×, where the page starts, Cover held in all 2,190 windows of thirty days we tried** (six markets, 365 start days each). Each of them ended $37 down on $1,000: its fees, and nothing else. Alone, the worst month lost between $92 (SPY) and $411 (NVDA).

**At more leverage it can end early, and then it can be worse than nothing.** A sharp rise liquidates the short; if the price falls back, the shares take the fall without cover. Liquidation returns what remains after fees. At 5× a month of AAPL lost $153.70 with Cover and $102.22 without.

**It isn't free.** $37 a month is 3.7%, and it takes the gains too: in the months the shares rose, you would have kept none of it.

Run `pnpm cover:year`: it works without a network, prints these tables and writes the [page's numbers](../apps/web/src/lib/cover-year.json). Each comparison is $1,000 of shares, alone or with a $1,000 short.

## At 2× ($500 posted)

| Market | Worst alone | Alone lost >5% / >10% | Worst covered at 2× | Covered lost >5% | Months the shares rose | Shares, on average then | Short then | Together then |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| SPY | $92.31 | 25 / 0 | $37.00 | 0 | 193 | +$32.10 | −$69.10 | −$37.00 |
| QQQ | $153.17 | 53 / 11 | $37.00 | 0 | 174 | +$57.85 | −$94.85 | −$37.00 |
| GLD | $163.48 | 121 / 30 | $37.00 | 0 | 140 | +$66.06 | −$103.06 | −$37.00 |
| NVDA | $410.51 | 108 / 56 | $37.00 | 0 | 186 | +$68.69 | −$105.69 | −$37.00 |
| AAPL | $102.22 | 65 / 1 | $37.00 | 0 | 219 | +$63.59 | −$100.59 | −$37.00 |
| TSLA | $272.69 | 128 / 55 | $37.00 | 0 | 154 | +$78.46 | −$115.46 | −$37.00 |

365 overlapping windows a row. No short was liquidated, and none hit its win cap.

## The worst covered month at every leverage

In brackets: how many of the 365 shorts ended early.

| Market | Alone | 2× | 3× | 4× | 5× | 6× | 8× | 10× | 15× | 20× |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| SPY | $92.31 | $37.00 (0) | $37.00 (0) | $37.00 (0) | $37.00 (0) | $37.00 (4) | $72.65 (25) | $49.11 (43) | $65.16 (103) | $71.71 (189) |
| QQQ | $153.17 | $37.00 (0) | $37.00 (0) | $37.00 (0) | $46.80 (15) | $55.40 (23) | $47.67 (52) | $98.18 (81) | $93.46 (159) | $99.81 (200) |
| GLD | $163.48 | $37.00 (0) | $247.07 (7) | $193.54 (18) | $141.22 (24) | $162.20 (48) | $191.99 (88) | $205.06 (150) | $219.37 (202) | $207.16 (232) |
| NVDA | $410.51 | $37.00 (0) | $51.59 (3) | $248.68 (18) | $198.68 (44) | $205.52 (63) | $194.75 (115) | $300.61 (168) | – | – |
| AAPL | $102.22 | $37.00 (0) | $37.00 (0) | $47.82 (4) | $153.70 (15) | $117.21 (37) | $136.37 (108) | $149.02 (162) | – | – |
| TSLA | $272.69 | $37.00 (0) | $83.77 (1) | $80.02 (9) | $181.03 (41) | $342.25 (76) | $313.67 (148) | $289.90 (190) | – | – |

The picture on the page follows the lever: it shows the leverage you chose, or the next higher one in this table.

## What was measured

- The latest 365 completed 30-day holds as of December 30, 2026. Entry every midnight UTC December 1, 2025 through November 30, 2026. Exit at the midnight open 720 hours later. Later starts have no complete result yet.
- [Frozen hourly candles](../packages/keeper/fixtures/cover.json.gz) from [Gate](https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=SPYX_USDT&interval=1h), downloaded December 30, 2026. Each of six arrays has 9,457 consecutive open, high, low, close rows from the stored Unix start. [Download script](../packages/keeper/src/download-cover.ts) rejects gaps. USDT counts as USD. This measures token price moves, excluding separate distributions, taxes and currency moves.
- The [shared hourly calculation](../packages/keeper/src/hourly.ts) from `year:trade` uses [SDK arithmetic](../packages/sdk/src/trade.ts) with zero spread, $0.50 per side and $0.05 per hour. At $5 or less remaining, liquidation pays the remainder floored at zero. The low checks the $500 win cap. After either exit, the shares stay until day 30 without a replacement short.
- Hourly candles cannot establish two signed prices 10–60 seconds apart. Like `year:trade`, we assume the adverse extreme lasts for both, charging through hour end. We check the high before the low. No three-venue fills, execution delays, network fees or pool constraints are simulated. Overlapping windows share many prices. These are historical scenarios, not actual trades or probabilities.
