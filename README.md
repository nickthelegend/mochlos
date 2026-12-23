# Mochlos

**3x stocks and ETFs, on Stellar.** 3x SPY, 3x QQQ, 3x NVDA and −2x QQQ, each one token you can hold and pass on, with no loan to
manage. You never get a margin call; the fund itself can be liquidated. You can still lose most of it.

**Open it: [mochlos-stellar.vercel.app](https://mochlos-stellar.vercel.app)**, no wallet needed. Testnet, test money.
*Mochlos* (μοχλός) is Greek for "lever".

![Mochlos: the 3x SPY fund on its lever, read live from testnet](docs/media/landing.jpg)

> **The price.** SPYx, the tokenized S&P 500 ETF: median of Kraken, Gate and Raydium. We run the three reporters. On mainnet: Pyth Pro.
>
> **The tokens.** SPY, QQQ and NVDA inside the funds are test tokens of ours, with no claim on a real share.

**`pnpm verify` compares all 31 contracts on testnet byte for byte: 24 of ours with this source, 7 of Blend's with the hashes Blend
publishes.**

## Try it in 60 seconds

Press **Buy 3x SPY** on the [page](https://mochlos-stellar.vercel.app), or run it yourself with Node 22 or newer. No keys, no wallet
extension.

```bash
npm install -g pnpm@10     # if you don't have pnpm
git clone https://github.com/nickthelegend/mochlos && cd mochlos
pnpm start                 # prints a link; then go to /try
```

1. **Make a wallet.** A testnet key in your browser, with test money.
2. **Buy 3x SPY with 25 USDC.** One transaction borrows on Blend, swaps and posts the collateral.
3. **Make the day worse.** The day SPY fell 4.9% (3x of that is about −14.7%) is replayed with bigger moves, for the fund and for a
   plain 3x loan. The page says which one ended higher.
4. **Level a fund and get paid.** Any fund that is due pays the first person who puts it back at its target.

## What it does

- **Leverage funds.** The contract holds one Blend loan for everyone in the fund and trades to stay at its multiple. The stock and ETF
  funds reset once a day, like the leveraged ETFs you know, and at once when they leave their band (2.85x to 3.15x). Then come 3x XLM,
  3x BTC, 3x ETH, −2x XLM, −2x BTC and 2x gold.
- **Capped notes.** Pay a small premium for "SPY up to +2% by tomorrow, at 3x". The premium is the most you can lose, and the full
  payout is locked before you sign. 27 markets: SPY, QQQ, NVDA, AAPL, TSLA, GLD, then coins, currencies and gold.
- **Anyone can be the keeper.** Levelling a fund is a public call that pays the caller. One keeper is
  [ours](docs/REAL.md#our-own-keeper), so that nobody waits.

[How it works, with the rules and every contract](docs/HOW.md).

## Next to a plain 3x loan

We replayed the last year: $1,000 in each fund and $1,000 in a loan with the same leverage, held for 30 days from every midnight.
336 holds, dollars per $1,000.

| | Loan liquidated | Fund liquidated | Loan ended higher | Fund behind the loan: median, worst | Behind 3x (−2x) each day's move: median, worst |
|---|---:|---:|---:|---:|---:|
| 3x SPY | 0 | 0 | 277 of 336 | $4.5, $24 | $2.5, $11 |
| 3x QQQ | 0 | 0 | 258 of 336 | $8.5, $38 | $2.7, $14 |
| 3x NVDA | 45 of 336 | 0 | 257 of 336 | $25.2, $252 | $4.2, $27 |
| −2x QQQ | 0 | 0 | 265 of 336 | $10.9, $43 | $3.3, $16 |

**On SPY and QQQ a plain loan got through that year too, and mostly ended a little higher.** The fund is not a way to earn more. It is
3x without a loan to watch. What the daily reset costs is its fee, 0.3% of what it trades, and buying after a rise and selling after a
fall. Borrowing comes on top: at 5% a year, our assumption, about $8 more for a 3x fund against each day's move, and about the same for
the loan.

This is a test on past prices, made before the funds existed: not a record and not a promise. The holds overlap, and somebody levels the fund whenever it is due.
`pnpm year` prints it. All tables, the coins, and why we chose once a day: [docs/YEAR.md](docs/YEAR.md).

## Proof

| Claim | On testnet | Code |
|---|---|---|
| A buy is one transaction: flash loan, swap, collateral | [`a065e18a`](https://stellar.expert/explorer/testnet/tx/a065e18a04a3794e4dd9a38f68f42879ada84f30b661bbe1963a6cb4b1d879d1): 3x SPY with 20 USDC; [`3957c4b4`](https://stellar.expert/explorer/testnet/tx/3957c4b4ca731f6775ab9550e87a814818bf1fa723defae96cc6ea744150b007) redeemed it | [`mint`](contracts/fund/src/lib.rs#L270) |
| The stock price needs two of three signed reports within 1% of each other | [`CCQB…OVLT`](https://stellar.expert/explorer/testnet/contract/CCQBOS2HMYCOQ2UUFDTGZAUP4STS4AD6AFSSYQVFGOHDQST373YBOVLT), first price [`a5e660cd`](https://stellar.expert/explorer/testnet/tx/a5e660cd4b6bcf51798d461c5d49819cc0e6dc19f19ddf34daa9f88ec7fc4dc9) | [`agree`](contracts/stock-feed/src/rule.rs#L21) |
| Anyone can level a fund and is paid what it said | [`5df4645f`](https://stellar.expert/explorer/testnet/tx/5df4645f0862124d99baafaa0f121e55a3042e56878cc829d910cbf49f38d8b8): 3x XLM from 3.02x to 3.00x for 0.0093 USDC; [`edcea91e`](https://stellar.expert/explorer/testnet/tx/edcea91e9972fe4900b9a897861b1f55b3582fa3ba9bab0b0e29666c08f887fc) from a fresh account | [`rebalance`](contracts/fund/src/lib.rs#L343) |
| A note locks its whole payout before it is sold | [`23704d7f`](https://stellar.expert/explorer/testnet/tx/23704d7f0037f255c8688666702c34ddab107fe6f53c55c516449995043daf45): SPY, ten minutes, up to 1% at 3x | [`buy`](contracts/notes/src/lib.rs#L343) |
| Anyone can settle a note, at the feed's recorded price | [`90887a7f`](https://stellar.expert/explorer/testnet/tx/90887a7f18348c6b5cec61ba42ca0a9f81c575bb02f5d99ad0bfd1e6006cfe69): the same note, paid 0.0102 USDC | [`settle`](contracts/notes/src/lib.rs#L410) |
| The stress slider uses the fund's own math | [`CBNG…V5AJ`](https://stellar.expert/explorer/testnet/contract/CBNGWVM7UA4VS7LYVHGMIWHCVX7A4IRL6YZ7JMYTWVYDW2ZBJ5O3V5AJ) | [`replay`](contracts/stress/src/lib.rs#L115) |
| The contracts on testnet are this source | all 31 by sha256: 24 of ours, 7 of Blend's | [packages/keeper/src/verify-code.ts](packages/keeper/src/verify-code.ts) |

Every transaction we sent, re-checked on Horizon: [docs/TRANSACTIONS.md](docs/TRANSACTIONS.md).

**Check it yourself:** `pnpm verify` runs the contract and unit tests and 39 checks of the live contracts, then builds the source and compares
the bytes. It sends nothing and needs no keys, only [Rust](https://rustup.rs) 1.94.0 and Stellar CLI 30.1.0 for the comparison.

## What is not real yet

- **The money.** Test money on testnet. The lenders, the swap desks' stock and most of the vault are ours.
- **The buyers.** The first purchases of the SPY, QQQ and NVDA funds and notes are our own tests.
- **The shares.** SPY, QQQ, NVDA, BTC, ETH and gold inside the funds are test tokens we issue. No dividends, no votes, nothing to redeem.
- **The stock feed is ours.** Three reporters, one per exchange, all run by us on one server: today you trust us for these prices. When
  fewer than two agree, there is no new price, and after ten minutes without one the stock funds do nothing at all. It began on
  Dec 23 2026 at 18:45 UTC. [How it works](docs/STOCK-PRICES.md). Pyth Pro and RedStone need a paid key.
- **Blend** is Blend's own v2 wasm, in pools of ours. Its backstop insures nothing.
- **Wallets.** Tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension. xBull, Rabet, Hana and
  Albedo are wired and not tested either.
- **No audit, no mainnet.**

The rest, with numbers: [docs/REAL.md](docs/REAL.md). What can go wrong: [SECURITY.md](SECURITY.md).

## Why Stellar

DTC-tokenized assets are "expected to become available on the Stellar network in the first half of 2027"
([stellar.org](https://stellar.org/case-studies/dtcc)). Russell 1000 stocks, index ETFs and U.S. Treasuries are named there as examples
under consideration, not as announced. Mochlos would be a leverage layer for such tokens. Blend's lending and flash loans already live
here, and a buy that borrows, swaps and posts collateral fits in one transaction.

## Built during the hackathon

Nothing of Mochlos existed before Dec 14 2026: no code, no contract, no design, no art. The first commit is
[`4236a6f`](https://github.com/nickthelegend/mochlos/commit/4236a6f) of Dec 17. What was built when, and what is shared with our other
projects of the same days: [docs/HISTORY.md](docs/HISTORY.md).

## Commands

```bash
pnpm start         # the whole app on one port
pnpm verify        # tests, live reads, and every deployed contract against this source
pnpm year          # the table above
pnpm test          # unit tests; test:testnet, test:try, test:widths and test:wallet need the network or Chrome
pnpm keeper        # the keeper in a terminal; --dry-run sends nothing
```

All of them, deploying, and testnet's storage: [docs/RUN.md](docs/RUN.md). Counts of every run: [TESTING.md](TESTING.md). For
judges: [JUDGES.md](JUDGES.md).

## Credit

The fund model comes from [moor.fund](https://moor.fund) (Solana devnet), the notes from [Roster Finance](https://roster.finance). On
Stellar, [Turbolong](https://turbolong.com) loops Blend positions on mainnet and OrbitSpread sells option spreads.
[Blend](https://blend.capital) does all the lending. [Reflector](https://reflector.network) gives the prices of coins, currencies and
gold; Kraken, Gate and Raydium publish those of the tokenized shares. Icons:
[cryptocurrency-icons](https://github.com/spothq/cryptocurrency-icons) (CC0), [circle-flags](https://github.com/HatScripts/circle-flags)
(MIT), [simple-icons](https://github.com/simple-icons/simple-icons) (CC0). The 3D art was generated with ChatGPT
([docs/ART.md](docs/ART.md)).

MIT © 2026 Nivesh Gajengi. Testnet software, not investment advice.
