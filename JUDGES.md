# For judges

## Three minutes, no keys

Online: [mochlos-stellar.vercel.app/try](https://mochlos-stellar.vercel.app/try). The chat on the Keeper page has a daily limit
there. Or on your own computer:

```bash
pnpm start        # Node 22 or newer, and pnpm: npm install -g pnpm@10
```

Open the link it prints and go to **/try**. Four buttons: make a testnet wallet, buy the 3x XLM fund, drag the stress
slider, run the keeper. Everything is sent to Stellar testnet and every step ends in a receipt link.

- **No fund may be open for a paid crank when you get to step 4.** XLM needs to move about 0.25% first, which usually
  takes 10 to 30 minutes after the last crank. The keeper looks again every minute while the tab is open. It also
  levels the three first-version funds when they leave their band; those calls pay nothing.
- **Fees are small now, but testnet's storage price can jump.** 1 KB for 30 days cost about 190 XLM on Dec 22 2026 and 0.20 since
  18:40 UTC that day. The fee is on screen before you press. If a step costs more than the test
  wallet holds, the app gets more test XLM first; if even that is not enough, it shows the price and a past run with its links.
- On your own computer the chat on the Keeper page needs `ANTHROPIC_API_KEY` in `.env`. Without it the page says so and the rest works.

## Check the contracts

```bash
pnpm verify       # also needs Rust (https://rustup.rs); no keys, sends nothing; two minutes the first time
```

1. **Blend's wasm** in `contracts/vendor/blend` matches the hashes Blend publishes.
2. **Contract tests** run the funds against Blend's real pool, backstop, factory, emitter and comet wasm.
3. **Unit tests** of the SDK and the server, including the slider's math against recorded answers of the contract.
4. **Live testnet reads:** both pools are active on our Reflector adapters, the adapters return exactly Reflector's
   prices, each fund reports its worth and leverage, the stress contract answers, and the vault holds at least what it
   has locked.

More, if you want it:

- `pnpm test:testnet` sends real transactions from fresh accounts: buys and redeems all nine funds, sells and settles
  notes on three markets, cranks a fund for its bounty, and compares the stress replay with the contract. It also borrows at Blend's limit until
  Blend liquidates the loan. About 40 minutes, mostly waiting for notes to expire and prices to move.
- `pnpm test:wallet` drives the running app in Chrome with a wallet of our own. The app is
  tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension.
- `pnpm test:try` presses the four buttons of /try in a fresh Chrome.
- `pnpm check:feeds` asks Reflector for all 21 listed markets.
- `node scripts/tx-table.mjs` re-checks every recorded transaction on Horizon.

## Where to look in the code

1. [`contracts/fund/src/lib.rs`](contracts/fund/src/lib.rs): `mint`, `rebalance` and `increase` (flash loan, swap,
   collateral in one call).
2. [`contracts/common/src/lever.rs`](contracts/common/src/lever.rs): when a fund may be cranked and how much it trades.
   The fund and the stress contract share this file, so the replay cannot drift from the real thing.
3. [`contracts/notes/src/math.rs`](contracts/notes/src/math.rs): option pricing in fixed point.
4. [`docs/feasibility.md`](docs/feasibility.md): why Mochlos runs its own Blend pool, and what in it is ours.
