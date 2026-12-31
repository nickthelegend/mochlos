# Shares change, positions keep their units

The testnet contracts still receive dollars with 14 decimal places. The change is in both reporting services, for SPYx, QQQx, GLDx, NVDAx, AAPLx and TSLAx. No contract migration or strike adjustment is needed. The tick and stock-feed services on our server have run it since December 30, 2026: their health pages ([trades](https://mochlos-api.201-18-198-162.sslip.io/api/ticks/health), [stock feed](https://mochlos-api.201-18-198-162.sslip.io/api/stock-feed/health)) show each share factor. The guard runs there, not in the contract, so you trust us for it. No split has happened since it went live.

## One unit from opening day

[Kraken and Gate](../packages/reporter/src/sources.ts) quote one displayed share. Gate's USDT is converted to dollars. Raydium quotes USDC for one **raw token**. We convert to dollars and divide by the active number of shares per token. The same Solana account batch supplies the pool, mint and clock. Token-2022 scaled UI amount (extension 25) gives the current multiplier, replacement multiplier and signed Unix effective second. At that second the replacement applies.

For every venue, the [guard](../packages/reporter/src/splits.ts) signs the per-share dollar quote multiplied by the active count and divided by the opening count. Raydium's active count therefore cancels, apart from integer rounding. A $100 share becoming ten $10 shares still quotes $100 to the contracts. A small reinvestment also counts. A 0.1% increase in shares multiplies the per-share price by 1.001, even if ordinary trading masks the ex-dividend move. Nobody receives cash or voting rights here.

The fixed denominators come from the [recorded mint accounts](../packages/reporter/test/unit/fixtures/answers.json) at 18:35 UTC on December 23, 2026, shortly before the opening feed slot at 18:45. Trade opened later with the same counts. A December 30 read found all six still unchanged. We assume no intervening change in that opening interval. Restarting never rebases a position.

| Market | Opening count × 10¹⁴ |
|---|---:|
| SPY | 100976546344806 |
| QQQ | 100468000958320 |
| GLD | 100000000000000 |
| NVDA | 100282009454467 |
| AAPL | 100380230305880 |
| TSLA | 100000000000000 |

## When the reporters stop signing a market

- Each service keeps its own accepted continuous consensus and count. A cold start seeds prices from the existing stock feed. Every new observation compares each available adjusted quote with the last accepted consensus. A residual move **over 20%** of the price two venues agree on pauses that market; one venue alone that is far off is outvoted, as the contract does it. When the count changes by more than 10%, a move of over half that change also pauses it: the price has not followed. A dividend changes the count by a percent or so, which is no more than the price moves by itself, so there only the 20% rule applies. A changed count needs two agreeing books and no quote from before the change.
- A missing mint at startup, or a clock straddling the change, pauses signing. An answer older than the last one (another Solana node, a few seconds behind) counts as no answer. Without an answer the last count is used for up to ten minutes: a split missed in that time still shows as a jump of the price and pauses the market. That allowance stops 60 seconds before an announced change and stays off through 60 seconds after it, and until a fresh post-change read. Old prices are never reused.
- The frozen reference stays in place through a mismatch. Recovery needs **three** consistent observations at least ten seconds apart, each with an advancing Solana clock, the same active count, two venues within 1%, and successive consensus moves within 20%. Scheduled gaps cannot advance the count. A bad price/count pair resets it. A continuing move over 20% with unchanged count needs all three within 1% and no pending change. The jump itself can count as observation one. At 40% or more we require 30 observations instead of three. This allows even a deep crash to resume if the raw pool, both books and the unchanged mint keep agreeing. If the raw pool still trades at the old value, the two per-share books cannot release a large jump by themselves. These thresholds are policy choices, not contract rules.
- Both the ten-second Trade service and five-minute stock-feed service omit the ticker from **every** signed map before signing. Other markets continue. The feed's existing 15% rule still applies. Its retries count as separate observations. Each service atomically replaces its own `SPLIT_STATE` file under its persistent state mount. Preserve those files during updates.
- The Trade page shows the pause time in UTC, and the per-share quote alongside a non-unit continuous price. Gate candles use recorded factor changes before joining. A candle spanning two units is omitted. Lost history can leave historical candles incomparable. Metadata is unsigned for display and coordination. It cannot authorize a trade. Our keeper discards queued and pre-pause price candidates. Signatures already issued remain valid for their contract windows, and an in-flight call cannot be recalled. Notes and funds retain their existing stale-price rules.
- All three keys are ours. A bad mint, delayed notification or a common pricing error can affect all three. This does not address trading halts or independent price verification. The existing `reporter check` candle comparison is per share and needs a factor adjustment when interpreting non-unit periods. Signature and median checks remain valid.

## Reproduce the split and crash cases

Run `pnpm splits` offline with dependencies installed. The [fixture](../packages/reporter/fixtures/splits.json) contains the Yahoo Finance chart URLs, dates, daily OHLC fields and split events fetched December 30, 2026. We undo later splits in the split-adjusted quote closes and round to cents, including the later Tesla 3:1 when reconstructing 2020. We use the same observed close for three venue inputs and translate each historical event ratio into a multiplier change. These dates predate the tokens. The exercise tests the reporter and SDK on actual stock prices, with no claim of historical token quotes or ledger activity.

| Date | Market | Event | Prior close | New close | Continuous | 10× without adjustment | 10× guarded |
|---|---|---|---:|---:|---:|---|---|
| 2024-06-10 | NVDA | 10:1 | $1,208.88 | $121.79 | $1,217.90 | Liquidated | Open |
| 2022-08-25 | TSLA | 3:1 | $891.29 | $296.07 | $888.21 | Liquidated | Open |
| 2020-08-31 | AAPL | 4:1 | $499.23 | $129.04 | $516.16 | Liquidated | Open |
| 2020-09-08 | TSLA | Crash | $418.32 | $330.21 | Paused | Liquidated | Liquidated after recovery |

A $100 stake opens at the prior close with zero spread. The SDK charges its fees and holding cost for elapsed time. For liquidation each observed close is assumed to last two ticks ten seconds apart. Daily closes do not establish intraday survival. Tesla fell 21.06% with no split on September 8. The guard withheld two daily observations and resumed on September 10, while the position was still past its line. Live ticks are ten seconds apart.
