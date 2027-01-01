# Mochlos
[![CI](https://github.com/nickthelegend/mochlos/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nickthelegend/mochlos/actions/workflows/ci.yml) [![Security scan](https://github.com/nickthelegend/mochlos/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/nickthelegend/mochlos/actions/workflows/codeql.yml) [![Tests 594](https://img.shields.io/badge/tests-594-blue)](#tests) ![Stellar testnet](https://img.shields.io/badge/Stellar-testnet-3452ad) [![MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**Up to 50x on ETFs, gold and stocks, on Stellar.** Long or short on [40 markets](docs/MARKETS.md), day and night: SPY, QQQ and gold up to 50x, NVDA and
AAPL up to 25x, country funds, bonds and uranium up to 5x, 10x, 15x, 20x or 25x. At 50x, liquidation starts around 1.4% against you. Then $0–$25 of each $100 staked comes back.

**Open it: [mochlos-stellar.vercel.app/trade/SPY](https://mochlos-stellar.vercel.app/trade/SPY)**, no wallet needed. Testnet, test
money. **[Watch the film](https://mochlos-stellar-film.vercel.app)** (5 min). *Mochlos* (μοχλός) is Greek for "lever", and the lever is how you set your leverage.

**The contract:** [`CDVV…A4WH`](https://stellar.expert/explorer/testnet/contract/CDVVNR7NE6IEHFDSZIBGLYMBZYFCVSSKKZ2G35OLP6OCINQMPRXMA4WH). **Position 1**, 20 USDC long SPY at 50x:
[`bad7a8e1`](https://stellar.expert/explorer/testnet/tx/bad7a8e117050d7e86e53d984ef8c6d5920cc94aacb142b942fe6d206af3a6a4) asks, [`e70be08e`](https://stellar.expert/explorer/testnet/tx/e70be08e94530abd63e16a2864bf1396cf787c87fc4392ac8d17d0a4d2c9ba6a) opens it at the next price, [`1b7113eb`](https://stellar.expert/explorer/testnet/tx/1b7113eba9dc1077f35785c7b81d5440075d631ecfb5217735cb5fe98f08cfee) closes half and [`e5c6010a`](https://stellar.expert/explorer/testnet/tx/e5c6010a75f2f30af2b4429c3997fa449e9191cc9c971fe4888ef332ca884dde) the rest. 19.00 USDC came back: the price hadn't moved, and the fees were 1.00.

## For judges

| | Where to look |
|---|---|
| Try it | Open [/play](https://mochlos-stellar.vercel.app/play) and press **Get it** under **Get test money**. Allow about a minute, with no existing wallet or real money needed. |
| Watch it | [Watch the Mochlos film](https://mochlos-stellar-film.vercel.app). |
| What runs on Stellar | [27 Mochlos contracts](deployments/testnet.json) are on testnet, including earlier versions. Start with [Trade and its pool](https://stellar.expert/explorer/testnet/contract/CDVVNR7NE6IEHFDSZIBGLYMBZYFCVSSKKZ2G35OLP6OCINQMPRXMA4WH). |
| Working tests | [594 cases](TESTING.md) across runs, with 198 Rust, 330 offline and 66 testnet cases including one skip. Run `pnpm verify` for the [CI test suites](.github/workflows/ci.yml) and live reads, then [run testnet separately](#tests). |
| Proof | [Follow a trade](#proof) or run `node scripts/tx-table.mjs` to check every distinct hash in [the transaction log](deployments/testnet-txs.jsonl) on Horizon and rewrite [the table](docs/TRANSACTIONS.md). |
| Innovation | [Trade](docs/HOW.md#trade) prices market orders on a later signed tick and reserves the maximum win before opening. Liquidation needs two prices past the line. |
| Who needs it | Traders who want stock prices at night and on weekends, and [holders of SPY who fear a fall](docs/COVER.md). [How big that market is](#who-needs-it). |
| Not real yet | We use test money, hold no real shares and run all price reporters on one server. [Full limits](#what-is-not-real-yet). |
| Built since December 14 | [History](docs/HISTORY.md) starts December 17, 2026, with 338 commits through `474e39b`. We reuse Blend contracts, Daka’s chat loop and motion helpers, and Orak’s fee handling. |

![Mochlos: a 20x long on SPY, with its lever, live from testnet](docs/media/trade.jpg)

> **The price.** Each market has two or three of Kraken, Gate, Hyperliquid, Aster and Raydium. Trade uses the median of three that agree. With two you get the worse one. We run all five reporters. On mainnet: Pyth Pro.
>
> **The other side.** A pool of USDC, on testnet ours plus anyone's who joins. No real share is bought or sold.

## Who needs it

- **The market.** Perpetuals on stocks, gold and other real things traded $3.16 trillion on 19 venues in the 36 weeks to the end of August 2026, and stocks were 62% of August ([CoinMarketCap's report](https://s3.coinmarketcap.com/uploads/CMC_RWA_Perps_Quarterly_Report_Aug_2026.pdf)). On Stellar we found a market for XLM and none for ETFs or stocks when we looked on December 24, though we may have missed one.
- **The weak point.** The same report tells of August 18: one wrong price from one Korean venue liquidated $57 million across 960 accounts. Trade asks two or three exchanges per market. A price more than 0.25% away from the others normally [doesn't count](docs/STOCK-PRICES.md#every-ten-seconds-for-trades), and a liquidation needs two prices past the line. All reporters are still ours, so today you trust us for that.
- **Who.** Somebody who wants to act on SPY while the exchange in New York is closed, and somebody who holds SPY and wants [cover](docs/COVER.md) for a week.
- **How it earns.** 0.05% of the size to open, the same to close and 0.005% an hour. All of it goes to the pool, so to whoever puts USDC in.
- **Where it stands.** On testnet, and nearly all trades are our own tests. Leveraged products on stocks need a licence in many countries. That question comes before a mainnet.

## Try it in 60 seconds

**`pnpm verify` compares all 34 contracts on testnet byte for byte: 27 of ours with this source, 7 of Blend's with the
hashes Blend publishes.** [What it needs](#tests)

**[/play](https://mochlos-stellar.vercel.app/play) is the short way:** four buttons for money, a long at up to 20x, closing it, and an attack that is refused. No
wallet of yours. Each transaction has a testnet receipt. Play checks SPY, QQQ and GLD in that order. It looks for four visible
price changes in three minutes, then keeps the same ETF. If all are quiet, it picks the most active eligible ETF. Reloading
resumes a waiting or open $10 long in this wallet. Or open [/trade/SPY](https://mochlos-stellar.vercel.app/trade/SPY), or run it yourself with Node 22 or newer. No keys.

```bash
npm install -g pnpm@10     # if you don't have pnpm
git clone https://github.com/nickthelegend/mochlos && cd mochlos
pnpm start                 # prints a link; then go to /trade/SPY
```

1. **Press "Or use a test wallet".** A testnet key in your browser, with test money.
2. **Pull the lever and press Long SPY.** The stake, the size, the liquidation price and the fees are on screen before you sign.
3. **Wait for the next eligible price.** In [the recorded runs](TESTING.md#the-trade-page-by-hand-and-by-script) opening took about 20 seconds. Watch the result, drag a stop loss on the chart, close a part or all of it.
4. **Try to cheat:** [/cheat](https://mochlos-stellar.vercel.app/cheat) sends an old price, a false split and five more to the live contract, which refuses each in
   a real transaction. `pnpm cheat` does it from a terminal.
5. **More:** [/try](https://mochlos-stellar.vercel.app/try) buys 3x SPY (or 3x QQQ if SPY runs short), replays a bad day and lets you level a fund when one is due.

## What it does

- **Trade.** 2x to 50x on 40 markets, long or short, market or limit, with take profit and stop loss. A market order fills at a price signed after the ledger that took it,
  so nobody can trade on a price they already know. A resting limit must reach its price first, then fills on a later tick. A liquidation needs two
  prices past the line. The most you can win is locked in the pool before the position opens, so the money for a win is there before it is needed.
  [The rules](docs/HOW.md#trade)
- **Trade charts.** The 1m and 5m candles say **Ours**. They show the middle of our signed prices, including the current tick.
  With two prices, the side of the trade determines the fill. The ticks server keeps up to six hours of medians in memory.
  After a restart, gaps stay empty. With an older server, short charts build from ticks the page receives. Longer intervals say
  **Gate**. The 24h change compares our price with Gate’s implied price a day ago, derived from its last trade and rolling change.
- **Share changes.** [Replay three stock splits and a crash](docs/SPLITS.md) with `pnpm splits`. Our reporters adjust for splits and
  reinvested dividends before they sign. The guard runs there, not in the contract. No split has happened since it went live.
- **Cover.** You hold $1,000 of SPY: [/cover](https://mochlos-stellar.vercel.app/cover) requests a matching short in one tap, and shows first what a fall of 5% or 10%
  leaves of both, costs included. It takes a rise away too, and it ends on liquidation or at the win cap.
  Tried on [2,190 past windows of thirty days](docs/COVER.md) (`pnpm cover:year`): at 2× each one ended $37 down on $1,000, its fees and no more. From 3× it can end early, and at 5× a month of AAPL was worse with it than without.
- **Open while the exchange is closed.** The page says when Nasdaq or NYSE Arca is, by the [app’s calendar](packages/sdk/src/hours.ts), and where the price comes from then.
- **3x tokens.** 3x SPY, 3x QQQ, 3x NVDA and −2x QQQ, each one token you can hold and pass on, with no loan to manage. You never get a
  margin call; the fund itself can be liquidated. The stock funds can reset daily with enough drift, or sooner outside their band. Coin and gold funds have a shorter schedule.
- **Capped notes.** Pay a small premium for "SPY up to +2% by tomorrow, at 3x". The premium is the most you can lose. 27 markets.
- **Anyone can be the keeper.** Filling an order, a liquidation and levelling a current fund can pay the caller. [Our keeper](docs/REAL.md#our-own-keeper) runs too. If it stops, another caller must act.

[How it works, with the rules and every contract](docs/HOW.md).

## How often high leverage would have ended in a day

**At 50x, often.** A position opened at midnight UTC on each of the 365 days to Dec 24 2026: on how many of them it would have been liquidated before the
next midnight, by Gate's hourly highs and lows. The [replay](packages/keeper/src/hourly.ts) assumes the extreme lasted for both ticks and uses zero spread.

| | SPY 50x | SPY 20x | QQQ 50x | QQQ 20x | AAPL 25x | AAPL 10x | NVDA 25x | NVDA 10x | TSLA 20x | TSLA 10x |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Long | 42 | 1 | 77 | 4 | 8 | 1 | 55 | 3 | 27 | 3 |
| Short | 28 | 0 | 66 | 1 | 14 | 0 | 47 | 3 | 29 | 0 |

It is a count of past prices, not a promise, and not a way to earn more: `pnpm year:trade` prints it
for every leverage and thirteen of the 40 markets. The 3x tokens next to a plain 3x loan for the year to Dec 23: [docs/YEAR.md](docs/YEAR.md). On SPY and QQQ the loan got
through too, and mostly ended a little higher.

## Proof

| Claim | On testnet | Code |
|---|---|---|
| A market order fills at its next eligible tick | [`bad7a8e1`](https://stellar.expert/explorer/testnet/tx/bad7a8e117050d7e86e53d984ef8c6d5920cc94aacb142b942fe6d206af3a6a4) asked, [`e70be08e`](https://stellar.expert/explorer/testnet/tx/e70be08e94530abd63e16a2864bf1396cf787c87fc4392ac8d17d0a4d2c9ba6a) filled it, SPY at 50x | [`fill`](contracts/trade/src/lib.rs#L264) |
| A close request pays on its eligible tick | [`9190a290`](https://stellar.expert/explorer/testnet/tx/9190a29095dc247f5e3594f660e787fd4285d3f24cc4fdeb77f8e3fa7b391872) asked for half, [`1b7113eb`](https://stellar.expert/explorer/testnet/tx/1b7113eba9dc1077f35785c7b81d5440075d631ecfb5217735cb5fe98f08cfee) paid | [`close`](contracts/trade/src/lib.rs#L175) and [`fill`](contracts/trade/src/lib.rs#L264) |
| A short, more margin, a stop loss, a cancelled limit order | [`e2c1da30`](https://stellar.expert/explorer/testnet/tx/e2c1da309bc99d8c6f46b5260576f6d893fc5bf6ecbbc76b555970c65c7c5788) NVDA short at 25x, [`37552842`](https://stellar.expert/explorer/testnet/tx/3755284244aa4e829506f48501528d88e7c57785222a0af10d2b2370557bab98) 5 USDC more behind it, [`7ec06b88`](https://stellar.expert/explorer/testnet/tx/7ec06b889759edda5d31428a9c64561e892a9b3cd392657af92801ad51bf08d0) QQQ stopped out, [`d2b96d54`](https://stellar.expert/explorer/testnet/tx/d2b96d5405a61ea41bd7df7666e5d40c8def566cdfbb185a25e9a3a7cd070793) AAPL order back in full | [`add`](contracts/trade/src/lib.rs#L221), [`trigger`](contracts/trade/src/lib.rs#L388) and [`cancel`](contracts/trade/src/lib.rs#L202) |
| A liquidation needs two prices past the line, 10 to 60 seconds apart | [`753a5200`](https://stellar.expert/explorer/testnet/tx/753a520019bd1157d156949e2aa8a185cd4e5691538f1da87a8185b40323b9d4) at 50x (drill, made-up price, on a second copy) | [`liquidate`](contracts/trade/src/lib.rs#L416) |
| An old, a lone and a forged price are refused | [`06b6e056`](https://stellar.expert/explorer/testnet/tx/06b6e056dda0fd0c63198baa3ef93d45587b8128bdf7068d5081ba78066101d0) `NotFresh`, [`abf75d11`](https://stellar.expert/explorer/testnet/tx/abf75d11d59bfcac6ca7a0bfc6836b9f16be0abbf90d1be00ead32fa49c8b900) `NoPrice`, [`f656ca0f`](https://stellar.expert/explorer/testnet/tx/f656ca0f8fcf2f571745d6f0fb537f969b2cd69561b703484e4e6860cf8f2714) no reporter's signature. [All seven attempts](SECURITY.md#try-to-cheat) | [`liquidate`](contracts/trade/src/lib.rs#L416) |
| A buy of 3x SPY is one transaction: flash loan, swap, collateral | [`a065e18a`](https://stellar.expert/explorer/testnet/tx/a065e18a04a3794e4dd9a38f68f42879ada84f30b661bbe1963a6cb4b1d879d1): 3x SPY with 20 USDC; [`3957c4b4`](https://stellar.expert/explorer/testnet/tx/3957c4b4ca731f6775ab9550e87a814818bf1fa723defae96cc6ea744150b007) redeemed it | [`mint`](contracts/fund/src/lib.rs#L270) |
| The five-minute feed needs two reports within 1% and all three for jumps over 15% | [`CCQB…OVLT`](https://stellar.expert/explorer/testnet/contract/CCQBOS2HMYCOQ2UUFDTGZAUP4STS4AD6AFSSYQVFGOHDQST373YBOVLT), recorded price [`a5e660cd`](https://stellar.expert/explorer/testnet/tx/a5e660cd4b6bcf51798d461c5d49819cc0e6dc19f19ddf34daa9f88ec7fc4dc9) | [`agree`](contracts/stock-feed/src/rule.rs#L21) and [`settle`](contracts/stock-feed/src/lib.rs#L298) |
| Check our six prices against Yahoo Finance | [Live comparison](https://mochlos-stellar.vercel.app/prices) in exchange hours · [1,634 matched prices from 2,013 rounds](docs/PRICES.md), largest gap 0.3573% on TSLA | [`pnpm check:prices`](packages/reporter/src/check-prices.ts) |
| Anyone can level a fund and is paid what it said | [`5df4645f`](https://stellar.expert/explorer/testnet/tx/5df4645f0862124d99baafaa0f121e55a3042e56878cc829d910cbf49f38d8b8): 3x XLM from 3.02x to 3.00x for 0.0093 USDC; [`edcea91e`](https://stellar.expert/explorer/testnet/tx/edcea91e9972fe4900b9a897861b1f55b3582fa3ba9bab0b0e29666c08f887fc) on −2x BTC from a fresh account | [`rebalance`](contracts/fund/src/lib.rs#L343) |
| A note locks its whole payout before it is sold | [`23704d7f`](https://stellar.expert/explorer/testnet/tx/23704d7f0037f255c8688666702c34ddab107fe6f53c55c516449995043daf45): SPY, ten minutes, up to 1% at 3x | [`buy`](contracts/notes/src/lib.rs#L343) |
| Anyone can settle a note, at the feed's recorded price | [`90887a7f`](https://stellar.expert/explorer/testnet/tx/90887a7f18348c6b5cec61ba42ca0a9f81c575bb02f5d99ad0bfd1e6006cfe69): the same note, paid 0.0102 USDC | [`settle`](contracts/notes/src/lib.rs#L410) |
| The stress slider uses the fund's own math | [`CBNG…V5AJ`](https://stellar.expert/explorer/testnet/contract/CBNGWVM7UA4VS7LYVHGMIWHCVX7A4IRL6YZ7JMYTWVYDW2ZBJ5O3V5AJ) | [`replay`](contracts/stress/src/lib.rs#L115) |
| The contracts on testnet are this source | all 34 by sha256: 27 of ours, 7 of Blend's | [packages/keeper/src/verify-code.ts](packages/keeper/src/verify-code.ts) |

The [Horizon table](docs/TRANSACTIONS.md) covers the deployment and test log. The [drill](deployments/trade-drill-txs.jsonl) and [server activity](docs/REAL.md#our-own-keeper) are separate.

## Tests

| Suite | Cases | Command | What it checks |
|---|---:|---|---|
| Rust contracts | 198 | `pnpm test:contracts` | Trade and pool rules, Blend funds, notes, stock feed, desk, replay, adapter and reader |
| Offline | 330 | `pnpm test` | SDK arithmetic, keeper, server, reporters and web app |
| Stellar testnet | 66 | `pnpm test:testnet` | Real test transactions, refusals and agent tools. [65 passed and one skipped across runs](TESTING.md#the-testnet-runs). |

On each push to `main`, [CI](.github/workflows/ci.yml) checks Blend hashes, runs Rust and offline tests, checks types, builds and checks app and Docker startup.

On every push to main, and once a week, a [security scan](.github/workflows/codeql.yml) (GitHub's CodeQL) reads the TypeScript, the Rust and the workflows. A serious finding fails it until somebody has read it and [written down why it is fine](.github/scan/reviewed.json). It is a scanner, not an audit.

`pnpm verify` needs Rust and sends no transactions. It adds up to 42 live checks and compares Blend hashes.
For all 34 comparisons use [Rust](https://rustup.rs) 1.94.0 with `wasm32v1-none`, Stellar CLI 30.1.0 and Git history including `91921b2` and `3320324`.
Look for [`NOT COMPARED`](TESTING.md#the-deployed-contracts-are-this-source) even on a successful run.

## What is not real yet

- **The money.** Test money on testnet. The trading pool, the lenders, the swap desks' stock and most of the notes vault are ours.
- **The traders and buyers.** The first trades and the first purchases of funds and notes are our own tests.
- **The shares.** A trade follows a price and holds no share. SPY, QQQ, NVDA, BTC, ETH and gold inside the funds are test tokens we issue. No dividends, no votes, nothing to redeem.
- **The prices are signed by us.** Five reporters for Trade, three for the funds' stock feed, one per exchange, all run by us on one server: today you trust us for these prices. When
  fewer than two agree, there is no new price: no position opens, none is liquidated, and closes can wait.
  A stock-feed price over ten minutes old stops stock fund buys, redemptions, rebalancing and emergency action. [How it works](docs/STOCK-PRICES.md). Pyth Pro and RedStone need a paid key.
- **Blend** is Blend's own v2 wasm, in pools of ours. Its backstop insures nothing.
- **Wallets.** Tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension. xBull, Rabet, Hana and
  Albedo are wired and not tested either.
- **No audit, no mainnet.**

The rest, with numbers: [docs/REAL.md](docs/REAL.md). What can go wrong: [SECURITY.md](SECURITY.md).

## Why Stellar

DTC-tokenized assets are "expected to become available on the Stellar network in the first half of 2027"
([stellar.org](https://stellar.org/case-studies/dtcc)). Russell 1000 stocks, index ETFs and U.S. Treasuries are named there as examples
under consideration, not as announced. Mochlos would be a leverage layer for such tokens. The [SPY order request](https://horizon-testnet.stellar.org/transactions/7160a89a6f0a2943afbf282c7ea025b6eb2d992e1a50eebec935dc148453aea5) cost about 0.05 XLM. Blend's lending and flash loans, which the 3x tokens use, already live here too.

## Built during the hackathon

Nothing of Mochlos existed before Dec 14 2026: no code, no contract, no design, no art. The [commit timeline and reuse notes](docs/HISTORY.md) distinguish Mochlos work from shared code, price sources and third-party contracts.

## Trade from your own code

```bash
npm install mochlos-sdk @stellar/stellar-sdk
node node_modules/mochlos-sdk/example.mjs         # what 100 USDC on SPY at 50x looks like now
node node_modules/mochlos-sdk/example.mjs trade   # opens and closes a real testnet trade with a new test wallet
```

[`mochlos-sdk`](https://www.npmjs.com/package/mochlos-sdk) is this repository's [`packages/sdk`](packages/sdk/npm/README.md): quotes, positions, signed prices and the pool.

## Commands

```bash
pnpm start         # the whole app on one port
pnpm verify        # tests, live reads and contract hash checks (see Tests)
pnpm year:trade    # the table above; pnpm year: the 3x funds next to a loan
pnpm test          # unit tests; test:testnet, test:try, test:widths and test:wallet need the network or Chrome
pnpm keeper        # the keeper in a terminal; --dry-run sends nothing
```

More commands, deployment and testnet storage in [docs/RUN.md](docs/RUN.md). Recorded runs: [TESTING.md](TESTING.md). For
judges: [JUDGES.md](JUDGES.md).

## Credit

Where things stand on the trade page we learned from [Hyperliquid](https://hyperliquid.xyz), [Veranta](https://www.veranta.xyz) (formerly Avantis) and
[Ostium](https://www.ostium.com). The fund model comes from [moor.fund](https://moor.fund) (Solana devnet), the notes from [Roster Finance](https://roster.finance). On
Stellar, [Turbolong](https://turbolong.com) loops Blend positions on mainnet and OrbitSpread sells option spreads.
[Blend](https://blend.capital) does all the lending. [Reflector](https://reflector.network) gives the prices of coins, currencies and
gold; Kraken, Gate, Raydium, Hyperliquid and Aster publish those of the ETFs and shares. Icons:
[cryptocurrency-icons](https://github.com/spothq/cryptocurrency-icons) (CC0), [circle-flags](https://github.com/HatScripts/circle-flags)
(MIT), [simple-icons](https://github.com/simple-icons/simple-icons) (CC0). The 3D art was generated with ChatGPT
([docs/ART.md](docs/ART.md)).

MIT © 2026 Nivesh Gajengi. Testnet software, not investment advice.
