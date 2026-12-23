# Testing

Every count below is from a real run on Dec 22 2026, the offline row on Dec 23. Rerun them with the command shown.

| Suite | Command | Tests | Result |
|---|---|---:|---|
| Leverage fund, against **Blend's real v2 wasm** (Rust) | `cd contracts && cargo test -p mochlos-fund` | 21 | 21 passed |
| Notes, writer vault, pricing math (Rust) | `cargo test -p mochlos-notes` | 16 | 16 passed |
| Swap desk (Rust) | `cargo test -p mochlos-desk` | 6 | 6 passed |
| Stress replay, against the real fund (Rust) | `cargo test -p mochlos-stress` | 6 | 6 passed |
| Reflector adapter (Rust) | `cargo test -p mochlos-oracle-adapter` | 3 | 3 passed |
| Batch reader (Rust) | `cargo test -p mochlos-lens` | 1 | 1 passed |
| SDK, keeper and server, offline | `pnpm test` | 110 | 110 passed |
| **Stellar testnet**: SDK and keeper, real transactions from fresh accounts | `pnpm test:testnet` | 31 | 31 passed |
| **Stellar testnet**: every agent tool, reads only | same command | 12 | 12 passed |
| **Total** | | **206** | |

The app itself, in Chrome: `pnpm test:wallet`, 47 of 47 checks ([below](#a-wallet-that-speaks-freighters-protocol)), and
`pnpm test:widths`, 88 of 88 screens ([below](#every-screen-at-eight-widths)). Both also run in
[GitHub Actions](.github/workflows/browser.yml), by hand or on a `browser/` branch.

`pnpm verify` runs the first seven rows plus 25 read-only checks of the live contracts. The same tests, the typecheck,
the web build, the start command and the Docker image run in
[GitHub Actions](.github/workflows/ci.yml) on every push. The testnet suites run
there too, by hand or on a `testnet/` branch ([testnet.yml](.github/workflows/testnet.yml), about 20 minutes), all but one: the
real loan that waits for the market to break it, which can take over an hour.

## A fresh clone

[GitHub Actions](.github/workflows/fresh-clone.yml) does what the README says on a clean Linux machine: it clones `main`, and has
no cache, no pnpm, no Rust and no keys. Dec 22 2026, commit [`5e32743`](https://github.com/nickthelegend/mochlos/commit/5e32743), nothing failed:

| Step | Time |
|---|---:|
| `git clone`, then `npm install -g pnpm@10` | 2 s |
| `pnpm start`, until the app answers: 530 packages and the build | 26 s |
| The four buttons of /try in Chrome: a wallet, a $25 buy, the slider, a levelling that paid 0.0050 USDC | 26 s |
| Rust, with rustup | 8 s |
| `pnpm verify`, the first time: most of it compiles the contracts and Blend's test host | 117 s |
| `pnpm verify`, the second time | 28 s |
| Instead of pnpm: `docker compose up --build` | 63 s |

The first run, on [`1529ae1`](https://github.com/nickthelegend/mochlos/commit/1529ae1), passed too. It showed what was missing: the README didn't say how to get pnpm and Rust, pnpm
asked about build scripts nobody needs, and `pnpm verify` was silent for a minute and a half while it compiled. All three are fixed.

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
| Notes, the second contract | a winner who can't receive USDC is owed and holds nothing up; a large deposit around a purchase doesn't bring the premium back; the premium goes back when there is no price for 7 days, not a second sooner, and never while there is one; 24 random runs with four writers against a second bookkeeping; 200 open notes measured on the built wasm. The 39 tests on a clean checkout: [the log](deployments/notes-2-build.log). The contract was also broken on purpose in 12 ways; two got past the tests at first, both tests were sharpened, and each one is caught now |

## Offline tests of the SDK and the server

The slider in the app runs the contract's math in TypeScript. The unit tests replay recorded answers of the deployed
stress contract and compare every point as integers, so a one-unit difference fails. The server tests check that it
never serves a file outside the built app, and that it starts on the next port, and prints that link, when another app
holds its own on 127.0.0.1, `::1` or all addresses. They also put every line of `.env.example` in a `.env` and check that the
server does what it says, that a real environment variable wins, and that an empty line changes nothing. For the chat online
they hold a connection open for 35 quiet seconds, the way the proxy in front of it does, and ask on it.

## Testnet suites

No mocks: they talk to `https://soroban-testnet.stellar.org` and send real transactions.

- **Funds** (9 tests, one per fund): a fresh friendbot account buys USDC on the testnet DEX, buys 20 USDC of the fund,
  checks the leverage and the shares' value, redeems everything, and checks that the round trip cost under 0.3 USDC.
- **Stress** (10 tests): the app's replay equals the contract's for each fund at 1x, 6x and 20x, on that minute's prices, and
  still does when Reflector drops its oldest price in between.
- **Keeper** (2 tests): the scan agrees with every fund's own quote; a fresh account cranks an open fund and its USDC
  balance rises by exactly the bounty in the event. This one is skipped when no paid crank is open.
- **Notes** (3 tests): the contract's volatility matches the SDK's from the same Reflector records; all 21 markets give
  a quote; 10-minute notes on XLM, BTC and the euro lock their payout, settle at Reflector's recorded price and release
  the lock.
- **The second notes contract** (2 tests, about 15 minutes, waits for a price; run on Dec 23 2026 before our keeper knew the contract): a winner
  closes the trustline and the note still settles, the payout is owed ([`04e69dbe`](https://stellar.expert/explorer/testnet/tx/04e69dbe846ca1626ad0a6bbb315b4c07a956542a4f0d439fc5a24da5980ca2c)); the trustline opens
  ([`56170583`](https://stellar.expert/explorer/testnet/tx/56170583b565ddf3a23c9556d6968d8291ad0b9afbddab73351a45af25c4b7ad)) or closes ([`01690b20`](https://stellar.expert/explorer/testnet/tx/01690b20a807d25f1dab1ad0297a3b2a0e991e1782d05d3f3f9d80c7f1e57c71)) between simulation and ledger, and both settle; somebody else sends the
  owner everything that is owed, once ([`d1db53ec`](https://stellar.expert/explorer/testnet/tx/d1db53ecf40c488ed5a6e8964187d8becce20daf822a24e1738638d33610b631)). A buyer who deposits before the purchase and withdraws after it
  ([`f602aba4`](https://stellar.expert/explorer/testnet/tx/f602aba44a63ecbe2a2520f0707ed1667406a5b27c7e1af22b75f73a43b796e2)) has paid the premium.
- **Network fees** (2 tests): a first buy costs what the simulation showed, within a tenth; a try signed too low on
  purpose is refused by testnet with `INSUFFICIENT_REFUNDABLE_FEE`, and the one retry lands.
- **Fees when storage is dear** (2 tests, and 2 for the keeper): an offer above 429 XLM goes out in a fee bump and pays only the real fee; an
  account that can't cover an offer gets a throwaway's XLM merged in first; a wallet that only signs ordinary transactions has
  its fee paid by a throwaway. A keeper with no XLM left tops up, opens its USDC trustline
  and settles the notes that are due (skipped when none is).
- **Interest and Blend's auction** (1 test, about 20 minutes, waits for Reflector to move): two throwaway accounts borrow at
  Blend's limit. When the price made one unhealthy, Blend refused 59% and accepted the 57% our model named ([`cb1e241d`](https://stellar.expert/explorer/testnet/tx/cb1e241d3905011b5b4c0091c877b9fb4583377890c9829a9c26c03be58f1e66)).
  Bought 186 ledgers later ([`4478a983`](https://stellar.expert/explorer/testnet/tx/4478a983d5d61db4998aed3bfe080472e317a5c91074e6a288aa7bd7915d6765)), it cost the loan $46.9966 of collateral for $46.0971 of debt; the model says the same
  to the fourth decimal. The interest it owed was within 5% of the model.
- **Agent tools** (12 tests): each tool the chat can call answers from testnet, and the one that sends is refused by
  default.

Each transaction is added to `deployments/testnet-txs.jsonl`, and `node scripts/tx-table.mjs` re-checks all of them on
Horizon into [docs/TRANSACTIONS.md](docs/TRANSACTIONS.md).

## A wallet that speaks Freighter's protocol

`apps/web/test/wallet/freighter.mjs` stands where the Freighter extension would. It answers the messages
`@stellar/freighter-api` posts to the page, with the rules read from the extension's source: a site is allowed per account and
network, and a wallet on another network can't sign. The app, Stellar Wallets Kit and the library run unchanged. The keys are
throwaway testnet keys that stay in the test's own process. **The app is
tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension.**

`pnpm start`, then `pnpm test:wallet`. Eleven visitors, 47 checks, ten transactions read back from the ledger, Dec 22 2026:

| The person | What the app did | On testnet |
|---|---|---|
| says no, or closes the window, when connecting | stays disconnected: "Cancelled in the wallet. Nothing was sent." | |
| connects an account the ledger has never seen | has Friendbot fund it, then swaps XLM for USDC | [`988500d8`](https://stellar.expert/explorer/testnet/tx/988500d8781563baf7a4de9f1968bb83a6e0fb952053771ed19ad11a573e73fc) |
| refuses to sign a buy | says so; the account's sequence number did not move | |
| buys $25 of 3x XLM, then sells it all | both land | [`d4187946`](https://stellar.expert/explorer/testnet/tx/d41879464a74261303e4a5badc451d93e5ab8c187fed1397e4ddd341cd3dcf26), [`b674de1e`](https://stellar.expert/explorer/testnet/tx/b674de1e2dfb3aa042ede3c0588b25001173c230c2f6babeb556a10d00b0060e) |
| buys a BTC note; puts $25 in the vault | both land | [`5e10d32e`](https://stellar.expert/explorer/testnet/tx/5e10d32e87b46e5ddadfee96e41dff6ba68296948546dfad166b36aebb0ed0ed), [`6764a3e5`](https://stellar.expert/explorer/testnet/tx/6764a3e54c423239ed44311c1586832e14f6eabea4161f59f9ef070cc8daa15d) |
| reads the network fee before buying a fund and a note, 20 minutes after storage got cheap | 0.04 and 0.20 XLM on screen; testnet charged 0.035 and 0.174. The guided path says "under 0.01 XLM" | [`e215206c`](https://stellar.expert/explorer/testnet/tx/e215206c41c889b85858a04c4611b2925faf500cd8387d45db168b68472c0f70), [`8695952f`](https://stellar.expert/explorer/testnet/tx/8695952fb026fa85b2f8ef775e4d5b079c71445bedb485fedbda62dbee026c4c) |
| has the wallet on mainnet | the button reads "Switch Varial to Testnet", and works after the switch | [`426795cb`](https://stellar.expert/explorer/testnet/tx/426795cbd5e988c63a0dc1fdba1358b96f53bfb373ce20663b3526bfe8f67787) |
| changes network just before signing | the wallet refuses, nothing is sent | |
| changes to another account in the wallet | the wallet signs with the account the app shows | [`6ede716b`](https://stellar.expert/explorer/testnet/tx/6ede716b89f37a2e815f00adc64a91879ea91094468f51371c12530b00e189bc) |
| removes the app's account from the wallet | the app sees the wrong signature: "Switch it back to GCBA…SDVQ. Nothing was sent." | |
| has the wallet locked: when connecting, on reload, when signing | unlocks in the wallet's window; a reload opens no window | [`97470070`](https://stellar.expert/explorer/testnet/tx/9747007051c13ce970f30e23bf3b9d74746dbd0b2ecf328c7e68e7c4889df7d8) |
| meets a fee above 429 XLM | signs an ordinary transaction; a throwaway account pays in a fee bump | [`69f832a9`](https://stellar.expert/explorer/testnet/tx/69f832a990b61ffc332be82eb118e63f5f54c31bf699f1528b54549b3a6e71af) |
| is handed a fee bump by the page | the protocol carries it, signed, and it lands | [`ff037435`](https://stellar.expert/explorer/testnet/tx/ff0374359d5155e0945af61f8fb9012ed616356891ca916f2efb447bf1246ba6) |
| asks for more 3x XLM than the desk can fill | "Largest size now: $1,309", and one tap puts that in the box | |
| comes when the desk is nearly empty, or empty | $25, $100 and $500 are off and it says "Largest size now: $12"; empty, "The desk is out of XLM." The guided path buys 3x BTC instead | |

The high fee and the low stock are made in the test browser, by changing what the simulation answers; every transaction is real. Writing and running it
found three faults, now fixed: Stellar Wallets Kit 2.8.0 ships `@stellar/freighter-api` 6.0.0, which never tells the wallet which
account to sign with (pinned to 6.0.2 in `pnpm-workspace.yaml`); the app did not notice a changed account or network; and a
locked wallet would have opened its window on every page load.

Read in the wallets' source, not run: the app only ever asks for a signature on an ordinary transaction, never a fee bump or a
separate authorization, because Rabet can sign neither. Hana's source is not public.

## Every screen at eight widths

`pnpm start`, then `pnpm test:widths`: 11 screens at 375, 390, 768, 1000, 1100, 1180, 1280 and 1440 px on the live contracts. A
screen fails when text is cut, leaves the page or its box, or is printed over other text, when a fee or a reward reads as
nothing, when a choice stands alone on a last line, when the page scrolls sideways or throws an error, or when the first
screen has more than 45 words (35 on the landing page; the docs have no limit). It leaves a picture of every screen.

## When testnet storage is dear

It was, on Dec 22 2026: 1 KB for 30 days cost 131 XLM at 15:53 UTC and about 190 at its peak. At 18:40 UTC (ledger 6388230) testnet
raised its storage target from 7 to 9 GB, and the price fell to 0.20. It rises again if testnet grows past 9 GB, so the fee bump
and the top-up stay.

Network fees in XLM for a new visitor's walk, by the price of 1 KB for 30 days. The
fees are one real walk's, scaled with the price; `packages/sdk/test/unit/prices.test.ts` checks every row. *Quiet days* is
how long nobody had used the app: the first caller pays the shared storage's overdue rent, and each step here pays its own.
None is due before March 12 2027, because the shared storage is paid ahead ([README](README.md#testnet-storage)).
*bump*: more than an ordinary transaction can offer, so it goes out in a fee bump. *top-up*: a throwaway account's XLM is
merged in first. *past run*: it can't be paid, so the app shows the price and a real past run instead.

| Price | Quiet before | Buy | Level | Note | Deposit | Second note | Withdraw | Redeem |
|---:|---|---|---|---|---|---|---|---|
| 500 | none | 86 | under 1 | 465 (bump) | 86 | 383 | under 1 | under 1 |
| 500 | 7 days | 671 (bump) | 278 | 503 (bump) | 124 | 383 | under 1 | under 1 |
| 1,500 | none | 258 | under 1 | 1,394 (bump) | 258 | 1,150 (bump) | under 1 | under 1 |
| 1,500 | 7 days | 2,012 (bump) | 835 (bump) | 1,509 (bump) | 372 | 1,150 (bump) | under 1 | under 1 |
| 4,000 | none | 688 (bump) | 1 | 3,717 (bump) | 687 (bump) | 3,067 (bump) | under 1 | 1 |
| 4,000 | 7 days | 5,366 (bump) | 2,226 (bump) | 4,023 (bump) +1 top-up | 993 (bump) | 3,067 (bump) | under 1 | 1 |
| 60,000 | none | 10,322 (bump) +1 top-up | 16 | 55,757 (bump) past run | 10,306 (bump) +1 top-up | 46,008 (bump) past run | under 1 | 17 |

What a visitor stores lives for the 31 days the deployed contracts set. The app adds none.

## Done by hand in a real browser

With `pnpm start` and headless Chrome, using the app's own testnet wallet: the whole `/try` path (wallet, buy, stress,
two paid cranks) in under a minute, a redeem, two notes, a vault deposit, and a chat question with its tool calls. Every
route was checked at 375, 390, 768, 1000, 1180, 1280 and 1440 px, with and without a wallet, for overflow, text size, contrast, tap targets and
console errors.

## Not covered

- **The real wallet extensions.** Freighter (now Varial), xBull, Rabet, Hana and Albedo are wired through Stellar Wallets Kit,
  but nobody has signed with one of them yet. Only Freighter's protocol was tested, with a test wallet.
- **One test failed once, and we don't know why.** `packages/sdk/test/unit/top-up.test.ts` ("refuses on any network but testnet, before
  it asks for anything") failed in one run on Dec 23 2026 at 19:44 UTC. It has passed in every run since. We didn't find the cause; the
  Mac was heavily loaded.
