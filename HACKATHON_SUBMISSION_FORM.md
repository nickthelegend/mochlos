# Mochlos: Stellar Hacks, Full Orbit

Text for the submission form. Nothing of Mochlos existed before the hackathon opened on December 14, 2026: the first commit is from December 17.
What was built when, with commits: [docs/HISTORY.md](docs/HISTORY.md).

## Name

Mochlos

## One line

Trade ETFs and stocks with leverage, on Stellar.

## Short description

Trade ETFs and stocks with leverage, on Stellar. Go long or short on 40 markets, day and night: up to 50x on SPY, QQQ and gold, up to 25x on Nvidia, Apple and others. Set a take profit and a stop loss, close a part or all of it. The most you can lose is your stake. Each market has a USDC pool that anybody can join: it takes in the fees and pays the wins. Also: 3x SPY as one token, and capped notes. On testnet, with test money. No audit.

## What it does

- **40 markets.** 16 ETFs, 21 stocks, and gold and silver in three markets. Up to 50x on SPY, QQQ and gold, up to 25x on NVDA, AAPL and seven more, and 5x to 20x on the rest ([all of them](docs/MARKETS.md)).
- **Long or short, day and night.** Market or limit, with take profit and stop loss on the chart. Close a part or all of it, or add margin. When the US exchange is closed, trading goes on here.
- **Cover.** You have $1,000 of SPY elsewhere: one tap opens the short that matches it. It takes a rise away too ([docs/COVER.md](docs/COVER.md)).
- **Earn.** Every market has its own USDC pool, the other side of its trades. It takes in the fees and what traders lose, and pays what they win. Anybody can join one, and a share can fall. **Hedge** is one button that cancels what a pool's traders do to you. Added on January 2, 2027, after the deadline: until then one pool stood behind all markets.
- **Portfolio.** Positions, orders and history, each with its receipt on Stellar.
- **3x tokens.** 3x SPY, 3x QQQ, 3x NVDA, −2x QQQ and six more on coins and gold. You hold one token, the contract runs the loan in Blend, and you never get a margin call. The token can lose most of its value.
- **Capped notes and their vault.** Pay a small premium for "SPY up to +2% by tomorrow, at 3x". The premium is the most you can lose. 27 markets. The vault sells the notes: it keeps the premiums and pays what the notes win.

## How a trade works

1. Your stake goes into the contract. The liquidation price and the fees are on screen before you sign.
2. The position opens at the first price signed after your order. Each market has two or three exchanges out of Kraken, Gate, Hyperliquid, Aster and Raydium.
3. The most you can win, five times the stake or half the size, is locked in the market's pool before it opens.
4. You close it, or your take profit, your stop loss or the liquidation does. A liquidation needs two prices past the line. At 50x that line is about 1.4% away, at 20x 4.4%. You can't lose more than your stake.

## On Stellar

- **Trade, with a pool for each market:** [`CCWV…6RBQ`](https://stellar.expert/explorer/testnet/contract/CCWVORPVP75WE45CXIRLNWT4NBRKGKBKEL4AN7WJCWHY2S4M4ZIR6RBQ), one Soroban contract that checks every signed price itself.
- **Trade with one pool,** on the page until January 2, still running: [`CDVV…A4WH`](https://stellar.expert/explorer/testnet/contract/CDVVNR7NE6IEHFDSZIBGLYMBZYFCVSSKKZ2G35OLP6OCINQMPRXMA4WH).
- **3x tokens:** a buy is one transaction with a flash loan from Blend v2, a swap and the collateral. They are normal Stellar tokens (SEP-41).
- **Stock feed:** a price for stocks and ETFs every five minutes, with Reflector's interface (SEP-40).
- **On January 1, 2027** each of the 40 markets was opened and closed once at its highest leverage, at real prices, in the contract with one pool ([all 40](deployments/perps-proof.jsonl)).
- **All contracts:** [docs/HOW.md](docs/HOW.md#contracts). Every transaction of ours: [docs/TRANSACTIONS.md](docs/TRANSACTIONS.md).

DTC-tokenized assets are "expected to become available on the Stellar network in the first half of 2027" ([stellar.org](https://stellar.org/case-studies/dtcc)). Russell 1000 stocks, index ETFs and U.S. Treasuries are named there as examples under consideration. Mochlos would be a leverage layer for such tokens.

## Built with

Soroban (soroban-sdk 30), Blend v2, Reflector (SEP-40), SEP-41 tokens, Stellar Wallets Kit, TypeScript, React, Claude Haiku for the chat. Prices of the ETFs and shares: the public APIs of Kraken, Gate, Hyperliquid, Aster and Raydium.

## Who it is for

- People who want to act on a stock or an ETF, up or down, also while New York is closed.
- People who hold shares and want cover for a week.
- People who want 3x in one token, or an upside with a known worst case.

## Others in this space

On other chains, Hyperliquid, Ostium and Veranta offer leverage on stocks, ETFs or indices, moor.fund has leverage tokens on Solana devnet and Roster Finance capped stock leverage on Solana. On Stellar, Turbolong loops Blend positions on mainnet and OrbitSpread has option spreads.

## Working tests

617 tests: 206 of the contracts, 345 offline, and 66 with real transactions on testnet, one of them skipped. They ran in several runs: [TESTING.md](TESTING.md).

## What is not real yet

- Test money on testnet. The trading pools, the lenders, the swap desks' stock and most of the notes vault are ours, and nearly all trades are our own tests.
- We run all five price reporters, on one server. Today you trust us for these prices. Pyth Pro and RedStone need a paid key.
- A trade follows a price and holds no share. The shares inside the 3x tokens are test tokens we issue.
- Wallets: tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension. xBull, Rabet, Hana and Albedo are wired and not tested either.
- `mochlos-sdk` on npm is 0.1.0 and trades on the first contract, six markets up to 20x. 0.2.0 is in the repository.
- No audit, no mainnet.

## Links

- Live: https://mochlos-stellar.vercel.app
- Code: https://github.com/nickthelegend/mochlos
- Film: https://mochlos-stellar-film.vercel.app (5 minutes, of the version before: six markets, up to 20x)
- On your own computer: `VITE_TRADE=pools pnpm start`, then open http://localhost:5260/trade/SPY
