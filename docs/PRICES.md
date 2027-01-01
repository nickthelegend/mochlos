# Check our prices

Run `pnpm check:prices` from the repo after installing dependencies. No wallet or API key is needed.
It reads Stellar testnet and Yahoo Finance directly. Our newest signed tick comes from our own server. The [page](https://mochlos-stellar.vercel.app/prices) gets Yahoo quotes through our
ticks server, which caches each response for a minute. Use the command to bypass that server for the outside quote.

We run all the reporters on one server. Trade's five read Kraken, Gate, Hyperliquid, Aster and Raydium, two or three for each market. The five-minute feed's three read Kraken, Gate and Raydium.
Coinbase or Kraken supplies the dollar conversion. The command checks all five signatures over the full tick
using Trade’s current keys and agreement settings on testnet. It compares six of the 40 markets. It also reads the five-minute stock feed.
Yahoo Finance quotes the underlying shares in USD. Our signed prices include share adjustments, so splits,
reinvested dividends, timing and the token market can all create real gaps.

## Recorded rounds

`pnpm check:prices --history` replaces [prices.json](prices.json) with the public RPC’s retained stock-feed events.
This run covered ledgers 6,407,748 through 6,528,707. There were 2,013 rounds from December 23 at 21:50
through December 30 at 21:45 UTC, 2026. Three five-minute slots had no event.

| Market | Compared | No comparison | Median gap | Largest gap | Worst transaction |
|---|---:|---:|---:|---:|---|
| SPY | 271 | 1742 | 0.0211% | 0.1075% | [1cb351f5](https://stellar.expert/explorer/testnet/tx/1cb351f527804e74b4dba32a70dff45dff56ca74c4d45f3a6c25cedba7449ec2) |
| QQQ | 273 | 1740 | 0.0385% | 0.1453% | [8090f50c](https://stellar.expert/explorer/testnet/tx/8090f50c7a2786dcd314d3ee72612c9cf501415255cbc758af6c166ef3c4e2a8) |
| GLD | 271 | 1742 | 0.0344% | 0.1496% | [d389795d](https://stellar.expert/explorer/testnet/tx/d389795deae5479f379fc51774c8d91a0a8f59a02799a7ec3a664865a53dacd6) |
| NVDA | 273 | 1740 | 0.0309% | 0.2632% | [05d49fd6](https://stellar.expert/explorer/testnet/tx/05d49fd6116a07f15114c3dacd6c9914e2661251990e8ce78b652b6ba97a9584) |
| AAPL | 273 | 1740 | 0.0438% | 0.1641% | [a11afa4a](https://stellar.expert/explorer/testnet/tx/a11afa4a8d43d0ee374865e781808403a4e70df9289bfbd8fd0261e0c54e7e88) |
| TSLA | 273 | 1740 | 0.0326% | 0.3573% | [10758a44](https://stellar.expert/explorer/testnet/tx/10758a44a607848b2e73d9c9fa8f9e07f8875fa55196837787d5ebcaf6ae272c) |

We matched each stored slot to the [Yahoo Finance minute open](https://query1.finance.yahoo.com/v8/finance/chart/TSLA?range=7d&interval=1m)
at that exact timestamp. The [reporter](../packages/reporter/src/cli.ts) normally asks eight seconds into the
slot and can retry later. Each JSON pair holds the contract integer (divide by 10¹⁴) and the outside USD open,
or null. Per market, 1,740 rounds fell outside regular hours. SPY and GLD also lacked bars at 17:50 and
17:55 UTC on December 24. No previous price fills a gap.

The table uses absolute differences as a percentage of the outside price. Across 1,634 comparisons,
the largest was TSLA on December 29 at 14:30 UTC, $384.32 against $385.698. Rounding 0.3573% up
to the next tenth gives the **0.4% alert limit**. This short sample cannot establish a safe bound.
Live comparisons use Yahoo’s latest regular trade. A five-minute feed can lag a fast move.

## Reading the live check

The command shows signed gaps, positive when ours is higher. Regular hours follow the app’s New York
calendar. We allow 30 seconds for ticks, ten minutes for feed slots and two minutes for Yahoo.
A missing, stale, future or out-of-session price gives **no comparison**. Exit 1 means a gap above
the limit in either direction or a failed signature check. Exit 2 means incomplete, including closed markets.
Exit 0 requires every comparison. Alerts take precedence.

[Reflector FX on testnet](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W)
does carry XAU. We multiply dollars per ounce by 0.09158379 ounces per GLD share from
[SPDR’s December 29 archive](https://api.spdrgoldshares.com/api/v1/historical-archive?product=gld&exchange=NYSE&lang=en).
This estimate drifts as the fund pays expenses. Reflector can re-stamp unchanged gold prices.
The command requires an observable change within ten minutes. All 21 readings returned during the check were identical.
