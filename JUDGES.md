# For judges

## Three minutes, no keys

Open [mochlos-stellar.vercel.app](https://mochlos-stellar.vercel.app) and press **Buy 3x SPY**. It makes a testnet wallet in your
browser, gets test money and buys, which takes about half a minute. Then drag the stress slider and level a fund. Every step ends in a
receipt link. The chat on the Keeper page has a daily limit there. Or on your own computer:

```bash
pnpm start        # Node 22 or newer, and pnpm: npm install -g pnpm@10
```

Open the link it prints and go to **/try**.

- **The stock price.** SPYx, the tokenized S&P 500 ETF: median of Kraken, Gate and Raydium. We run the three reporters. On mainnet:
  Pyth Pro. When fewer than two agree there is no new price, and after ten minutes the stock funds say "No fresh price: it waits".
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
   its worth and leverage, the stress contract answers, and both vaults hold at least what they have locked.
5. **The deployed contracts are this source:** it builds the source and compares the sha256 of all 24 contracts of ours, and of
   Blend's 7, with what testnet holds. A difference is red and ends with an error. This needs Rust 1.94.0 and Stellar CLI 30.1.0,
   the versions the deployed files name in themselves; without them it says "NOT COMPARED" and how to get them.

More, if you want it:

- `pnpm test:testnet` sends real transactions from fresh accounts: buys and redeems every fund, sells and settles notes, levels a fund
  for its pay, and compares the stress replay with the contract. It also borrows at Blend's limit until Blend liquidates the loan. About
  40 minutes, mostly waiting for notes to expire and prices to move.
- `pnpm test:try` presses the buttons of /try in a fresh Chrome.
- `pnpm test:wallet` drives the running app in Chrome with a wallet of our own. The app is tested with our own wallet that speaks
  Freighter's protocol, not with the Freighter extension.
- `pnpm year` replays the last year: each fund next to a plain loan ([docs/YEAR.md](docs/YEAR.md)).
- `pnpm check:feeds` asks the feeds for all 27 listed markets.
- `node scripts/tx-table.mjs` re-checks every recorded transaction on Horizon.

## Where to look in the code

1. [`contracts/fund/src/lib.rs`](contracts/fund/src/lib.rs): `mint`, `rebalance` and `increase` (flash loan, swap, collateral in one
   call).
2. [`contracts/common/src/lever.rs`](contracts/common/src/lever.rs): when a fund may be levelled and how much it trades. The fund and
   the stress contract share this file, so the replay cannot drift from the real thing.
3. [`contracts/stock-feed`](contracts/stock-feed): two of three signed reports make a price. [docs/STOCK-PRICES.md](docs/STOCK-PRICES.md)
   says how the reporters read the exchanges.
4. [`contracts/notes/src/math.rs`](contracts/notes/src/math.rs): option pricing in fixed point.
5. [`docs/feasibility.md`](docs/feasibility.md): why Mochlos runs its own Blend pools, and what in them is ours.
