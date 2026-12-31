# Mochlos

**Up to 20x on ETFs and stocks, on Stellar.** Long or short on SPY, QQQ and GLD with up to 20x, on NVDA, AAPL and TSLA with up to
10x, day and night. At 20x, liquidation starts around 4.4% against you. Then $0–$10 of each $100 staked comes back.

**Open it: [mochlos-stellar.vercel.app/trade/SPY](https://mochlos-stellar.vercel.app/trade/SPY)**, no wallet needed. Testnet, test
money. **[Watch the film](https://mochlos-stellar-film.vercel.app)** (5 min). *Mochlos* (μοχλός) is Greek for "lever", and the lever is how you set your leverage.

**The contract:** [`CATN…3TDS`](https://stellar.expert/explorer/testnet/contract/CATN4SB2SZKZBNX3GDVJHTIE37ETM3FQALK2A42OKIPGYSTOKOD23TDS). **Its first trade**, 10 USDC long SPY at 20x:
[`7160a89a`](https://stellar.expert/explorer/testnet/tx/7160a89a6f0a2943afbf282c7ea025b6eb2d992e1a50eebec935dc148453aea5) asks, [`5a847e88`](https://stellar.expert/explorer/testnet/tx/5a847e8896014b920e52980751941df88f18fe18b2d5f64e0d7e3caf3188feb5) opens it at the next price, [`f3b351cf`](https://stellar.expert/explorer/testnet/tx/f3b351cf94534b623be12dd177521b065d32392286f42b7f32d64c4e8d2249ea) closes it and pays 9.81 USDC back.

![Mochlos: a 20x long on SPY, with its lever, live from testnet](docs/media/trade.jpg)

> **The price.** SPYx, the tokenized S&P 500 ETF: median of Kraken, Gate and Raydium. We run the three reporters. On mainnet: Pyth Pro.
>
> **The other side.** A pool of USDC, on testnet ours plus anyone's who joins. No real share is bought or sold.

**`pnpm verify` compares all 32 contracts on testnet byte for byte: 25 of ours with this source, 7 of Blend's with the
hashes Blend publishes.**

## Try it in 60 seconds

**[/play](https://mochlos-stellar.vercel.app/play) is the short way:** four buttons for money, a 20x long, closing it, and an attack that is refused. No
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
3. **It opens at the next price,** about 20 seconds later. Watch the result, drag a stop loss on the chart, close a part or all of it.
4. **Try to cheat:** [/cheat](https://mochlos-stellar.vercel.app/cheat) sends an old price, a false split and five more to the live contract, which refuses each in
   a real transaction. `pnpm cheat` does it from a terminal.
5. **More:** [/try](https://mochlos-stellar.vercel.app/try) buys the 3x SPY token, replays a bad day and levels a fund for its pay.

## What it does

- **Trade.** 2x to 20x, long or short, market or limit, with take profit and stop loss. An order fills at the first price signed after
  the ledger that took it, so nobody can trade on a price they already know. A liquidation needs two prices past the line. The most you
  can win is locked in the pool before the position opens, so the money
  for a win is there before it is needed.
- **Trade charts.** The 1m and 5m candles say **Ours**. They show the middle of our signed prices, including the current tick.
  With two prices, the side of the trade determines the fill. The ticks server keeps up to six hours of medians in memory.
  After a restart, gaps stay empty. With an older server, short charts build from ticks the page receives. Longer intervals say
  **Gate**. The 24h change compares our price with Gate’s implied price a day ago, derived from its last trade and rolling change.
- **Share changes.** [Replay three stock splits and a crash](docs/SPLITS.md) with `pnpm splits`. Our reporters adjust for splits and
  reinvested dividends before they sign. The guard runs there, not in the contract. No split has happened since it went live.
- **Cover.** You hold $1,000 of SPY: [/cover](https://mochlos-stellar.vercel.app/cover) opens the short that matches it in one tap, and shows first what a fall of 5% or 10%
  leaves of both, costs included. It takes a rise away too, and it ends if the short is liquidated.
  Tried on [2,190 past windows of thirty days](docs/COVER.md) (`pnpm cover:year`): at 2× each one ended $37 down on $1,000, its fees and no more. From 3× it can end early, and at 5× a month of AAPL was worse with it than without.
- **Open while the exchange is closed.** The page says when Nasdaq or NYSE Arca is, by their own calendar, and where the price comes from then.
- **3x tokens.** 3x SPY, 3x QQQ, 3x NVDA and −2x QQQ, each one token you can hold and pass on, with no loan to manage. You never get a
  margin call; the fund itself can be liquidated. They reset once a day, like the leveraged ETFs you know. Coins and gold too.
- **Capped notes.** Pay a small premium for "SPY up to +2% by tomorrow, at 3x". The premium is the most you can lose. 27 markets.
- **Anyone can be the keeper.** Filling an order, a liquidation and levelling a fund are public calls that pay the caller. One keeper is
  [ours](docs/REAL.md#our-own-keeper), so that nobody waits.

[How it works, with the rules and every contract](docs/HOW.md).

## How often 20x would have ended in a day

A position opened at midnight UTC on each of the 365 days to Dec 24 2026: on how many of them it would have been liquidated before the
next midnight, by Gate's hourly highs and lows.

| | SPY 20x | QQQ 20x | GLD 20x | NVDA 10x | AAPL 10x | TSLA 10x |
|---|---:|---:|---:|---:|---:|---:|
| Long | 1 | 4 | 19 | 3 | 1 | 3 |
| Short | 0 | 1 | 16 | 3 | 0 | 0 |

Held longer, it happens more often. It is a count of past prices, not a promise, and not a way to earn more: `pnpm year:trade` prints it
for every leverage. The 3x tokens next to a plain 3x loan over the same year: [docs/YEAR.md](docs/YEAR.md). On SPY and QQQ the loan got
through too, and mostly ended a little higher.

## Proof

| Claim | On testnet | Code |
|---|---|---|
| An order fills at the first price after it | [`7160a89a`](https://stellar.expert/explorer/testnet/tx/7160a89a6f0a2943afbf282c7ea025b6eb2d992e1a50eebec935dc148453aea5) asked, [`5a847e88`](https://stellar.expert/explorer/testnet/tx/5a847e8896014b920e52980751941df88f18fe18b2d5f64e0d7e3caf3188feb5) filled it | [`fill`](contracts/trade/src/lib.rs#L262) |
| Closing pays at the next price | [`22681847`](https://stellar.expert/explorer/testnet/tx/22681847f3363ac5f43a12bf034e9a8b367ba88a0293bd9f4d85895500a65ce6) asked, [`f3b351cf`](https://stellar.expert/explorer/testnet/tx/f3b351cf94534b623be12dd177521b065d32392286f42b7f32d64c4e8d2249ea) paid | [`close`](contracts/trade/src/lib.rs#L173) |
| A liquidation needs two prices past the line, 10 to 60 seconds apart | [`2be391b8`](https://stellar.expert/explorer/testnet/tx/2be391b8aa5fc3315a736396852fc25cab40485b27bc7400a030f7ea07f36e2b) (drill, made-up price, on a second copy) | [`liquidate`](contracts/trade/src/lib.rs#L414) |
| An old, a lone and a forged price are refused | [`9e79d2a3`](https://stellar.expert/explorer/testnet/tx/9e79d2a30abbee84ec4d2ef92604f6c6755c1c522a578a7525a6d54795c36959) `NotFresh`, [`5bce79d0`](https://stellar.expert/explorer/testnet/tx/5bce79d077553a98edb668dbbb38cce7fda7bec86cb78dd5bbc1831801bc84f6) `NoPrice`, [`728ba764`](https://stellar.expert/explorer/testnet/tx/728ba7644caf611686a73f018b868ac946d64b3ba7268fefda2a96af60f9a6a9) no reporter's signature. [All seven attempts](SECURITY.md#try-to-cheat) | [`liquidate`](contracts/trade/src/lib.rs#L414) |
| A buy of 3x SPY is one transaction: flash loan, swap, collateral | [`a065e18a`](https://stellar.expert/explorer/testnet/tx/a065e18a04a3794e4dd9a38f68f42879ada84f30b661bbe1963a6cb4b1d879d1): 3x SPY with 20 USDC; [`3957c4b4`](https://stellar.expert/explorer/testnet/tx/3957c4b4ca731f6775ab9550e87a814818bf1fa723defae96cc6ea744150b007) redeemed it | [`mint`](contracts/fund/src/lib.rs#L270) |
| The stock price needs two of three signed reports within 1% of each other | [`CCQB…OVLT`](https://stellar.expert/explorer/testnet/contract/CCQBOS2HMYCOQ2UUFDTGZAUP4STS4AD6AFSSYQVFGOHDQST373YBOVLT), first price [`a5e660cd`](https://stellar.expert/explorer/testnet/tx/a5e660cd4b6bcf51798d461c5d49819cc0e6dc19f19ddf34daa9f88ec7fc4dc9) | [`agree`](contracts/stock-feed/src/rule.rs#L21) |
| Check our six prices against Yahoo Finance | [Live comparison](https://mochlos-stellar.vercel.app/prices) in exchange hours · [1,634 matched prices from 2,013 rounds](docs/PRICES.md), largest gap 0.3573% on TSLA | [`pnpm check:prices`](packages/reporter/src/check-prices.ts) |
| Anyone can level a fund and is paid what it said | [`5df4645f`](https://stellar.expert/explorer/testnet/tx/5df4645f0862124d99baafaa0f121e55a3042e56878cc829d910cbf49f38d8b8): 3x XLM from 3.02x to 3.00x for 0.0093 USDC; [`edcea91e`](https://stellar.expert/explorer/testnet/tx/edcea91e9972fe4900b9a897861b1f55b3582fa3ba9bab0b0e29666c08f887fc) from a fresh account | [`rebalance`](contracts/fund/src/lib.rs#L343) |
| A note locks its whole payout before it is sold | [`23704d7f`](https://stellar.expert/explorer/testnet/tx/23704d7f0037f255c8688666702c34ddab107fe6f53c55c516449995043daf45): SPY, ten minutes, up to 1% at 3x | [`buy`](contracts/notes/src/lib.rs#L343) |
| Anyone can settle a note, at the feed's recorded price | [`90887a7f`](https://stellar.expert/explorer/testnet/tx/90887a7f18348c6b5cec61ba42ca0a9f81c575bb02f5d99ad0bfd1e6006cfe69): the same note, paid 0.0102 USDC | [`settle`](contracts/notes/src/lib.rs#L410) |
| The stress slider uses the fund's own math | [`CBNG…V5AJ`](https://stellar.expert/explorer/testnet/contract/CBNGWVM7UA4VS7LYVHGMIWHCVX7A4IRL6YZ7JMYTWVYDW2ZBJ5O3V5AJ) | [`replay`](contracts/stress/src/lib.rs#L115) |
| The contracts on testnet are this source | all 32 by sha256: 25 of ours, 7 of Blend's | [packages/keeper/src/verify-code.ts](packages/keeper/src/verify-code.ts) |

The transactions of our deployments and tests, re-checked on Horizon: [docs/TRANSACTIONS.md](docs/TRANSACTIONS.md).

**Check it yourself:** `pnpm verify` runs the contract and unit tests and 42 checks of the live contracts, then builds the source and compares
the bytes. It sends nothing and needs no keys, only [Rust](https://rustup.rs) 1.94.0 and Stellar CLI 30.1.0 for the comparison.

## What is not real yet

- **The money.** Test money on testnet. The trading pool, the lenders, the swap desks' stock and most of the notes vault are ours.
- **The traders and buyers.** The first trades and the first purchases of funds and notes are our own tests.
- **The shares.** A trade follows a price and holds no share. SPY, QQQ, NVDA, BTC, ETH and gold inside the funds are test tokens we issue. No dividends, no votes, nothing to redeem.
- **The stock feed is ours.** Three reporters, one per exchange, all run by us on one server: today you trust us for these prices. When
  fewer than two agree, there is no new price: no position opens, none is liquidated, and after ten minutes the stock funds do nothing
  at all. [How it works](docs/STOCK-PRICES.md). Pyth Pro and RedStone need a paid key.
- **Blend** is Blend's own v2 wasm, in pools of ours. Its backstop insures nothing.
- **Wallets.** Tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension. xBull, Rabet, Hana and
  Albedo are wired and not tested either.
- **No audit, no mainnet.**

The rest, with numbers: [docs/REAL.md](docs/REAL.md). What can go wrong: [SECURITY.md](SECURITY.md).

## Why Stellar

DTC-tokenized assets are "expected to become available on the Stellar network in the first half of 2027"
([stellar.org](https://stellar.org/case-studies/dtcc)). Russell 1000 stocks, index ETFs and U.S. Treasuries are named there as examples
under consideration, not as announced. Mochlos would be a leverage layer for such tokens. An order costs about 0.05 XLM here and is
in a ledger after about five seconds. Blend's lending and flash loans, which the 3x tokens use, already live here too.

## Built during the hackathon

Nothing of Mochlos existed before Dec 14 2026: no code, no contract, no design, no art. The first commit is
[`4236a6f`](https://github.com/nickthelegend/mochlos/commit/4236a6f) of Dec 17. What was built when, and what is shared with our other
projects of the same days: [docs/HISTORY.md](docs/HISTORY.md).

## Commands

```bash
pnpm start         # the whole app on one port
pnpm verify        # tests, live reads, and every deployed contract against this source
pnpm year:trade    # the table above; pnpm year: the 3x funds next to a loan
pnpm test          # unit tests; test:testnet, test:try, test:widths and test:wallet need the network or Chrome
pnpm keeper        # the keeper in a terminal; --dry-run sends nothing
```

All of them, deploying, and testnet's storage: [docs/RUN.md](docs/RUN.md). Counts of every run: [TESTING.md](TESTING.md). For
judges: [JUDGES.md](JUDGES.md).

## Credit

Where things stand on the trade page we learned from [Hyperliquid](https://hyperliquid.xyz), [Veranta](https://www.veranta.xyz) (formerly Avantis) and
[Ostium](https://www.ostium.com). The fund model comes from [moor.fund](https://moor.fund) (Solana devnet), the notes from [Roster Finance](https://roster.finance). On
Stellar, [Turbolong](https://turbolong.com) loops Blend positions on mainnet and OrbitSpread sells option spreads.
[Blend](https://blend.capital) does all the lending. [Reflector](https://reflector.network) gives the prices of coins, currencies and
gold; Kraken, Gate and Raydium publish those of the tokenized shares. Icons:
[cryptocurrency-icons](https://github.com/spothq/cryptocurrency-icons) (CC0), [circle-flags](https://github.com/HatScripts/circle-flags)
(MIT), [simple-icons](https://github.com/simple-icons/simple-icons) (CC0). The 3D art was generated with ChatGPT
([docs/ART.md](docs/ART.md)).

MIT © 2026 Nivesh Gajengi. Testnet software, not investment advice.
