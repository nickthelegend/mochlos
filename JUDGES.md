# For judges

## Three minutes, no keys

1. Open [mochlos-stellar.vercel.app/trade/SPY](https://mochlos-stellar.vercel.app/trade/SPY) and press **Start with test money**. Your browser gets a testnet wallet with test USDC.
2. Set the leverage and press **Long SPY**. It opens at the next signed price, usually within about 20 seconds.
3. Drag a take profit or a stop loss on the chart, then close a part or all of it. Every step has its receipt on Stellar, in the position and in **Portfolio**.
4. Pick another of the [40 markets](docs/MARKETS.md) from the list beside the name: ETFs, stocks, gold and silver.
5. **Earn** has a pool for each market, the other side of its trades. Open one, press **Deposit**, then **Hedge** to cancel what its traders do to you. Money stays in for an hour at least. Below the pools are the 3x tokens, the notes and their vault.

[/play](https://mochlos-stellar.vercel.app/play) is the same in four steps: money, long, close, and one look at how the contract checks a price.

**On your own computer:** `VITE_TRADE=pools pnpm start` with Node 22 or newer and pnpm (`npm install -g pnpm@10`). Open the link it prints and go to **/trade/SPY**. Without `VITE_TRADE` the page trades in the contract with one pool.

## One trade, on Stellar

The page trades in [`CCWV…6RBQ`](https://stellar.expert/explorer/testnet/contract/CCWVORPVP75WE45CXIRLNWT4NBRKGKBKEL4AN7WJCWHY2S4M4ZIR6RBQ), which has a pool for each market. We added it on January 2, after the event's deadline. This trade ran in the one before it, [`CDVV…A4WH`](https://stellar.expert/explorer/testnet/contract/CDVVNR7NE6IEHFDSZIBGLYMBZYFCVSSKKZ2G35OLP6OCINQMPRXMA4WH), with one pool and the same rules. It was 20 USDC long SPY at 50x: [ordered](https://stellar.expert/explorer/testnet/tx/bad7a8e117050d7e86e53d984ef8c6d5920cc94aacb142b942fe6d206af3a6a4), [opened at the next price](https://stellar.expert/explorer/testnet/tx/e70be08e94530abd63e16a2864bf1396cf787c87fc4392ac8d17d0a4d2c9ba6a), [half closed](https://stellar.expert/explorer/testnet/tx/1b7113eba9dc1077f35785c7b81d5440075d631ecfb5217735cb5fe98f08cfee), [the rest closed](https://stellar.expert/explorer/testnet/tx/e5c6010a75f2f30af2b4429c3997fa449e9191cc9c971fe4888ef332ca884dde). 19.00 USDC came back: the price hadn't moved, and the fees were 1.00.

## Good to know

- **The prices.** Each market has two or three of Kraken, Gate, Hyperliquid, Aster and Raydium. We run the five reporters that sign them, so today you trust us for that. Without two exchanges that agree there is no new price: no trade opens, none is liquidated, and a close waits.
- **The order book on the page** is the exchange's own, for reference. Your order goes to the market's pool.
- **You probably won't see a liquidation.** At 50x it starts about 1.4% away. [`753a5200`](https://stellar.expert/explorer/testnet/tx/753a520019bd1157d156949e2aa8a185cd4e5691538f1da87a8185b40323b9d4) is one, from a drill with made-up prices on a second copy of the contract.
- **Testnet's storage price can jump.** 1 KB for 30 days cost about 190 XLM on December 22, 2026, and 0.20 since that evening. The fee is on screen before you press. If a step costs more than the test wallet holds, the app gets more test XLM first.
- **Levelling a 3x token** may not be due when you look. The ones on stocks are due once a day, the ones on coins after a move of about 0.25%.
- **The chat on the Keeper page** has a daily limit. On your own computer it needs `ANTHROPIC_API_KEY` in `.env`. Without it the page says so and the rest works.

## Check the contracts

```bash
pnpm verify       # also needs Rust (https://rustup.rs); no keys, sends nothing
```

1. **Blend's code** in `contracts/vendor/blend` matches the hashes Blend publishes.
2. **Contract tests** run the 3x tokens against Blend's real pool, backstop, factory, emitter and comet.
3. **Unit tests** of the SDK, the server, the reporters and the page.
4. **Live reads from testnet:** the pools are active, each 3x token reports its worth and leverage, both notes vaults hold at least what they have locked, both Trades with 40 markets hold every stake and their pools, and the newest price is signed with the keys Trade knows.
5. **The contracts on testnet are this source.** It builds the source and compares the sha256 of our 28 contracts, and of Blend's 7, with what testnet holds. A difference ends with an error. This needs Rust 1.94.0 and Stellar CLI 30.1.0. Without them it says "NOT COMPARED" and how to get them.

More, if you want it:

- `pnpm test:testnet` sends real transactions from fresh accounts: it buys and redeems every 3x token, sells and settles notes, and lets Blend liquidate a loan. About 40 minutes, mostly waiting for notes to expire.
- `pnpm test:try`, `test:play` and `test:cover` trade in a fresh Chrome, `pnpm test:wallet` with a wallet of our own that speaks Freighter's protocol.
- `pnpm check:trades` sends seven orders that Trade has to refuse, and prints its answers ([what they are](SECURITY.md#how-trades-are-checked)). [/checks](https://mochlos-stellar.vercel.app/checks) does it on the page.
- `pnpm check:prices` holds our prices on six markets against Yahoo Finance ([docs/PRICES.md](docs/PRICES.md)). While the exchange is closed it says so and exits with 2.
- `pnpm year:trade` counts how often a position would have been liquidated in the past year, `pnpm year` sets each 3x token next to a plain loan ([docs/YEAR.md](docs/YEAR.md)).
- `node scripts/tx-table.mjs` looks up every recorded transaction on Horizon again.

## Where to look in the code

1. [`contracts/trade/src/lib.rs`](contracts/trade/src/lib.rs): `open`, `fill`, `close` and `liquidate`, and [`ticks.rs`](contracts/trade/src/ticks.rs): when signed reports make a price.
2. [`packages/reporter`](packages/reporter): how the exchanges are read and the prices signed. [docs/STOCK-PRICES.md](docs/STOCK-PRICES.md)
3. [`packages/keeper/src/trade-keeper.ts`](packages/keeper/src/trade-keeper.ts): who fills orders, and in which order.
4. [`contracts/fund/src/lib.rs`](contracts/fund/src/lib.rs): `mint`, `rebalance` and `increase`, with flash loan, swap and collateral in one call.
5. [`contracts/common/src/lever.rs`](contracts/common/src/lever.rs): when a 3x token may be levelled and how much it trades.
6. [`contracts/notes/src/math.rs`](contracts/notes/src/math.rs): option pricing in fixed point.
7. [`docs/feasibility.md`](docs/feasibility.md): why Mochlos runs its own Blend pools, and what in them is ours.
