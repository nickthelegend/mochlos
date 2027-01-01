# For judges

## Three minutes, no keys

Open [mochlos-stellar.vercel.app/trade/SPY](https://mochlos-stellar.vercel.app/trade/SPY), press **Or use a test wallet**, pull the
lever and press **Long SPY**. It opens at the next signed price, about 20 seconds later. Close it whenever you like. Every step ends in a
receipt link. [/play](https://mochlos-stellar.vercel.app/play) picks SPY, QQQ or GLD for a four-button tour, about 70 seconds. [/cheat](https://mochlos-stellar.vercel.app/cheat) lets you attack that same contract and links each refusal. [/cover](https://mochlos-stellar.vercel.app/cover) opens the short that matches shares you hold. [/try](https://mochlos-stellar.vercel.app/try) is the same tour for the 3x SPY token, with a stress slider and a fund to level.
The chat on the Keeper page has a daily limit. Or on your own computer:

```bash
pnpm start        # Node 22 or newer, and pnpm: npm install -g pnpm@10
```

Open the link it prints and go to **/trade/SPY**.

**One trade, on the chain:** contract [`CDVV…A4WH`](https://stellar.expert/explorer/testnet/contract/CDVVNR7NE6IEHFDSZIBGLYMBZYFCVSSKKZ2G35OLP6OCINQMPRXMA4WH), its first trade, 20 USDC long SPY at 50x: asked
for ([`bad7a8e1`](https://stellar.expert/explorer/testnet/tx/bad7a8e117050d7e86e53d984ef8c6d5920cc94aacb142b942fe6d206af3a6a4)), opened at the next price ([`e70be08e`](https://stellar.expert/explorer/testnet/tx/e70be08e94530abd63e16a2864bf1396cf787c87fc4392ac8d17d0a4d2c9ba6a)), closed in two halves with 19.00 USDC back ([`1b7113eb`](https://stellar.expert/explorer/testnet/tx/1b7113eba9dc1077f35785c7b81d5440075d631ecfb5217735cb5fe98f08cfee), [`e5c6010a`](https://stellar.expert/explorer/testnet/tx/e5c6010a75f2f30af2b4429c3997fa449e9191cc9c971fe4888ef332ca884dde)).

- **The price.** [Two or three exchanges for each of the 40 markets](docs/MARKETS.md), and we run the five reporters. On mainnet:
  Pyth Pro. When fewer than two agree there is no new price: no trade opens and none is
  liquidated, and after ten minutes the stock funds say "No fresh price: it waits".
- **You probably won't see a liquidation.** At 50x the line starts about 1.4% away. Liquidation returns $0–$25 per $100 staked. [`753a5200`](https://stellar.expert/explorer/testnet/tx/753a520019bd1157d156949e2aa8a185cd4e5691538f1da87a8185b40323b9d4) is one on a second copy (drill, made-up price).
- **No fund may be open for a paid levelling when you get to the last step.** The stock funds are due once a day. The crypto funds need
  a move of about 0.25% first, which usually takes 10 to 30 minutes after the last time. The page looks again every minute while the tab
  is open.
- **Fees are small now, but testnet's storage price can jump.** 1 KB for 30 days cost about 190 XLM on Dec 22 2026 and 0.20 since
  18:40 UTC that day. The fee is on screen before you press. If a step costs more than the test wallet holds, the app gets more test XLM
  first; if even that is not enough, it shows the price and a past run with its links.
- On your own computer the chat needs `ANTHROPIC_API_KEY` in `.env`. Without it the page says so and the rest works.

## Check the contracts

```bash
pnpm verify       # also needs Rust (https://rustup.rs); no keys, sends nothing
```

1. **Blend's wasm** in `contracts/vendor/blend` matches the hashes Blend publishes.
2. **Contract tests** run the funds against Blend's real pool, backstop, factory, emitter and comet wasm.
3. **Unit tests** of the SDK, the server, the reporters and the page, including the slider's math against recorded answers of the contract.
4. **Live testnet reads:** the three pools are active on our adapters, the adapters return exactly the feeds' prices, each fund reports
   its worth and leverage, the stress contract answers, both vaults hold at least what they have locked, Trade holds every stake and
   its pool, and the newest tick is signed with the keys Trade knows.
5. **The deployed contracts are this source:** it builds the source and compares the sha256 of all 27 contracts of ours, and of
   Blend's 7, with what testnet holds. A difference is red and ends with an error. This needs Rust 1.94.0 and Stellar CLI 30.1.0,
   the versions the deployed files name in themselves; without them it says "NOT COMPARED" and how to get them.

More, if you want it:

- `pnpm test:testnet` sends real transactions from fresh accounts: buys and redeems every fund, sells and settles notes, levels a fund
  for its pay, and compares the stress replay with the contract. It also borrows at Blend's limit until Blend liquidates the loan. About
  40 minutes, mostly waiting for notes to expire and prices to move.
- `pnpm test:try` trades from the front page in a fresh Chrome (a test wallet, SPY long at 20 times, closed), then presses the buttons of /try.
- `pnpm cheat` makes the seven attempts of /cheat from a terminal, about 35 seconds, no keys. `pnpm test:cheat` presses them in a fresh Chrome. `pnpm test:play` walks /play there, `pnpm test:cover` /cover.
- `pnpm test:wallet` drives the running app in Chrome with a wallet of our own. The app is tested with our own wallet that speaks
  Freighter's protocol, not with the Freighter extension.
- `pnpm year` replays the last year: each fund next to a plain loan ([docs/YEAR.md](docs/YEAR.md)).
- `pnpm check:feeds` asks the feeds for all 27 listed markets.
- `pnpm check:prices` holds the prices of six markets against Yahoo Finance ([docs/PRICES.md](docs/PRICES.md)). While the exchange is closed there is
  nothing to compare: it says so and exits with 2.
- `node scripts/tx-table.mjs` re-checks every recorded transaction on Horizon.

## Where to look in the code

1. [`contracts/trade/src/lib.rs`](contracts/trade/src/lib.rs): `open`, `fill`, `close` and `liquidate`, and
   [`ticks.rs`](contracts/trade/src/ticks.rs): when signed reports make a price.
2. [`contracts/fund/src/lib.rs`](contracts/fund/src/lib.rs): `mint`, `rebalance` and `increase` (flash loan, swap, collateral in one
   call).
3. [`contracts/common/src/lever.rs`](contracts/common/src/lever.rs): when a fund may be levelled and how much it trades. The fund and
   the stress contract share this file, so the replay cannot drift from the real thing.
4. [`contracts/stock-feed`](contracts/stock-feed): two of three signed reports make a price. [docs/STOCK-PRICES.md](docs/STOCK-PRICES.md)
   says how the reporters read the exchanges.
5. [`contracts/notes/src/math.rs`](contracts/notes/src/math.rs): option pricing in fixed point.
6. [`docs/feasibility.md`](docs/feasibility.md): why Mochlos runs its own Blend pools, and what in them is ours.
