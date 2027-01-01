# The 40 markets

Every market has two or three exchanges behind it, never one. All numbers on this page come from our own recording and from public
candles. The list itself is [`packages/sdk/src/markets.ts`](../packages/sdk/src/markets.ts), and what counts is what the contract says.

## The table

Recorded on Jan 1 2027 from 06:46 to 08:25 UTC, one look every ten seconds, 582 looks. **New York was closed the whole time**, so these are quiet
hours. Every market had a price in every look.

| | | Most leverage | Exchanges | Apart, half the time within | 95 of 100 times within | Largest move in ten seconds | Worst minute since Dec 25 | Liquidation from |
|---|---|---:|---|---:|---:|---:|---:|---:|
| SPY | S&P 500 (SPDR) | 50x | Kraken, Gate, Aster | 0.09% | 0.10% | 0.02% | 0.15% | 1.4% |
| QQQ | Nasdaq 100 (Invesco) | 50x | Kraken, Gate, Aster | 0.03% | 0.06% | 0.06% | 0.22% | 1.4% |
| IWM | Russell 2000 (iShares) | 25x | Gate, Aster | 0.02% | 0.07% | 0.06% | 0.75% | 3.4% |
| EWJ | Japan (iShares) | 25x | Gate, Hyperliquid, Aster | 0.03% | 0.05% | 0.16% | 0.95% | 3.4% |
| XLE | Energy (SPDR) | 20x | Gate, Hyperliquid, Aster | 0.19% | 0.21% | 0.07% | 0.87% | 4.4% |
| EWY | South Korea (iShares) | 20x | Gate, Hyperliquid, Aster | 0.11% | 0.12% | 0.04% | 0.59% | 4.4% |
| EWZ | Brazil (iShares) | 20x | Gate, Hyperliquid, Aster | 0.03% | 0.05% | 0.02% | 0.80% | 4.4% |
| EWT | Taiwan (iShares) | 15x | Gate, Hyperliquid, Aster | 0.04% | 0.07% | 0.05% | 2.20% | 6.1% |
| SMH | Semiconductors (VanEck) | 15x | Gate, Hyperliquid | 0.06% | 0.10% | 0.09% | 2.12% | 6.1% |
| TLT | 20+ year Treasuries (iShares) | 10x | Gate, Hyperliquid | 0.20% | 0.23% | 0.01% | 1.79% | 9.4% |
| URNM | Uranium miners (Sprott) | 10x | Gate, Hyperliquid, Aster | 0.24% | 0.42% | 0.08% | 1.66% | 9.4% |
| DRAM | Memory chips (Roundhill) | 10x | Gate, Hyperliquid, Aster | 0.08% | 0.10% | 0.05% | 2.02% | 9.4% |
| TQQQ | Nasdaq 100, 3x (ProShares) | 10x | Gate, Hyperliquid, Aster | 0.11% | 0.20% | 0.11% | 0.65% | 9.4% |
| SOXL | Semiconductors, 3x (Direxion) | 5x | Gate, Hyperliquid, Aster | 0.08% | 0.11% | 0.13% | 2.10% | 19.4% |
| SOXS | Semiconductors, 3x short (Direxion) | 5x | Gate, Hyperliquid, Aster | 0.04% | 0.05% | 0.13% | 2.40% | 19.4% |
| KORU | South Korea, 3x (Direxion) | 5x | Gate, Hyperliquid, Aster | 0.10% | 0.12% | 0.10% | 2.05% | 19.4% |
| GOLD | Gold, one ounce | 50x | Gate, Hyperliquid, Aster | 0.02% | 0.04% | 0.02% | 0.31% | 1.4% |
| SILVER | Silver, one ounce | 25x | Gate, Hyperliquid, Aster | 0.10% | 0.12% | 0.02% | 0.51% | 3.4% |
| GLD | Gold shares (SPDR) | 10x | Kraken, Gate spot, Raydium | 0.18% | 0.20% | 0.01% | 2.86% | 9.4% |
| NVDA | Nvidia | 25x | Kraken, Gate, Hyperliquid | 0.06% | 0.08% | 0.05% | 0.88% | 3.4% |
| AAPL | Apple | 25x | Kraken, Gate, Hyperliquid | 0.03% | 0.05% | 0.04% | 0.72% | 3.4% |
| MSFT | Microsoft | 25x | Gate, Hyperliquid, Aster | 0.10% | 0.12% | 0.03% | 0.37% | 3.4% |
| AMZN | Amazon | 25x | Kraken, Gate, Hyperliquid | 0.06% | 0.08% | 0.04% | 0.30% | 3.4% |
| GOOGL | Alphabet | 25x | Kraken, Gate, Hyperliquid | 0.11% | 0.14% | 0.05% | 0.55% | 3.4% |
| META | Meta | 25x | Kraken, Gate, Hyperliquid | 0.09% | 0.10% | 0.04% | 0.81% | 3.4% |
| TSLA | Tesla | 20x | Kraken, Gate, Hyperliquid | 0.10% | 0.12% | 0.12% | 0.93% | 4.4% |
| AVGO | Broadcom | 20x | Gate, Hyperliquid, Aster | 0.04% | 0.06% | 0.04% | 0.65% | 4.4% |
| TSM | TSMC | 20x | Gate, Hyperliquid, Aster | 0.10% | 0.13% | 0.03% | 1.02% | 4.4% |
| NFLX | Netflix | 20x | Gate, Hyperliquid, Aster | 0.05% | 0.06% | 0.02% | 1.26% | 4.4% |
| ORCL | Oracle | 15x | Gate, Hyperliquid, Aster | 0.10% | 0.13% | 0.04% | 0.51% | 6.1% |
| AMD | AMD | 15x | Kraken, Gate, Hyperliquid | 0.09% | 0.11% | 0.07% | 1.23% | 6.1% |
| MU | Micron | 10x | Gate, Hyperliquid, Aster | 0.06% | 0.08% | 0.05% | 1.83% | 9.4% |
| INTC | Intel | 10x | Gate, Hyperliquid, Aster | 0.06% | 0.07% | 0.05% | 1.03% | 9.4% |
| PLTR | Palantir | 10x | Gate, Hyperliquid, Aster | 0.05% | 0.08% | 0.05% | 1.40% | 9.4% |
| SPCX | SpaceX | 10x | Kraken, Gate, Hyperliquid | 0.05% | 0.07% | 0.03% | 1.00% | 9.4% |
| MSTR | Strategy | 10x | Kraken, Gate, Hyperliquid | 0.12% | 0.14% | 0.09% | 1.49% | 9.4% |
| COIN | Coinbase | 10x | Kraken, Gate, Hyperliquid | 0.09% | 0.11% | 0.05% | 1.48% | 9.4% |
| HOOD | Robinhood | 10x | Kraken, Gate, Hyperliquid | 0.11% | 0.13% | 0.05% | 0.96% | 9.4% |
| CRCL | Circle | 10x | Kraken, Gate, Hyperliquid | 0.16% | 0.20% | 0.14% | 1.59% | 9.4% |
| SNDK | Sandisk | 10x | Kraken, Gate, Hyperliquid | 0.10% | 0.12% | 0.04% | 1.75% | 9.4% |

