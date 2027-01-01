# Mochlos
[![CI](https://github.com/nickthelegend/mochlos/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nickthelegend/mochlos/actions/workflows/ci.yml) [![Security scan](https://github.com/nickthelegend/mochlos/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/nickthelegend/mochlos/actions/workflows/codeql.yml) [![Tests 617](https://img.shields.io/badge/tests-617-blue)](#working-tests) ![Stellar testnet](https://img.shields.io/badge/Stellar-testnet-3452ad) [![MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**Trade ETFs and stocks with leverage, on Stellar.** 40 markets, long or short, up to 50x, 24/7.

Pick SPY, Nvidia or gold, choose long or short, and set your leverage. A pool of USDC on Stellar, one for each market, pays what you win and keeps what you lose. *Mochlos* (μοχλός) is Greek for "lever".

**[Open the terminal](https://mochlos-stellar.vercel.app/trade/SPY)** · [All 40 markets](docs/MARKETS.md) · [How it works](docs/HOW.md) · [Watch the film](https://mochlos-stellar-film.vercel.app) · [For judges](#for-judges) · [Proof on testnet](#proof)

**New here:** an order fills at a price signed after it, and the largest win is locked in the market's pool before the position opens.

It runs on Stellar testnet with test money. Press **Start with test money** and your browser gets a wallet with test USDC.

![The Mochlos terminal: SPY at 50x with its chart, take profit, stop loss and liquidation line, Kraken's order book and the order ticket](docs/media/trade.jpg)

The terminal on January 1, 2027. The book in the middle is Kraken's own, shown for reference: your order goes to the market's pool, not into that book.

## What you can trade

16 ETFs, 21 stocks, and gold and silver in 3 markets.

| Up to | Markets |
|---|---|
| **50x** | SPY, QQQ, gold |
| **25x** | IWM, EWJ, silver, NVDA, AAPL, MSFT, AMZN, GOOGL, META |
| **20x** | XLE, EWY, EWZ, TSLA, AVGO, TSM, NFLX |
| **15x** | EWT, SMH, ORCL, AMD |
| **10x** | TLT, GLD, URNM, DRAM, TQQQ, MU, INTC, PLTR, SPCX, MSTR, COIN, HOOD, CRCL, SNDK |
| **5x** | SOXL, SOXS, KORU |

The more wildly a market moves, the lower its limit. [Every market with its exchanges and the numbers behind its limit](docs/MARKETS.md).

## What you can do

- **Go long or short,** at the market or with a limit order that waits up to 7 days.
- **Set a take profit and a stop loss.** Type them, or drag their lines on the chart.
- **Close 25%, 50% or all of it,** or add margin to move the liquidation line away.
- **Trade day and night.** When the US exchange is closed, trading goes on here, and the page says so.
- **Cover what you hold.** You have $1,000 of SPY elsewhere? One tap opens the short that matches it. It takes a rise away too. [What it would have done on past prices](docs/COVER.md)
- **See it all in Portfolio:** positions, orders and history, each with its receipt on Stellar.
- **Earn:** pick a market and put USDC into its pool, the other side of its trades. It takes in the fees and what traders lose, and pays what they win. So a share can rise or fall. A deposit stays for an hour at least, and 0.1% stays in the pool when you leave.
- **Hedge** what a pool does to you: one button opens the trade that cancels it.
- **Hold 3x in one token.** 3x SPY, 3x QQQ, 3x NVDA, −2x QQQ and six more on coins and gold. The contract runs the loan in [Blend](https://blend.capital), and you never get a margin call. The token itself can lose most of its value.
- **Buy a capped note.** "SPY up to +2% by tomorrow, at 3x", for a small premium. The premium is the most you can lose. There are 27 markets for notes. A vault that anybody can join sells them: it keeps the premiums and pays what the notes win.

## How a trade works

```mermaid
flowchart LR
  ex["Kraken, Gate, Hyperliquid,<br/>Aster, Raydium"] --> rep["Five reporters sign<br/>a price every 10 seconds"]
  you["You<br/>stake, side, leverage"] --> trade["Trade contract<br/>on Stellar"]
  rep --> trade
  trade <--> pool["The market's own USDC pool<br/>pays wins, keeps losses and fees"]
```

1. **You order.** Your stake goes into the contract. The size, the liquidation price and the fees are on screen before you sign.
2. **It opens at the next price.** That price is signed after the ledger that took your order, so nobody can trade on a price they already know. Each market has two or three exchanges. The contract takes the middle of three, or the worse of two for you.
3. **Your win is set aside first.** You can win up to five times your stake, or half the position if that is less. The pool locks that sum before the position opens.
4. **You close, or a line does it:** your take profit, your stop loss, or the liquidation. A liquidation needs two prices past the line, 10 to 60 seconds apart. You can never owe more than your stake.

| Per $100 of stake | 10x | 20x | 50x |
|---|---:|---:|---:|
| Liquidation starts with a move against you of | 9.4% | 4.4% | 1.4% |
| You then get back | $0–$5 | $0–$10 | $0–$25 |
| Opening and closing cost, together | $1 | $2 | $5 |
| Every hour costs | $0.05 | $0.10 | $0.25 |
| SPY longs liquidated within a day, of 365 | 0 | 1 | 42 |
| QQQ longs liquidated within a day, of 365 | 0 | 4 | 77 |

The last two rows open a position at midnight UTC on each day of the year to December 24, 2026, and follow Gate's hourly highs and lows. `pnpm year:trade` prints them for thirteen markets and every leverage. **50x is for hours, not for days.** A price that jumps can take the whole stake at once.

[All the rules, limits and fees](docs/HOW.md#trade) · [Where the prices come from](docs/STOCK-PRICES.md)

## A pool for each market

Every market has its own USDC pool. Put USDC behind Nvidia, and you take in what Nvidia's traders pay and lose, pay what they win, and have nothing to do with the other 39.

**Hedge** is one button on a pool's page. It shows how far you are long or short through your part of the pool, and opens the trade that cancels it.

The page has traded this way since January 2, 2027 (18:44 UTC on January 1), in [`CCWV…6RBQ`](https://stellar.expert/explorer/testnet/contract/CCWVORPVP75WE45CXIRLNWT4NBRKGKBKEL4AN7WJCWHY2S4M4ZIR6RBQ). We added it after the event's deadline. Until then one pool stood behind all 40 markets. That contract, [`CDVV…A4WH`](https://stellar.expert/explorer/testnet/contract/CDVVNR7NE6IEHFDSZIBGLYMBZYFCVSSKKZ2G35OLP6OCINQMPRXMA4WH), keeps running for the trades still open in it, and whoever has shares in its pool finds them under Earn as **First pool**.

[How it works, and what a hedge doesn't cover](docs/HOW.md#pools) · [A run through two pools and a hedge, every step with its transaction](TESTING.md#pools)

## On Stellar

| Contract | Address | What it does |
|---|---|---|
| [**Trade, with a pool for each market**](contracts/trade/src/lib.rs) | [`CCWV…6RBQ`](https://stellar.expert/explorer/testnet/contract/CCWVORPVP75WE45CXIRLNWT4NBRKGKBKEL4AN7WJCWHY2S4M4ZIR6RBQ) | Orders, positions, liquidations, signed prices and the USDC pools, for all 40 markets |
| [Trade with one pool](https://github.com/nickthelegend/mochlos/blob/9dce7e4/contracts/trade/src/lib.rs) | [`CDVV…A4WH`](https://stellar.expert/explorer/testnet/contract/CDVVNR7NE6IEHFDSZIBGLYMBZYFCVSSKKZ2G35OLP6OCINQMPRXMA4WH) | The same 40 markets with one pool, on the page until January 2. Still runs for what is open in it |
| [List of reporters](contracts/reporters/src/lib.rs) | [`CB2X…RHCA`](https://stellar.expert/explorer/testnet/contract/CB2XEE6YUZXG3RXYPDJNZXZY4KE4SYLDTNOOFOBM4Q3UG2BSU6EDRHCA) | Who may sign a price. Trade takes a new key a day after it was announced, at the earliest |
| [3x tokens](contracts/fund/src/lib.rs) | [`CDDH…PF2V`](https://stellar.expert/explorer/testnet/contract/CDDHB7Q7EEDDNLP22UPHELTA37SQMR2HZSKLNUD44SJJMK2JKEH3PF2V) 3x SPY · [`CBRS…G7RJ`](https://stellar.expert/explorer/testnet/contract/CBRSYK43EVDMYSIBIS3GG72IN5OVO6IZ7B4RDOCOA6JRC44RU4IVG7RJ) 3x QQQ · [`CAZC…ANNN`](https://stellar.expert/explorer/testnet/contract/CAZCVEQSXD3QXRFPFETDIFJU7VYH4BXYPQR76QG4F5LWRP5BPQ2IANNN) 3x NVDA · [`CD4K…5SIV`](https://stellar.expert/explorer/testnet/contract/CD4KAKO4WL7WC5XQ4B3FU44IWLAZV6LOVTE2WO33F2F3CIFBMFN55SIV) −2x QQQ | A normal Stellar token each. A buy is one transaction: flash loan, swap, collateral |
| [Notes and their vault](contracts/notes/src/lib.rs) | [`CA33…WU25`](https://stellar.expert/explorer/testnet/contract/CA33O4UZDF5J67G2R2Z62FL5AHAFM2RGOVSVAPJAEJRNHP3J26MOWU25) | Prices a note, locks its whole payout, settles it |
| [Stock feed](contracts/stock-feed/src/lib.rs) | [`CCQB…OVLT`](https://stellar.expert/explorer/testnet/contract/CCQBOS2HMYCOQ2UUFDTGZAUP4STS4AD6AFSSYQVFGOHDQST373YBOVLT) | The price of stocks and ETFs for the 3x tokens and the notes, every five minutes, with Reflector's interface (SEP-40) |

35 contracts are on testnet: 28 of ours, earlier versions included, and 7 of Blend's. [All of them](docs/HOW.md#contracts). The first Trade, [`CATN…3TDS`](https://stellar.expert/explorer/testnet/contract/CATN4SB2SZKZBNX3GDVJHTIE37ETM3FQALK2A42OKIPGYSTOKOD23TDS), with six markets up to 20x, keeps running with its own pool, because [`mochlos-sdk` 0.1.0 on npm](#trade-from-your-own-code) trades there.

## For judges

| | |
|---|---|
| Try it | Open [/trade/SPY](https://mochlos-stellar.vercel.app/trade/SPY), press **Start with test money**, then **Long SPY 20x**. It needs no wallet of yours. [/play](https://mochlos-stellar.vercel.app/play) is the same in four steps. |
| Watch it | [The film](https://mochlos-stellar-film.vercel.app), 5 minutes. It shows the version before: six markets, up to 20x. |
| One trade, step by step | 20 USDC long SPY at 50x: [ordered](https://stellar.expert/explorer/testnet/tx/bad7a8e117050d7e86e53d984ef8c6d5920cc94aacb142b942fe6d206af3a6a4), [opened at the next price](https://stellar.expert/explorer/testnet/tx/e70be08e94530abd63e16a2864bf1396cf787c87fc4392ac8d17d0a4d2c9ba6a), [half closed](https://stellar.expert/explorer/testnet/tx/1b7113eba9dc1077f35785c7b81d5440075d631ecfb5217735cb5fe98f08cfee), [the rest closed](https://stellar.expert/explorer/testnet/tx/e5c6010a75f2f30af2b4429c3997fa449e9191cc9c971fe4888ef332ca884dde). 19.00 USDC came back. The price hadn't moved, and the fees were 1.00. |
| What is new here | An order takes a price that is signed [after it](contracts/trade/src/math.rs). The largest win is locked before a position opens. Shares and ETFs, long or short, on a contract written for Stellar. Also 3x SPY held as one token, with the loan run in Blend, and capped notes whose whole payout is locked before they are sold. |
| Working tests | [617 tests](#working-tests), 66 of them with real testnet transactions. [CI](.github/workflows/ci.yml) and a [CodeQL scan](.github/workflows/codeql.yml). |
| Proof | [A transaction for each claim](#proof), and [the full list](docs/TRANSACTIONS.md). |
| Who needs it | [People who want to act while New York is closed](#who-needs-it). |
| Not real yet | Testnet, test money, no audit, and we sign the prices. [In full](#what-is-not-real-yet). |
| Built since December 14 | Nothing of Mochlos existed before December 14. [History](docs/HISTORY.md), from the first commit on December 17, 2026, and what we reused. |

[Three minutes with more detail](JUDGES.md)

## Proof

On January 1, 2027 we opened and closed each of the 40 markets once at its highest leverage, at real prices. [All 40](deployments/perps-proof.jsonl). That was in the contract with one pool, and so are the trades below, unless a row says otherwise. The newer one has the same rules for a trade.

| Claim | On testnet | Code |
|---|---|---|
| An order fills at the next price | [`bad7a8e1`](https://stellar.expert/explorer/testnet/tx/bad7a8e117050d7e86e53d984ef8c6d5920cc94aacb142b942fe6d206af3a6a4) ordered, [`e70be08e`](https://stellar.expert/explorer/testnet/tx/e70be08e94530abd63e16a2864bf1396cf787c87fc4392ac8d17d0a4d2c9ba6a) filled, SPY at 50x | [`fill`](contracts/trade/src/lib.rs#L266) |
| You can close a part | [`9190a290`](https://stellar.expert/explorer/testnet/tx/9190a29095dc247f5e3594f660e787fd4285d3f24cc4fdeb77f8e3fa7b391872) asks for half, [`1b7113eb`](https://stellar.expert/explorer/testnet/tx/1b7113eba9dc1077f35785c7b81d5440075d631ecfb5217735cb5fe98f08cfee) pays it | [`close`](contracts/trade/src/lib.rs#L177) |
| A stock short, with margin added | [`e2c1da30`](https://stellar.expert/explorer/testnet/tx/e2c1da309bc99d8c6f46b5260576f6d893fc5bf6ecbbc76b555970c65c7c5788) NVDA at 25x, [`37552842`](https://stellar.expert/explorer/testnet/tx/3755284244aa4e829506f48501528d88e7c57785222a0af10d2b2370557bab98) 5 USDC more behind it, [`19efabea`](https://stellar.expert/explorer/testnet/tx/19efabeabca2c6b2f9976fd8d9e1aa120593b43e1bbc4b0ba7a32c8c11dcacd4) closed | [`add`](contracts/trade/src/lib.rs#L223) |
| A stop loss closes by itself | [`8d9be5c9`](https://stellar.expert/explorer/testnet/tx/8d9be5c9a65c2b966fb28a9e58965e0adb82c3d579ff9d93ab3cdd5c2cb674fd) set on QQQ, [`7ec06b88`](https://stellar.expert/explorer/testnet/tx/7ec06b889759edda5d31428a9c64561e892a9b3cd392657af92801ad51bf08d0) reached | [`trigger`](contracts/trade/src/lib.rs#L391) |
| A cancelled limit order comes back in full | [`d77171dc`](https://stellar.expert/explorer/testnet/tx/d77171dc7b6524155f1ba52064f9f06c34b3da947582ac86d9dab224a9de3f2b) AAPL, [`d2b96d54`](https://stellar.expert/explorer/testnet/tx/d2b96d5405a61ea41bd7df7666e5d40c8def566cdfbb185a25e9a3a7cd070793) back | [`cancel`](contracts/trade/src/lib.rs#L204) |
| Anybody can put USDC into a pool | [`74dacb94`](https://stellar.expert/explorer/testnet/tx/74dacb9426c8077842718c70790710323d321727f22d0d336b0cf5d2df54d53c) 200 USDC in, an hour later [`f10f904d`](https://stellar.expert/explorer/testnet/tx/f10f904d37f1abb66382f56aba3102d2ce9473d5f9575f19bec241656e7a5f92) 199.81 out | [`ask_deposit`](contracts/trade/src/lib.rs#L470) |
| One market's pool doesn't touch another's. In the contract with 40 pools | [`fe8e10d9`](https://stellar.expert/explorer/testnet/tx/fe8e10d958732c14873db7db3e45449edc90fe27bbf73d27f831fef58b8a0fe7) a 2,500 USD long against NVDA's pool, [`71be1082`](https://stellar.expert/explorer/testnet/tx/71be1082996fd7eb50a428c4c586c2ef02c718709d2adf5f08e0bfac7bcbcd0e) closed. The other 39 pools held [exactly what we had put in](TESTING.md#pools) | [`pools_test.rs`](contracts/trade/src/pools_test.rs) |
| A hedge cancels what a pool does to you. In the same contract | [`9fd093a1`](https://stellar.expert/explorer/testnet/tx/9fd093a1df9417a3fbea4706304f19aaab6d955d8fd802e0f1185aa414c7d101) 500 USDC into NVDA's pool, [`61b88b6b`](https://stellar.expert/explorer/testnet/tx/61b88b6b291fc8d87ffdff58f2af79f83617e4cc095d87313f802464df01a3e7) the hedge: 250.00 USD long against 250.02 short | [`hedgeOf`](packages/sdk/src/trade.ts) |
| A liquidation needs two prices past the line | [`753a5200`](https://stellar.expert/explorer/testnet/tx/753a520019bd1157d156949e2aa8a185cd4e5691538f1da87a8185b40323b9d4) at 50x. This is a drill, with made-up prices on a second copy of the contract | [`liquidate`](contracts/trade/src/lib.rs#L419) |
| The contract checks every price and signature itself | [an old price](https://stellar.expert/explorer/testnet/tx/06b6e056dda0fd0c63198baa3ef93d45587b8128bdf7068d5081ba78066101d0), [one signature](https://stellar.expert/explorer/testnet/tx/abf75d11d59bfcac6ca7a0bfc6836b9f16be0abbf90d1be00ead32fa49c8b900) and [a wrong signature](https://stellar.expert/explorer/testnet/tx/f656ca0f8fcf2f571745d6f0fb537f969b2cd69561b703484e4e6860cf8f2714) are refused. [All seven checks](SECURITY.md#how-trades-are-checked), or [send them yourself](https://mochlos-stellar.vercel.app/checks) | [`ticks.rs`](contracts/trade/src/ticks.rs) |
| Our prices match the market's | 1,634 prices of the five-minute feed next to Yahoo Finance's, December 23 to 30, on six markets: at most 0.36% apart. [How](docs/PRICES.md), and [live](https://mochlos-stellar.vercel.app/prices) | [`check-prices.ts`](packages/reporter/src/check-prices.ts) |
| A buy of 3x SPY is one transaction | [`a065e18a`](https://stellar.expert/explorer/testnet/tx/a065e18a04a3794e4dd9a38f68f42879ada84f30b661bbe1963a6cb4b1d879d1) with 20 USDC, [`3957c4b4`](https://stellar.expert/explorer/testnet/tx/3957c4b4ca731f6775ab9550e87a814818bf1fa723defae96cc6ea744150b007) sold | [`mint`](contracts/fund/src/lib.rs#L270) |
| Anyone can put a 3x token back on target and is paid for it | [`5df4645f`](https://stellar.expert/explorer/testnet/tx/5df4645f0862124d99baafaa0f121e55a3042e56878cc829d910cbf49f38d8b8) from 3.02x to 3.00x for 0.0093 USDC | [`rebalance`](contracts/fund/src/lib.rs#L343) |
| A note locks its whole payout before it is sold | [`23704d7f`](https://stellar.expert/explorer/testnet/tx/23704d7f0037f255c8688666702c34ddab107fe6f53c55c516449995043daf45) SPY, ten minutes, [`90887a7f`](https://stellar.expert/explorer/testnet/tx/90887a7f18348c6b5cec61ba42ca0a9f81c575bb02f5d99ad0bfd1e6006cfe69) paid out | [`buy`](contracts/notes/src/lib.rs#L343) |
| The contracts on testnet are this source | All 35 compared byte for byte on January 1, 2027 | [`verify-code.ts`](packages/keeper/src/verify-code.ts) |

## Working tests

| Suite | Tests | Command | What it checks |
|---|---:|---|---|
| Contracts, in Rust | 206 | `pnpm test:contracts` | Trade and its pools, the 3x tokens on Blend's real contracts, notes, feeds |
| Offline | 345 | `pnpm test` | The SDK's arithmetic, keeper, server, reporters and page |
| On Stellar testnet | 66 | `pnpm test:testnet` | Real transactions from fresh accounts. 65 passed and one was skipped, because no note was due |

No single run has all 617. [TESTING.md](TESTING.md) says which ran when, with what else we tried in the browser and what went wrong.

[CI](.github/workflows/ci.yml) runs the Rust and the offline tests on every push to `main`, and GitHub's CodeQL [scans the code](.github/workflows/codeql.yml). That is a scanner, not an audit.

`pnpm verify` runs the Rust and offline tests, reads the live contracts and compares them with this source. It needs [Rust](https://rustup.rs) and sends nothing; the testnet tests are `pnpm test:testnet`. For [all 35 comparisons](TESTING.md#the-deployed-contracts-are-this-source) it also needs Rust 1.94.0 with `wasm32v1-none`, Stellar CLI 30.1.0 and the full Git history.

## Run it yourself

You need [Node 22 or newer](https://nodejs.org) and git. No keys.

```bash
npm install -g pnpm@10     # if you don't have pnpm
git clone https://github.com/nickthelegend/mochlos && cd mochlos
VITE_TRADE=pools pnpm start   # prints a link; then go to /trade/SPY. Without VITE_TRADE: the contract with one pool
```

The page on your computer uses the same contracts on testnet, and our server's signed prices. [All commands, Docker and deployment](docs/RUN.md)

### Trade from your own code

[`packages/sdk`](packages/sdk/npm/README.md) reads the markets, the signed prices, positions and the pools, and sends trades. Version 0.2.0 in this repository has the 40 markets (`TradePools` with a pool for each, `Trade` with one for all) and isn't on npm yet. On npm is 0.1.0, which trades on the first contract, six markets up to 20x:

```bash
npm install mochlos-sdk @stellar/stellar-sdk
node node_modules/mochlos-sdk/example.mjs trade   # opens and closes a real testnet trade with a new test wallet
```

## Who needs it

- **Somebody who wants to act while New York is closed.** News doesn't wait for the opening bell. Here a position opens at the next price, at night and on weekends too.
- **Somebody who holds SPY and fears a bad week.** [Cover](docs/COVER.md) is a short of the same size.
- **The market.** Perpetuals on stocks, gold and other real things traded $3.16 trillion on 19 venues in the 36 weeks to the end of August 2026, and stocks were 62% of August ([CoinMarketCap's report](https://s3.coinmarketcap.com/uploads/CMC_RWA_Perps_Quarterly_Report_Aug_2026.pdf)). On Stellar we found a market for XLM and none for ETFs or stocks when we looked on December 24, though we may have missed one.
- **How it earns.** 0.05% of the size to open, the same to close, and 0.005% an hour. All of it goes to the market's pool.
- **Where it stands.** On testnet, and nearly all trades are our own tests. Leveraged products on stocks need a licence in many countries. That question comes before a mainnet.

## What is not real yet

- **The money.** Test money on testnet. The 215,000 USDC in the 40 pools, the 300,000 in the pool before them, the lenders, the swap desks' stock and most of the notes vault are ours.
- **The prices are signed by us.** We run all five reporters, one per exchange, on one server. So today you trust us for these prices. When fewer than two exchanges agree, no position opens, none is liquidated, and a close waits. Pyth Pro and RedStone need a paid key.
- **The shares.** A trade follows a price and holds no share: no dividends, no votes. The SPY, QQQ, NVDA, BTC, ETH and gold inside the 3x tokens are test tokens we issue.
- **Trades still open in the contract with one pool** aren't shown on the page any more. Our keeper still closes them at their take profit, stop loss or liquidation.
- **A pool can lose.** Wins are paid from it, and so is any loss beyond a stake.
- **Blend** is Blend's own code, in pools of ours. Its backstop insures nothing.
- **Wallets.** Tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension. xBull, Rabet, Hana and Albedo are wired and not tested either.
- **No audit, no mainnet.**

More, with numbers: [what is real and what is not](docs/REAL.md), and [what can go wrong](SECURITY.md).

## Why Stellar

DTC-tokenized assets are "expected to become available on the Stellar network in the first half of 2027" ([stellar.org](https://stellar.org/case-studies/dtcc)). Russell 1000 stocks, index ETFs and U.S. Treasuries are named there as examples under consideration, not as announced. Mochlos would be a leverage layer for such tokens. Blend's lending and flash loans, which the 3x tokens use, already live here. And it is cheap: filling an order with five signed reports [cost 0.056 XLM](docs/MARKETS.md).

## Built during the hackathon

Nothing of Mochlos existed before December 14, 2026: no code, no contract, no design, no art. [The timeline](docs/HISTORY.md) also names what we reuse: Blend's contracts, the chat's loop and motion helpers from Daka, and the fee handling from Orak.

## Credit

Where things stand on a trade page we learned from [Hyperliquid](https://hyperliquid.xyz), [Veranta](https://www.veranta.xyz) (formerly Avantis) and [Ostium](https://www.ostium.com). The 3x tokens follow [moor.fund](https://moor.fund) (Solana devnet), the notes [Roster Finance](https://roster.finance). On Stellar, [Turbolong](https://turbolong.com) loops Blend positions on mainnet and OrbitSpread sells option spreads. [Blend](https://blend.capital) does all the lending. Kraken, Gate, Hyperliquid, Aster and Raydium publish the prices of the ETFs and shares, [Reflector](https://reflector.network) those of coins, currencies and gold for the 3x tokens and notes. Icons: [cryptocurrency-icons](https://github.com/spothq/cryptocurrency-icons) (CC0), [circle-flags](https://github.com/HatScripts/circle-flags) (MIT), [simple-icons](https://github.com/simple-icons/simple-icons) (CC0). The 3D art was generated with ChatGPT ([docs/ART.md](docs/ART.md)).

MIT © 2026 Nivesh Gajengi. Testnet software, not investment advice.
