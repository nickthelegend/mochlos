# Thirty days with Cover

**AAPL lost more in its worst covered month.** The short can end during a rally. If the price falls back, the shares take the fall and the short has already lost money. In five other markets the largest loss was smaller with Cover. A live short also gives up gains and costs $37 over 30 days even at a flat price.

Run `pnpm cover:year` offline with dependencies installed. It prints the results and rewrites the [page data](../apps/web/src/lib/cover-year.json). Each comparison uses $1,000 of shares and, for Cover, another $200 posted for the matching $1,000 short at the page's default 5×. Losses are dollars against the original $1,000 exposure. The two worst months can start on different days.

| Market | Worst alone | Worst covered | Alone lost >5% / >10% | Covered lost >5% / >10% | Short liquidated | Combined losses after liquidation | Average combined result after liquidation |
|---|---:|---:|---:|---:|---:|---:|---:|
| SPY | $92.31 | $37.00 | 25 / 0 | 0 / 0 | 0 | — | — |
| QQQ | $153.17 | $46.80 | 53 / 11 | 0 / 0 | 15 | 14 | −$23.83 |
| GLD | $163.48 | $141.22 | 121 / 30 | 22 / 10 | 24 | 22 | −$81.62 |
| NVDA | $410.51 | $198.68 | 108 / 56 | 28 / 11 | 44 | 37 | −$57.50 |
| AAPL | $102.22 | $153.70 | 65 / 1 | 5 / 2 | 15 | 11 | −$43.87 |
| TSLA | $272.69 | $181.03 | 128 / 55 | 20 / 8 | 41 | 33 | −$50.73 |

Each row has 365 overlapping windows. Of 2,190 shorts, 139 were liquidated. In 117 of those windows the combined result was negative. No short hit its win cap.

## When holding alone made money

Means over the positive holds in each row, including shorts that ended early. The short column includes foregone upside and costs.

| Market | Positive holds | Shares | Short | Together |
|---|---:|---:|---:|---:|
| SPY | 193 | +$32.10 | −$69.10 | −$37.00 |
| QQQ | 174 | +$57.85 | −$93.72 | −$35.86 |
| GLD | 140 | +$66.06 | −$110.71 | −$44.65 |
| NVDA | 186 | +$68.69 | −$110.54 | −$41.85 |
| AAPL | 219 | +$63.59 | −$101.06 | −$37.47 |
| TSLA | 154 | +$78.46 | −$119.12 | −$40.66 |

## What was measured

- The latest 365 completed 30-day holds as of December 30, 2026. Entry every midnight UTC December 1, 2025 through November 30, 2026. Exit at the midnight open 720 hours later. Later starts have no complete result yet.
- [Frozen hourly candles](../packages/keeper/fixtures/cover.json.gz) from [Gate](https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=SPYX_USDT&interval=1h), downloaded December 30, 2026. Each of six arrays has 9,457 consecutive open, high, low, close rows from the stored Unix start. [Download script](../packages/keeper/src/download-cover.ts) rejects gaps. USDT counts as USD. This measures token price moves, excluding separate distributions, taxes and currency moves.
- The [shared hourly calculation](../packages/keeper/src/hourly.ts) from `year:trade` uses [SDK arithmetic](../packages/sdk/src/trade.ts) with zero spread, $0.50 per side and $0.05 per hour. At $5 or less remaining, liquidation pays the remainder floored at zero. The low checks the $500 win cap. After either exit, the shares stay until day 30 without a replacement short.
- Hourly candles cannot establish two signed prices 10–60 seconds apart. Like `year:trade`, we assume the adverse extreme lasts for both, charging through hour end. We check the high before the low. No three-venue fills, execution delays, network fees or pool constraints are simulated. Overlapping windows share many prices. These are historical scenarios, not actual trades or probabilities.
