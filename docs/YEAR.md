# A year of real prices

`pnpm year` puts $1,000 in a fund and $1,000 in an ordinary loan with the same leverage, at every midnight UTC of one year, and
holds both for 7 and for 30 days. It is a test on past prices. It is not a record of the funds, which are a week old, and not a
promise.

Run on Dec 23 2026 on a Mac, for 2025-12-23 to 2026-12-23, on Coinbase's 15-minute closes. Money is the median of its group.

| Fund | Held | Loan liquidated | Fund liquidated | Loan was liquidated: fund, loan | Loan lasted: fund, loan | Loan ended higher | Holds that don't overlap: loan liquidated |
|---|---|---:|---:|---|---|---:|---:|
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

## What it says

- An ordinary 3x loan held for a month was liquidated in about a third of the holds. The fund never was.
- That safety has a price. When the loan lasted, it ended higher almost every time. A fund sells after a fall and buys after a rise,
  and pays for each trade.
- "Never liquidated" is not "didn't lose". In the holds that broke the 3x XLM loan, the fund kept $391 of $1,000.
- Blend's auction is a large part of the difference. In the 30-day holds it took a median of $130 to $162 from each loan it
  liquidated, depending on the fund.

## Its limits

- **The holds overlap.** A 30-day hold shares 29 days with the next one, so 336 holds are not 336 tests. The last column has the ones
  that share nothing: 12 months, 52 weeks.
- **One year, three coins, one direction.** XLM fell 47.6%, BTC 45.8% and ETH 48.6%.
- **Somebody levels the fund at every 15-minute price.** On testnet nobody has to, and on some days nobody did. A fund that isn't
  levelled in a crash can be liquidated like the loan.
- **No interest, on either side.** Blend's auction is counted, with the rule checked on a real liquidation ([TESTING.md](../TESTING.md#testnet-suites)).
- **Closes only.** What happened inside 15 minutes is not seen, and Coinbase had gaps of up to 150 minutes.
- **No gold.** Coinbase doesn't trade it.

## How it runs

The rules of each fund (band, emergency line, fees, Blend's limits) are read from the stress contract on testnet. The replay is the
one behind the stress slider, compared number by number with that contract ([stress.ts](../packages/sdk/src/stress.ts)). The code is
[year.ts](../packages/keeper/src/year.ts). `pnpm year --to 2026-11-30` runs the year that ended on another day.