- **Apart** is the widest pair among its exchanges. Raydium is missing in GLD's row: it was not part of the recording.
- **Worst minute:** the largest move within one minute in Gate's own one-minute candles from Dec 25 2026, 21:00 UTC to Jan 1 2027. Gate gives no
  older ones. New York was open on four of those days, Dec 28 to 31.
- **Liquidation from:** how far the price has to go against a position right after it opened.

## How the most leverage was chosen

1. **The worst minute is at most half the way to the liquidation line.** Two ticks 10 to 60 seconds apart end a position, so a minute is what it has to live through.
2. **50x only for SPY, QQQ and gold**, which have three exchanges and the calmest minutes.
3. **At most 25x for a single company.** Its price can jump on news while nobody can close, and six calm days say nothing about that.
4. **Funds that already carry 3x inside** (TQQQ, SOXL, SOXS, KORU) get 10x or 5x.

Four days of open exchange are little. Worse minutes than these will come, and then a position can lose its whole stake. It can't lose more.

## How far apart is too far

Two prices count as the same when they are within **0.25%**. It is the same for all markets, on purpose: the quiet recording would have allowed less for most of them,
but on a busy day the exchanges lie further apart, and too tight a limit means no price. On TLT and URNM the widest pair of exchanges was up to 0.23% and 0.43% apart even in quiet hours.
These two lose their price first. Then nothing opens, closes or is liquidated until the exchanges agree again.

