# Testing

Every count below is from a real run on Dec 22 2026. Rerun them with the command shown.

| Suite | Command | Tests | Result |
|---|---|---:|---|
| Leverage fund, against **Blend's real v2 wasm** (Rust) | `cd contracts && cargo test -p mochlos-fund` | 21 | 21 passed |
| Notes, writer vault, pricing math (Rust) | `cargo test -p mochlos-notes` | 16 | 16 passed |
| Swap desk (Rust) | `cargo test -p mochlos-desk` | 6 | 6 passed |
| Stress replay, against the real fund (Rust) | `cargo test -p mochlos-stress` | 6 | 6 passed |
| Reflector adapter (Rust) | `cargo test -p mochlos-oracle-adapter` | 3 | 3 passed |
| Batch reader (Rust) | `cargo test -p mochlos-lens` | 1 | 1 passed |
| SDK and server, offline | `pnpm test` | 30 | 30 passed |
| **Stellar testnet**: SDK, real transactions from fresh accounts | `pnpm test:testnet` | 25 | 25 passed |
| **Stellar testnet**: every agent tool, reads only | same command | 12 | 12 passed |
| **Total** | | **120** | |

`pnpm verify` runs the first seven rows plus 19 read-only checks of the live contracts. The same tests, the typecheck,
the web build, the start command and the Docker image run in
[GitHub Actions](.github/workflows/ci.yml) on every push. The testnet suites are not in CI, because they need friendbot
and about 20 minutes.

## What the contract tests run against

- **Blend's real pool.** The fund tests deploy Blend's own v2 wasm in the Soroban test host: comet, emitter, pool
  factory, backstop and lending pool, from `contracts/vendor/blend` (hash-checked). They fund the backstop, activate
  the pool, supply lenders and run the fund through the real `flash_loan` and `submit`.
- **The only stand-in is the price feed.** `TestFeed` (`contracts/common/src/testfeed.rs`) speaks Reflector's interface
  so a test can move the price and the clock. It is compiled only for tests. Every testnet run uses Reflector itself.

| Area | What is checked |
|---|---|
| Funds | first mint at 3x; worth moves 3x the price; pro-rata redeem; full redeem closes the Blend position; a minimum-out guard; shares move and redeem like any token |
| Levelling | refused inside the band; a +5% rally and a −3% drop are corrected; the ten-minute schedule opens only with enough drift; the caller is paid the quoted bounty |
| Ripcord | refused at 3.4x; at 3.63x it pays and returns the fund to 3x |
| Stale oracle | after 901 s mint, redeem and crank all refuse, and work again when the price is fresh |
| Wind-down | no new mints; redeem still works; `unwind` clears the debt; only the admin can switch it |
| Stress | the replay matches the real fund step by step through a crash and a squeeze; the plain loan dies where Blend would liquidate it |
| Notes | premium against a reference Black-Scholes value; the volatility floor; the whole payout locked at sale; payouts inside the cap, at the cap and at zero; settlement at the recorded price; stale prices and unlisted markets refused; locked USDC cannot be withdrawn |

## Offline tests of the SDK and the server

The slider in the app runs the contract's math in TypeScript. The unit tests replay recorded answers of the deployed
stress contract and compare every point as integers, so a one-unit difference fails. The server tests check that it
never serves a file outside the built app.

## Testnet suites

No mocks: they talk to `https://soroban-testnet.stellar.org` and send real transactions.

- **Funds** (9 tests, one per fund): a fresh friendbot account buys USDC on the testnet DEX, buys 20 USDC of the fund,
  checks the leverage and the shares' value, redeems everything, and checks that the round trip cost under 0.3 USDC.
- **Stress** (9 tests): the app's replay equals the contract's for each fund at 1x, 6x and 20x, on that minute's prices.
- **Keeper** (2 tests): the scan agrees with every fund's own quote; a fresh account cranks an open fund and its USDC
  balance rises by exactly the bounty in the event. This one is skipped when no paid crank is open.
- **Notes** (3 tests): the contract's volatility matches the SDK's from the same Reflector records; all 21 markets give
  a quote; 10-minute notes on XLM, BTC and the euro lock their payout, settle at Reflector's recorded price and release
  the lock.
- **Network fees** (2 tests): a first buy costs what the simulation showed, within a tenth; a try signed too low on
  purpose is refused by testnet with `INSUFFICIENT_REFUNDABLE_FEE`, and the one retry lands.
- **Agent tools** (12 tests): each tool the chat can call answers from testnet, and the one that sends is refused by
  default.

Each transaction is added to `deployments/testnet-txs.jsonl`, and `node scripts/tx-table.mjs` re-checks all of them on
Horizon into [docs/TRANSACTIONS.md](docs/TRANSACTIONS.md).

## Done by hand in a real browser

With `pnpm start` and headless Chrome, using the app's own testnet wallet: the whole `/try` path (wallet, buy, stress,
two paid cranks) in under a minute, a redeem, two notes, a vault deposit, and a chat question with its tool calls. Every
route was checked at 1440 and 390 px, with and without a wallet, for overflow, text size, contrast, tap targets and
console errors.

## Not covered

- **Wallet extensions.** Varial (the new Freighter), xBull, Rabet, Hana and Albedo go through the same Stellar Wallets
  Kit path as the burner, but nobody has signed with one of them yet.
- **Stocks and the Nasdaq-100.** BLOCKED: setup required, Pyth Pro key.
