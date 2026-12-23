# A year of real prices

`pnpm year` puts $1,000 in a fund and $1,000 in an ordinary loan with the same leverage, at every midnight UTC of one year, and
holds both for 7 and for 30 days. It is a test on past prices. It is not a record of the funds, which are days old, and not a promise.

Run on Dec 23 2026 at 19:01 UTC, for 2025-12-23 to 2026-12-23, with each fund's rules read from its contract. Stocks and ETFs: Gate's
hourly closes of the tokenized shares SPYx, QQQx and NVDAx. Coins: Coinbase's 15-minute closes. Money is the median of its group.

## Was it liquidated?

| Fund | Held | Loan liquidated | Fund liquidated | Loan was liquidated: fund, loan | Loan lasted: fund, loan | Loan ended higher | Holds that don't overlap: loan liquidated |
|---|---|---:|---:|---|---|---:|---:|
| **3x SPY** | 7 days | 0 of 359 | 0 | - | $999, $1,001 | 299 of 359 | 0 of 52 |
| **3x SPY** | 30 days | 0 of 336 | 0 | - | $993, $999 | 277 of 336 | 0 of 12 |
| **3x QQQ** | 7 days | 0 of 359 | 0 | - | $993, $996 | 271 of 359 | 0 of 52 |
| **3x QQQ** | 30 days | 0 of 336 | 0 | - | $971, $983 | 258 of 336 | 0 of 12 |
| **3x NVDA** | 7 days | 10 of 359 | 0 | $537, $369 | $987, $993 | 256 of 359 | 1 of 52 |
| **3x NVDA** | 30 days | 45 of 336 | 0 | $330, $164 | $1,000, $1,043 | 257 of 336 | 2 of 12 |
| **−2x QQQ** | 7 days | 0 of 359 | 0 | - | $998, $1,003 | 274 of 359 | 0 of 52 |
| **−2x QQQ** | 30 days | 0 of 336 | 0 | - | $993, $1,012 | 265 of 336 | 0 of 12 |
| 3x XLM | 7 days | 28 of 359 | 0 | $593, $416 | $891, $934 | 291 of 359 | 5 of 52 |
| 3x XLM | 30 days | 133 of 336 | 0 | $391, $256 | $864, $1,103 | 208 of 336 | 6 of 12 |
| 3x BTC | 7 days | 22 of 359 | 0 | $566, $392 | $968, $985 | 304 of 359 | 4 of 52 |
| 3x BTC | 30 days | 102 of 336 | 0 | $383, $201 | $1,011, $1,116 | 206 of 336 | 4 of 12 |
| 3x ETH | 7 days | 29 of 359 | 0 | $555, $384 | $961, $989 | 294 of 359 | 5 of 52 |
| 3x ETH | 30 days | 117 of 336 | 0 | $331, $175 | $1,052, $1,210 | 194 of 336 | 4 of 12 |
| −2x XLM | 7 days | 28 of 359 | 0 | $614, $402 | $1,022, $1,074 | 308 of 359 | 3 of 52 |
| −2x XLM | 30 days | 99 of 336 | 0 | $570, $483 | $1,033, $1,270 | 229 of 336 | 3 of 12 |
| −2x BTC | 7 days | 5 of 359 | 0 | $643, $417 | $997, $1,018 | 322 of 359 | 1 of 52 |
| −2x BTC | 30 days | 27 of 336 | 0 | $618, $429 | $936, $1,024 | 261 of 336 | 0 of 12 |

- **On SPY and QQQ no loan was liquidated either.** A plain 3x loan got through that year, and usually ended a little higher than the
  fund. The fund is 3x in one token you can hold and pass on, with no loan to manage. It is not a way to earn more.
- **On NVDA and the coins the loan broke often:** in 45 of 336 months on NVDA and about a third of them on XLM, BTC and ETH. The fund
  never did.
- "Never liquidated" is not "didn't lose". In the months that broke the 3x XLM loan, the fund kept $391 of $1,000.

## What the daily reset costs

The fund trades to stay at its multiple, and a loan that nobody touches doesn't. This is how far the fund ended from the other side,
in dollars per $1,000 after 30 days, over all 336 holds.