**Two exchanges or three.** With three prices a position opens at the middle one. With two it opens and closes at the one that is worse for its owner. IWM, SMH and TLT always have two.
On TLT that costs about 0.20% of the size for opening and closing together, which is about 2% of the stake at 10x, on top of the fees.

**Worse by a little.** On XLE, URNM and TQQQ somebody who pushes one thin book could have moved our price by about as much as both fees cost, or more. So there a position opens 0.07%, 0.16%
and 0.01% worse than the price. GLD opens 0.05% worse, because Gate's book for it is nearly empty at night.

## What the prices are

- **Kraken and Raydium** trade tokens of the share (xStocks). Kraken quotes one share. Raydium quotes the raw token, which grows by its dividends, so its price is divided by the
  token's own multiplier. Gate's spot market for GLD quotes one share too.
- **Gate's other markets, Hyperliquid (trade.xyz) and Aster** show perpetual futures on the share's price. Nobody there holds a share either. Gate's and Aster's are in USDT, which we turn into dollars with
  Coinbase's USDT price.
- **While New York is closed** all of them still trade, with fewer people. The price is then what those people think. It can jump when the exchange opens.
- **A check with the eye.** On Jan 1 2027 at 07:33 UTC all 40 were within 0.8% of New York's last close by Yahoo Finance, except TSLA (1.00% above) and KORU, a fund with 3x inside (2.03% above).
- **GOLD and SILVER** are futures on an ounce of the metal. GLD is a token of the gold fund's share.
- **A split.** A price that moves by more than 20% between two ticks pauses its market until one of us has looked. Nothing opens, closes or is liquidated in that time.
  A real crash of that size pauses it too.

## Every market has its own pool

[The contract the page trades in](HOW.md#pools) has the markets, leverage, exchanges, tolerance and spread of this page. Its limits per position and per market are others than in the contract with one pool, because they count against a pool of
5,000 or 10,000 USDC and not 300,000. They are `own` in [`markets.ts`](../packages/sdk/src/markets.ts).

## What a fill costs

One tick carries five signed reports with 117 prices for all 40 markets. Filling an order with it took 9.2 of the 400 million instructions a transaction may use, and 0.056 XLM, most of it for storing
the new position ([`e70be08e`](https://stellar.expert/explorer/testnet/tx/e70be08e94530abd63e16a2864bf1396cf787c87fc4392ac8d17d0a4d2c9ba6a)). Filling a close cost 0.003 XLM ([`1b7113eb`](https://stellar.expert/explorer/testnet/tx/1b7113eba9dc1077f35785c7b81d5440075d631ecfb5217735cb5fe98f08cfee)). So the prices don't have to be split into groups.

**Every market once.** On Jan 1 2027 we opened and closed each of the 40 at its most leverage with 2 test USDC, at real prices. Opening and closing together cost 0.12% of the size on average, 0.10% of it fees.
The cheapest was CRCL with 0.02%, because its price moved our way, the dearest TLT with 0.30%. [All of them](../deployments/perps-proof.jsonl).

## Before real money

We read public endpoints at the pace their documentation allows. **On a mainnet that is not enough:** Kraken asks for its permission for commercial use, we found no terms page for Aster's data, and Coinbase
restricts what its prices may be used for. A licensed feed such as Pyth Pro would take the place of all of this. We left out OKX, Bitget, Bybit and Binance because their terms rule out a use like ours.
All five reporters are ours, on one server: [whom you trust](STOCK-PRICES.md#whom-you-trust).
