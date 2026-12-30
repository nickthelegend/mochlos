# Mochlos: Stellar Hacks, Full Orbit

Text for the submission form. Nothing of Mochlos existed before the hackathon opened on Dec 14 2026: the first commit is Dec 17.
What was built when, with commits: [docs/HISTORY.md](docs/HISTORY.md).

## Name

Mochlos

## One line

Up to 20x on ETFs and stocks, on Stellar.

## What it does

- **Trade.** Long or short on SPY, QQQ and GLD with up to 20x, on NVDA, AAPL and TSLA with up to 10x, day and night. An order fills at
  the first price signed after it. The most you can lose is your stake: at 20x a move of 4.4% against you takes about nine tenths of it,
  and a jump can take all. The most you can win is locked in the pool before the position opens.
- **Cover.** You hold $1,000 of SPY: one tap opens the short that matches it. It takes a rise away too. On 2,190 past windows of thirty
  days on six markets, Cover at 2x ended $37 down each time, which is its fees. From 3x it can end early and do worse than no Cover
  ([docs/COVER.md](docs/COVER.md)).
- **Share changes.** Our reporters adjust the price for splits and reinvested dividends before they sign, and pause a market that doesn't
  match. The guard runs there, not in the contract. Three real splits and a crash are replayed in [docs/SPLITS.md](docs/SPLITS.md).
- **Check our prices.** [/prices](https://mochlos-stellar.vercel.app/prices) and `pnpm check:prices` hold them against Yahoo Finance: 1,634
  matched prices in regular hours from Dec 23 to 30, largest gap 0.36% ([docs/PRICES.md](docs/PRICES.md)).
- **Try to cheat.** [/cheat](https://mochlos-stellar.vercel.app/cheat) sends seven attempts to the live contract, which refuses each in a
  real transaction.
- **3x tokens.** 3x SPY, 3x QQQ, 3x NVDA and −2x QQQ. Hold one token; the contract holds a Blend loan for everyone in the fund and resets
  it once a day, and at once when it leaves its band. Then come 3x XLM, BTC and ETH, −2x XLM and BTC, and 2x gold. You never get a margin
  call; the fund itself can be liquidated, and you can lose most of it.
- **Capped notes.** Pay a small premium for "SPY up to +2% by tomorrow, at 3x". The premium is the most you can lose and the whole
  payout is locked before you sign. 27 markets: SPY, QQQ, NVDA, AAPL, TSLA and GLD first.
- **A stress slider.** It replays the day SPY fell 4.9%, with bigger moves, through the contract's own rebalance math, next to an
  ordinary 3x loan.
- **A year next to a loan.** A test on the last year of real prices, from before the funds existed, held for 30 days from every midnight:
  no fund was liquidated. An ordinary 3x loan on NVDA was, in 45 of 336 holds; on SPY and QQQ none was, and it mostly ended a little
  higher. The holds overlap, and somebody has to level the fund. The fund is a simpler way to hold 3x, not a way to earn more.
- **A keeper in the browser.** Levelling a fund is a public call that pays the caller. One button makes a testnet wallet and does it.
- **An agent.** A Claude Haiku chat that answers from live contract reads, with every tool call shown.

## The price

SPYx, the tokenized S&P 500 ETF: median of Kraken, Gate and Raydium. We run the three reporters. On mainnet: Pyth Pro.

## What it adds on Stellar

- Leverage on a stock's or an ETF's price, long or short, or as a token you can hold and pass on.
- A price feed for tokenized shares on Soroban that takes a price only when two of three signed reports agree within 1%.
- Capped leverage priced on chain. The contract works out the premium from how much the feed's own prices moved, not from an
  off-chain quote.

DTC-tokenized assets are "expected to become available on the Stellar network in the first half of 2027"
([stellar.org](https://stellar.org/case-studies/dtcc)). Russell 1000 stocks, index ETFs and U.S. Treasuries are named there as examples
under consideration. Mochlos would be a leverage layer for such tokens.

## Built with

Soroban (soroban-sdk 30), Blend v2, Reflector (SEP-40), SEP-41 tokens, Stellar Wallets Kit, TypeScript, React, Claude Haiku. Prices of
the tokenized shares: the public APIs of Kraken, Gate and Raydium.

## Who it is for

- Traders who want leverage on a stock or an ETF, up or down.
- People who want 3x without watching a loan.
- People who want upside on a stock, a coin or a currency with a known worst case.
- USDC holders who want to earn premiums, with every payout locked up front.

## Others in this space

On other chains, Hyperliquid, Ostium and Veranta offer leverage on stocks, ETFs or indices. Also moor.fund (leverage tokens on Solana devnet), Roster Finance (capped stock leverage on Solana), Turbolong (Blend loops on Stellar
mainnet, vaults with a share token on testnet), OrbitSpread (collateralised option spreads on Stellar).

## What is not real yet

- Test money. The trading pool, the lenders, the swap desks' stock and most of the notes vault are ours. The first trades and the first
  purchases of funds and notes are our own tests.
- SPY, QQQ, NVDA, BTC, ETH and gold inside the funds are test tokens we issue, with no claim on a real share or coin.
- We run all three price reporters, on one server. With two of their keys somebody could open, close and liquidate at any price. For
  these prices, and for the split guard, you trust us. Pyth Pro and RedStone need a paid key.
- Wallets: tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension. xBull, Rabet, Hana and
  Albedo are wired and not tested either.
- No audit, no mainnet.

## Links

- Code: https://github.com/nickthelegend/mochlos
- Live app: https://mochlos-stellar.vercel.app
- On your own computer: `pnpm start`, then open http://localhost:5260/try
- Every transaction: [docs/TRANSACTIONS.md](docs/TRANSACTIONS.md)
- Film: https://mochlos-stellar-film.vercel.app (5 min)