| Fund | Against the loan: median | Worst | Best | Of it fees | Of it rebalancing | Against 3x (−2x) each day's move: median | Worst | Resets a month |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 3x SPY | −$4.5 | −$24.2 | +$37.2 | −$2.9 | −$2.1 | −$2.5 | −$11.3 | 26 |
| 3x QQQ | −$8.5 | −$37.9 | +$86.5 | −$4.4 | −$4.4 | −$2.7 | −$14.3 | 28 |
| 3x NVDA | −$25.2 | −$252.1 | +$266.2 | −$9.3 | −$17.0 | −$4.2 | −$26.9 | 32 |
| −2x QQQ | −$10.9 | −$42.5 | +$78.3 | −$5.1 | −$6.2 | −$3.3 | −$16.2 | 31.5 |

- **Fees** are 0.1% to the swap desk and 0.2% to the keeper of what a reset trades. **Rebalancing** is buying after a rise and selling
  after a fall. Each number is a median of its own, so the parts need not add up.
- **Borrowing comes on top.** At 5% a year, which is our assumption and not a measured rate, the fund ends $11.0 (SPY), $11.6 (QQQ),
  $12.1 (NVDA) and $11.1 (−2x QQQ) behind its daily multiple. A plain loan pays about the same interest.

### Why once a day

We measured this before the stock funds existed, with the rules we had planned. The crypto funds may be levelled ten minutes after the
last time, once they have drifted by half a percent. With that rule the stock funds would have traded far more:

| Planned, after ten minutes | Against the loan: median | Worst | Of it fees | Against each day's move: median | Worst | Resets a month |
|---|---:|---:|---:|---:|---:|---:|
| 3x SPY | −$8.4 | −$32.3 | −$6.8 | −$6.9 | −$16.9 | 97 |
| 3x QQQ | −$16.7 | −$56.3 | −$12.2 | −$11.3 | −$26.1 | 152 |
| 3x NVDA | −$41.0 | −$261.6 | −$22.6 | −$20.4 | −$51.1 | 242 |
| −2x QQQ | −$20.8 | −$64.0 | −$14.0 | −$12.9 | −$30.5 | 234 |

| Planned, once a day | Against the loan: median | Worst | Of it fees | Against each day's move: median | Worst | Resets a month |
|---|---:|---:|---:|---:|---:|---:|
| 3x SPY | −$4.5 | −$24.2 | −$2.9 | −$2.5 | −$11.3 | 26 |
| 3x QQQ | −$8.5 | −$37.9 | −$4.4 | −$2.7 | −$14.3 | 28 |
| 3x NVDA | −$25.2 | −$252.1 | −$9.3 | −$4.2 | −$26.9 | 32 |
| −2x QQQ | −$10.9 | −$42.5 | −$5.1 | −$3.3 | −$16.2 | 31.5 |

So the stock funds got the second rule: once a day inside the band, and at once outside it. The final run above, with the rules of the
funds that are on testnet, gives the same numbers. Fewer trades cost less in any year, the medians improved in both halves of this one,
and leveraged ETFs are normally reset once a day too. It is not the cheapest setting we tried: acting only outside the band cost less
still.

## The limits

- **The holds overlap.** A 30-day hold shares 29 days with the next one, so 336 holds are not 336 tests. The last column of the first
  table has the ones that share nothing: 12 months, 52 weeks.
- **One year.** SPY rose 6.7% and QQQ 7.8%. NVDA fell 25.6%, XLM 47.6%, BTC 45.8% and ETH 48.6%.
- **Tokenized shares, not the exchange.** SPYx, QQQx and NVDAx trade around the clock on Gate. Their price can differ from the stock's.
- **Somebody levels the fund at every price:** every hour for the shares, every 15 minutes for the coins. On testnet nobody has to, and
  on some days nobody did. A fund that isn't levelled in a crash can be liquidated like the loan.
- **Closes only.** What happened inside an hour, or 15 minutes, is not seen. Coinbase had gaps of up to 150 minutes, Gate none.
- **No interest in the first table,** on either side. Blend's auction is counted, with the rule checked on a real liquidation
  ([TESTING.md](../TESTING.md#testnet-suites)). It took a median of $130 to $162 from each loan it liquidated.
- **No gold.** Neither series has the price our gold fund uses.

## How it runs

The rules of each fund (band, emergency line, fees, Blend's limits) are read from the stress contract on testnet. The replay is the
one behind the stress slider, compared number by number with that contract ([stress.ts](../packages/sdk/src/stress.ts)). The code is
[year.ts](../packages/keeper/src/year.ts). `pnpm year --to 2026-11-30` runs the year that ended on another day.
