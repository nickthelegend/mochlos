# Testing

Counts below are from real runs on Dec 17 2026. Rerun them with the commands shown.

| Suite | Command | Tests | Result |
|---|---|---:|---|
| Reflector adapter (Rust) | `cd contracts && cargo test -p mochlos-oracle-adapter` | 3 | 3 passed |
| Swap desk (Rust) | `cargo test -p mochlos-desk` | 6 | 6 passed |
| Leverage fund (Rust, against **Blend's real v2 wasm**) | `cargo test -p mochlos-fund` | 15 | 15 passed |
| Notes + on-chain option math (Rust) | `cargo test -p mochlos-notes` | 16 | 16 passed |
| SDK unit | `pnpm test` | 7 | 7 passed |
| **Stellar testnet** (real transactions, fresh friendbot accounts) | `pnpm test:testnet` | 5 | 5 passed (funds file 3/3; notes file 2/2, the settle test needs ~15 min) |
| Live read checks (no keys) | `pnpm verify` step 4 | 8 checks | 8 ok |
| **Total automated tests** | | **52** | |

## Fresh-clone run (Dec 19 2026)

From a clean `git clone` (see [JUDGE-FRESH-CLONE.md](JUDGE-FRESH-CLONE.md)): `pnpm verify` passed (Blend wasm hashes,
contract tests 3 + 6 + 15 + 16 = 40, SDK 7, live reads 8 ok); `pnpm keeper` settled expired note #3 from Reflector's
recorded price ([`2d4a279b…`](https://stellar.expert/explorer/testnet/tx/2d4a279be5f4b98a90cc952053394e5ec1a04cda6cf925a5e2d6bb98a8539cbb));
a testnet burner in headless Chrome at 390 px got friendbot funds, swapped to USDC and minted 5 and then 2 USDC of the 3x
fund from the UI ([`ece65517…`](https://stellar.expert/explorer/testnet/tx/ece6551775185ec3742d4884a6d1988c2d4c936691df868de0a5c5f4034c52b5),
[`d44fb0d5…`](https://stellar.expert/explorer/testnet/tx/d44fb0d594593a50807435edae95ff9273c199c87deb2d94759c1cbacdd41880)).
`pnpm test:testnet` (about 25 minutes) was not re-run.

## What the Rust tests run against

- **Blend's real pool.** The fund tests deploy Blend's own v2 wasm in the Soroban test host: comet,
  emitter, pool factory, backstop and the lending pool, from `contracts/vendor/blend` (hash-checked).
  They fund the backstop past Blend's threshold, activate the pool, supply lenders and run the fund
  through the real `flash_loan` and `submit` paths.
- **The only stand-in is the price feed.** `TestFeed` (`contracts/common/src/testfeed.rs`) speaks
  Reflector's SEP-40 interface so tests can move the price and the clock. It is compiled only for tests.
  Every testnet run uses the real Reflector contracts.

Fund tests cover:

- **NAV math:** first mint at 3x, NAV moving 3x the price, a second mint at the current NAV per share,
  pro-rata redeem keeping leverage, full redeem closing the Blend position, and a min-out guard.
- **The band:** a rebalance inside the band is refused; the fund relevers after a +5% rally and
  delevers after a −3% drop.
- **The ripcord:** refused at 3.4x; at 3.63x it pays a bounty of 10 bps of NAV and returns the fund
  to 3x.
- **A stale oracle:** after 901 s, mint, redeem and rebalance all revert, and work again once the
  price is fresh.
- **Wind-down:** mints are blocked, a redeem works while still levered, `unwind` takes the fund to 1x,
  and holders redeem the rest. The inverse fund unwinds to cash. Only the admin can switch wind-down.
- **Inverse −2x:** the NAV move, a delever after a rally, and a full redeem.
- **SEP-41:** transfer, approve, transfer_from, and redeeming shares received from someone else.

Notes tests cover:

- **Pricing:** a Black-Scholes reference value, checked against Python's `math.erf` to 1e-6. The vol
  floor applies on a flat history, and choppy history raises the premium.
- **Locking:** a sale locks the full max payout; the premium guard and vault capacity are enforced.
- **Payouts:** a move inside the cap, exactly the cap on a big move, and 0 on a loss (the buyer loses
  only the premium). Down notes pay on a drop.
- **Settlement:** it uses the recorded expiry slot and ignores a later rally.
- **Refusals:** a stale spot refuses a sale, locked USDC can't be withdrawn, and unlisted markets (NDX)
  have no quote.

Math unit tests cover `exp`, `ln`, `sqrt`, the normal CDF against tables, and realised vol.

## Testnet suite (`packages/sdk/test/testnet`)

No mocks: these tests send real transactions to Stellar testnet through `https://soroban-testnet.stellar.org`.

- `funds.testnet.test.ts` runs 3 tests, one per fund. Each one:
  1. creates a fresh friendbot account and buys USDC on the testnet DEX;
  2. mints 20 USDC of the fund and asserts leverage is inside the band and the shares are worth
     ~20 USDC at NAV;
  3. redeems everything and asserts the round trip cost under 0.3 USDC (two swap fees);
  4. checks each tx on Horizon.
- `notes.testnet.test.ts` runs 2 tests:
  - The contract's realised vol matches the SDK's computation from Reflector's same 20 records, and
    the XLM floor and max payout are right.
  - A fresh account buys a 10-minute XLM note and the vault's locked USDC rises by exactly its max
    payout. The test then waits for Reflector to publish the expiry slot and settles. It asserts the
    payout equals `payoutAt(settle_price)`, the settle price equals Reflector's recorded price for
    that slot, and the lock is released.

Every testnet tx a test sends is appended to `deployments/testnet-txs.jsonl`. `node scripts/tx-table.mjs` re-checks each one on Horizon into `docs/TRANSACTIONS.md`.

## Also exercised live (outside the test runner)

- **Keeper pass:** `pnpm keeper` delevered the −2x fund from −2.109x to −2.000x and settled notes 1
  and 2 from Reflector. The txs are in the README.
- **Haiku explainer:** `pnpm agent "…"` with model `claude-haiku-5-5` made the tool calls
  `get_fund(XLM2S)` and `quote_note(XLM, up, 3x, 10%, 50 USDC, 24 h)`. It answered with the live NAV,
  leverage and premium, and said Nasdaq-100 is "Setup required: Pyth Pro key".
- **Web app:** a testnet burner wallet in headless Chrome got friendbot funds, swapped XLM to USDC,
  minted the 3x fund and bought note #3, all from the UI.

## Not covered

- The Freighter signing path in the web app. Headless Chrome has no extension, so it is written but
  was not exercised.
- Stock and Nasdaq-100 notes. These are BLOCKED on a Pyth Pro key.
