# Testing

On January 1, 2027 we reran the offline suite and Trade's Rust tests, and traded on testnet with its second version and with the one that has [a pool for each market](#pools). The other Rust and Stellar testnet results come from the December 23–30 runs.

| Suite | Command | Tests | Result |
|---|---|---:|---|
| Trade and its pools (Rust) | `cd contracts && cargo test -p mochlos-trade` | 92 | 92 passed |
| Trade's list of reporters (Rust) | `cargo test -p mochlos-reporters` | 2 | 2 passed |
| Leverage fund, against **Blend's real v2 wasm** (Rust), 9 of them for the stock funds | `cargo test -p mochlos-fund` | 30 | 30 passed |
| Notes, writer vault, pricing math (Rust) | `cargo test -p mochlos-notes` | 39 | 39 passed |
| Stock feed: two of three signed reports (Rust) | `cargo test -p mochlos-stock-feed` | 27 | 27 passed |
| Swap desk (Rust) | `cargo test -p mochlos-desk` | 6 | 6 passed |
| Stress replay, against the real fund (Rust) | `cargo test -p mochlos-stress` | 6 | 6 passed |
| Price adapter (Rust) | `cargo test -p mochlos-oracle-adapter` | 3 | 3 passed |
| Batch reader (Rust) | `cargo test -p mochlos-lens` | 1 | 1 passed |
| SDK, keeper, server, reporters and page, offline | `pnpm test` | 345 | 345 passed |
| **Stellar testnet**: SDK and keeper, real transactions from fresh accounts, and every agent tool | `pnpm test:testnet` | 66 | 65 passed, 1 skipped ([the runs](#the-testnet-runs)) |
| **Total** | | **617** | 616 passed, 1 skipped |

These totals combine the runs below. The offline count includes IPv6 port cases when loopback is available.
The separate [built-Wasm notes test](contracts/notes/src/full_test.rs), [live reporter tests](packages/reporter/test/live), browser scripts and live reads are outside the total.

<a id="pools"></a>

### January 1, evening: a pool for each market

**The contract.** 92 tests passed: the 84 from before, adapted to [40 pools](docs/HOW.md#pools), and 8 new ones in [pools_test.rs](contracts/trade/src/pools_test.rs). One market's loss leaves the other pools as they were. Money leaves only the pool it went into.
What one pool has locked holds up nobody in another. A hedge cancels the exposure when the price rises and when it falls, to within its fees.
The random run has three pools instead of one, nine runs of 500 steps instead of six, and checks after every call that at most one pool has changed. [Ten mistakes made on purpose](deployments/pools-mistakes.log): the tests catch all ten.

**Offline.** 345 tests passed: 149 of the SDK, 62 of the keeper, 73 of the reporters, 61 of the page. The code check at 17:12 UTC found all 35 contracts on testnet to be their source, byte for byte.

**At real prices, on a copy.** Our server didn't sign prices for [the new contract](https://stellar.expert/explorer/testnet/contract/CCWVORPVP75WE45CXIRLNWT4NBRKGKBKEL4AN7WJCWHY2S4M4ZIR6RBQ) yet when we ran this. So it ran on [a copy](https://stellar.expert/explorer/testnet/contract/CCDZTN2V6UP4NTCPUZ34XWA52BBO3VGQHK6K5VTNIVTBX4ANFLEQRRBF) of the same code with the same 40 pools. Its reporters' keys were made for it on our Mac, and they read
the same five exchanges. The wallets were throwaway ones of ours ([every step](deployments/pools-proof.jsonl)):

- 1,000 USDC [into NVDA's pool](https://stellar.expert/explorer/testnet/tx/cc4586d5da09f309d1d47fc3854eadc96f9accef7e17d36f0cf0dff3680cfa2f) and 500 [into SPY's](https://stellar.expert/explorer/testnet/tx/7ad8a2b82286b0d722b0027af809716f2dbe5e9609aaa9c24d04321e3e4b7261), from one wallet.
- Another wallet goes long NVDA at 25x with 100 USDC: [ordered](https://stellar.expert/explorer/testnet/tx/62fbf3b9d4da7aa9899b0f7b44bfbe185776e5cf523bc248d0e400d8659425a8), [opened](https://stellar.expert/explorer/testnet/tx/14841ba23650f0805a8087c0560acdb77b884dc38522b7159c73e2e517f51e32).
- The first wallet has a sixth of that pool, so it is short 416.67 USD of NVDA. The hedge is a long of 500 USD at 5x: [ordered](https://stellar.expert/explorer/testnet/tx/ebfc9d6d09b55cb05d012661a2824b6cbc52b3306e654b85c911036cec2c0ff2), [opened](https://stellar.expert/explorer/testnet/tx/830b8e2551498b267352772644765da35d42b3f0b7a2973050a2ac559e8c1252). After it, 499.99 short through the pool and 500.00 long.
- We watched for seven minutes. At its furthest NVDA had gone from 135.509 to 135.432: the part of the pool had gained 0.2841 USDC and the hedge had lost 0.2859, 0.0018 down together. That was a small move, 0.06%. Larger ones, 6% up and down, are in the contract's tests.
- The long [closed](https://stellar.expert/explorer/testnet/tx/861b93350a6fbe77bddc2fcf7717cb647e1b1bdd9998d2643a960f7a2087a4ee) with 96.20 of its 100 USDC back, the hedge [closed](https://stellar.expert/explorer/testnet/tx/8947362d45b5c5764b049851b7f5a8c557e999b0e567e21fce217c0ffc81f830) with 99.27 of 100. SPY's pool had 10,500.0000 USDC, 10,500.0000 shares and nothing locked before, during and after these trades.
- An hour after the deposits it took everything out. NVDA's pool had another trade open then, so that one needed a signed price: [asked](https://stellar.expert/explorer/testnet/tx/eda5cd25a1ad8d522202cea3285b3720261d0dd2eb56ea3817767f521e00fd01), [1,000.57 USDC paid out](https://stellar.expert/explorer/testnet/tx/5928c3338ef8660ab1d7824f901964ee541fc66a724dc22dffe91c946cd50171)
  4.6 seconds after its tick. In SPY's nothing was open, and [499.51](https://stellar.expert/explorer/testnet/tx/d04a7d3ef7b992e90bf5156bf1f2e62edbb97f6760902d1709fcb6df8d45360a) came back at once. The page tests below had traded in both pools in the meantime.
  The wallet had 5,691.39 USDC before all of this and 5,690.75 after it: the fees of the hedge, less its part of what the pools took in.

**On the page.** `pnpm test:pools` with that copy: two new visitors in Chrome, each with a wallet the page makes. One deposits 100 USDC into NVDA's pool, the other goes long, the first one presses Hedge, and both close. It passed twice, at 17:28 and 17:36 UTC:
[a deposit](https://stellar.expert/explorer/testnet/tx/f567083fe365902f7a149aa856a3dce2681dacaf1f4e9c85949a6a56154a3251), [its hedge](https://stellar.expert/explorer/testnet/tx/eb048932bedf2f49d096232bd8c3fdf7d3689916e55dd195bba0f2b6b9a2558a), [the long closed](https://stellar.expert/explorer/testnet/tx/b1bf17e27c83b789f2e4f9757ca7945b250f0ffe12dbbaa31c06b7d2418542ec), [the hedge closed](https://stellar.expert/explorer/testnet/tx/965db46b2e66ba7531abc42e5166df7c372336f048c1b5da2dfd2e0c77546a8d).
Then we made the page read the pool again as soon as the hedge opens, and the next run, at 18:23, stopped halfway. Somebody's trade was open already, and the test pressed Hedge before the page had seen the new one: the page reads the pool every 20 seconds.
So it [hedged](https://stellar.expert/explorer/testnet/tx/5aac632a24c0740dd6bea211e65ffd44ce993f53f610e84bfa69c7027e2aacd8) the 4.71 USD it showed and then asked for the other 47.08. The test now waits for the new trade. At 18:40 it passed on AAPL: [deposit](https://stellar.expert/explorer/testnet/tx/d0aff8d294c6d10abebaaf394004d4816490a2722f191b033bae01a97d192016), [hedge](https://stellar.expert/explorer/testnet/tx/78643593128909187e78a9edbec8fd18cea2b31d0740c3d390df7a6b48af76ae), after which the page showed $0.00 open, [the long closed](https://stellar.expert/explorer/testnet/tx/051c271b0e3d78ff3e28e3146837f8943bb421662d16b828b4f819b5ddd35f30), [the hedge closed](https://stellar.expert/explorer/testnet/tx/16cd8b3324581ef572beae637ab24720440b09e24c91686516e59605540286a3).
`pnpm test:play` passed there too, on a computer and on a phone. `pnpm test:checks` stopped there: it goes for somebody's open trade, and the copy had none.
The list of pools, a pool's page, its Hedge and the first pool at 375, 390, 768, 1000, 1180 and 1440 px: 24 of 24 pictures without a cut text, at most 41 words on the first screen.
Built without the switch, the page is the one from before: 14 of 14 pictures, with the one pool.

**On the page online,** in the contract with the 40 pools itself, minutes after the page had switched to it. Two new visitors in Chrome on [mochlos-stellar.vercel.app](https://mochlos-stellar.vercel.app), each with a wallet the page made, at real prices. Times are UTC, January 1:

- 18:47:43, one of them puts 500 USDC [into NVDA's pool](https://stellar.expert/explorer/testnet/tx/9fd093a1df9417a3fbea4706304f19aaab6d955d8fd802e0f1185aa414c7d101) and gets 500 shares, an eleventh of it.
- 18:48:13, the other one's long on NVDA, 100 USDC at 25x, [opens](https://stellar.expert/explorer/testnet/tx/fe8e10d958732c14873db7db3e45449edc90fe27bbf73d27f831fef58b8a0fe7). Now the first one is 227.29 USD short through the pool.
- **Hedge** asks for a long of 250.00 at 5x, with 50 USDC: [ordered](https://stellar.expert/explorer/testnet/tx/affed1a57f63ca7c0689b4b1fcee505dbcd71e6ab5c5e4dcfe1b74801bc564de) at 18:48:43, [opened](https://stellar.expert/explorer/testnet/tx/61b88b6b291fc8d87ffdff58f2af79f83617e4cc095d87313f802464df01a3e7) at 18:48:53. After it, 250.02 short through the pool and 250.00 long.
- 18:49:23, the other one's long [closes](https://stellar.expert/explorer/testnet/tx/71be1082996fd7eb50a428c4c586c2ef02c718709d2adf5f08e0bfac7bcbcd0e) with 97.86 of its 100 USDC back.

Our keeper on the server sent each fill about 4.2 seconds after its tick. At 18:50:58 we read all 40 pools: NVDA's had 5,502.21 USDC, 2.57 of it from fees, and the other 39 held exactly what we had put in.
The first visitor left the hedge open. Closing a hedge was pressed on the copy's page only, and Withdraw on neither.

**Not tried:** a hedge that is liquidated at real prices; a deposit from Freighter; Withdraw on the page, which is free only an hour after the deposit: the two withdrawals above came from a script.

### January 1: Trade's second version

**The contract.** 84 tests of Trade and 2 of its list of reporters passed. They include random runs with leverage up to 50x and a second bookkeeping.
The code check compared all 34 contracts on testnet with their source, byte for byte, at 08:01 UTC.

**At real prices, with throwaway wallets** ([every step](deployments/perps-proof.jsonl)):

- SPY long at 50x [opened](https://stellar.expert/explorer/testnet/tx/e70be08e94530abd63e16a2864bf1396cf787c87fc4392ac8d17d0a4d2c9ba6a), [half closed](https://stellar.expert/explorer/testnet/tx/1b7113eba9dc1077f35785c7b81d5440075d631ecfb5217735cb5fe98f08cfee), [closed](https://stellar.expert/explorer/testnet/tx/e5c6010a75f2f30af2b4429c3997fa449e9191cc9c971fe4888ef332ca884dde). NVDA short at 25x [opened](https://stellar.expert/explorer/testnet/tx/e2c1da309bc99d8c6f46b5260576f6d893fc5bf6ecbbc76b555970c65c7c5788), [margin added](https://stellar.expert/explorer/testnet/tx/3755284244aa4e829506f48501528d88e7c57785222a0af10d2b2370557bab98), [closed](https://stellar.expert/explorer/testnet/tx/19efabeabca2c6b2f9976fd8d9e1aa120593b43e1bbc4b0ba7a32c8c11dcacd4).
  A stop loss on QQQ at 50x [reached](https://stellar.expert/explorer/testnet/tx/7ec06b889759edda5d31428a9c64561e892a9b3cd392657af92801ad51bf08d0). A limit order on AAPL [placed](https://stellar.expert/explorer/testnet/tx/d77171dc7b6524155f1ba52064f9f06c34b3da947582ac86d9dab224a9de3f2b) and [cancelled](https://stellar.expert/explorer/testnet/tx/d2b96d5405a61ea41bd7df7666e5d40c8def566cdfbb185a25e9a3a7cd070793), all of it back. 200 USDC [into the pool](https://stellar.expert/explorer/testnet/tx/74dacb9426c8077842718c70790710323d321727f22d0d336b0cf5d2df54d53c), and [199.81 out again](https://stellar.expert/explorer/testnet/tx/f10f904d37f1abb66382f56aba3102d2ce9473d5f9575f19bec241656e7a5f92) an hour later.
- **Each of the 40 markets, opened and closed once at its highest leverage,** long and short in turn, with 2 USDC each, 07:37 to 07:54 UTC. All 40 opened and closed.

**Seven calls the contract has to refuse** were refused, each in its own ledger: 7 of 7 in the [test](packages/sdk/test/testnet/cheat.testnet.test.ts), and 7 of 7 from [the terminal](SECURITY.md#how-trades-are-checked).

**A drill at made-up prices,** on a second copy of the contract with test signers: a liquidation at 50x, a price that jumps past the line, a win up to the cap, a limit order,
and forty small orders due at once. 44 checks were right and one was wrong ([the log](deployments/perps-drill-2027-01-01-07-27.log)). With the forty orders waiting, the drill wants a large order and a liquidation done
within 15 seconds of their price. The large order took 21.3. We ran that part again: the large order took 14.5, but the liquidation 20.5 ([the log](deployments/perps-drill-2027-01-01-07-53.log)).
The contract still takes an order's price for 30 seconds, and all forty opened. On December 24 both had stayed under 11 seconds. This time the keeper ran on our Mac next to other work. We haven't found out
whether that is the reason. At real prices, the keeper on our server filled 104 orders and closes that day until 08:10 UTC: the slowest 10.1 seconds after its price, half of them within 4.2.

### December 31 judge fixes

On `bcae8df`, `pnpm typecheck` passed. All 314 offline tests passed (134 SDK, 61 keeper, 63 reporter, 56 web).
They cover ETF selection, waiting and filled orders after an empty wallet read, tick expiry, the 24h reference, short
candles, gaps, restarts, the history bound, late ticks, fund receipts, liquidation returns and crossing limits on both sides.
All 74 trade tests passed with `cd contracts && cargo test --locked -p mochlos-trade`, including the liquidation payout.
The production web build and reporter bundle passed. The four changed Chrome scripts passed `node --check`.

**In Chrome, Dec 31 2026, 00:02 to 00:12 UTC, against `pnpm start` and testnet.** All six browser scripts passed: `test:widths` (172 screens),
`test:play`, `test:prices`, `test:cover`, `test:try` and `test:splits`. `test:play` reloads right after sending an order and finds that
one position again at the chosen leverage: opened
[`90c177d1`](https://stellar.expert/explorer/testnet/tx/90c177d1564bb0d9c2c64237e135a48cd8c1fc346bcd38be574d59f16bf217a4), $9.90 of $10 paid back
[`36276041`](https://stellar.expert/explorer/testnet/tx/362760410c2708072bcd1b028c4fd2108cf10aff299fc9f161151e386a803adc). The whole run took 59 seconds:
opened [`d23184a9`](https://stellar.expert/explorer/testnet/tx/d23184a9a549362f2b82ffd43dcaf8583e5d729acf2e04a82b29cd6837926ad9), paid back
[`045220ee`](https://stellar.expert/explorer/testnet/tx/045220ee031ac1cb88a64fdc711a8171f5a4bd93b35be558ab4e21a032f3d174), the forged price refused
[`79607773`](https://stellar.expert/explorer/testnet/tx/79607773526222a2dc39afce8ba87805cb0c09c2acc1e3c96dc74d8212455536).
`test:prices` blocks the history, interrupts the live stream, and checks that the page recovers.

### Earlier runs

December 30, 2026, 22:05 UTC: all 298 offline tests passed on `d948aa0`: 134 of the SDK, 61 of the keeper, 60 of the reporters
and 43 of the page. The 42 live checks passed too. GitHub Actions ran the contract and offline tests on the same commit, and passed. [Three splits and a crash](docs/SPLITS.md) replay with `pnpm splits`. [2,190 Cover windows](docs/COVER.md) replay with `pnpm cover:year`. Both use saved prices. The hourly helper reproduced all 168 existing one-day liquidation counts.

`pnpm test:splits` shows the pause and the price after a split, `pnpm test:cover` buys and closes a Cover, and `pnpm test:checks` sends the seven calls of /checks on a computer and a phone. All ran on December 30, 2026 against a fresh local build.

The app itself, in Chrome: `pnpm test:wallet`, 54 checks ([below](#a-wallet-that-speaks-freighters-protocol)), and
`pnpm test:widths`, 21 screens at eight widths ([below](#every-screen-at-eight-widths)). `pnpm test:play` walks [/play](https://mochlos-stellar.vercel.app/play) from the first page to
the refused price: 70 seconds on Dec 30 2026, with 10 USDC long SPY at 20x [opened](https://stellar.expert/explorer/testnet/tx/0b5fc9305047589c4543a511aefe8f385d2af8c076fc21f49d6e6076bea1c58a), [closed](https://stellar.expert/explorer/testnet/tx/f38e09b6e3655c632b6250d6941c13c99a0c483b30f70893df887ee579c12337) with 9.78 back, and a
forged price [refused](https://stellar.expert/explorer/testnet/tx/3dc85b51cd44879cd99e22c2ddc40d7a943a6e608a11afd7d8203fa937816155). Then on a phone, stopped halfway and taken up again.
`pnpm test:cover` presses [/cover](https://mochlos-stellar.vercel.app/cover): on Dec 30 2026, $1,000 of SPY covered with $500 at 2x, [opened](https://stellar.expert/explorer/testnet/tx/143a6bf4d2af5b40d058c5b995d5325a13d8e497e0e41cc24c6aae49188ff032) and [closed](https://stellar.expert/explorer/testnet/tx/c8b126a0174f6c3a6425dd4eb7bc840721887a7de1d9f536e6ebaa7804cbb2c7) with $499.00 back.
The table is held against what the contract took, and the note beside the price is read on a weekend, at night and by day.

`pnpm verify` runs the first ten rows, up to 42 [live checks](packages/keeper/src/verify-live.ts) and the comparison below.
A missing Reflector price skips the affected funds’ buy-capacity checks. The contract and offline suites run on every push to `main`.
[CI passed on December 31 at `474e39b`](https://github.com/nickthelegend/mochlos/actions/runs/52892584771).
The [fresh-clone workflow](#a-fresh-clone-on-another-machine) also runs the live checks. The December 23–28 results below are local runs.

## The deployed contracts are this source

The [comparison script](packages/keeper/src/verify-code.ts) checks seven Blend deployments against the hashes in
[SHA256SUMS](contracts/vendor/blend/SHA256SUMS). For Mochlos it builds the current source and uses `91921b2` for the earlier funds,
desk, adapter and notes contract, `50aff1d` for the first Trade, and `9dce7e4` for the one with 40 markets and one pool. All 35 matched on January 1, 2027, at 17:12 UTC.

Use Rust 1.94.0 with `wasm32v1-none` and Stellar CLI 30.1.0 for these builds. A mismatch fails the command.
Missing matching tools can skip all 28 Mochlos comparisons. Missing Git history can skip the earlier builds.
Check for `NOT COMPARED` and read the final count. The fresh-clone workflow installs Rust but does not install Stellar CLI.

## A fresh clone, on another machine

[GitHub Actions](.github/workflows/fresh-clone.yml) does what the README says on a clean Linux machine: it clones `main`, and has
no cache, no pnpm, no Rust and no keys. Dec 22 2026, commit [`5e32743`](https://github.com/nickthelegend/mochlos/commit/5e32743), nothing failed. It passed again
on Dec 29, with the stock funds, at [`86363cb`](https://github.com/nickthelegend/mochlos/commit/86363cb). The times are from Dec 22:

| Step | Time |
|---|---:|
| `git clone`, then `npm install -g pnpm@10` | 2 s |
| `pnpm start`, until the app answers: 530 packages and the build | 26 s |
| The four buttons of /try in Chrome: a wallet, a $25 buy, the slider, a levelling that paid 0.0050 USDC | 26 s |
| Rust, with rustup | 8 s |
| `pnpm verify`, the first time: most of it compiles the contracts and Blend's test host | 117 s |
| `pnpm verify`, the second time | 28 s |
| Instead of pnpm: `docker compose up --build` | 63 s |

An early run showed what was missing: the README didn't say how to get pnpm and Rust, pnpm
asked about build scripts nobody needs, and `pnpm verify` was silent for a minute and a half while it compiled. All three are fixed.

**With Trade on the front page.** On Dec 26 2026, 21:55 to 22:20 UTC, a new clone of [`9555c70`](https://github.com/nickthelegend/mochlos/commit/9555c70) on our Mac, with an empty home
folder and none of our keys. `pnpm start` answered within 70 seconds and seven pages opened with live prices and no error. `pnpm test:wallet`: 54 of 54 checks, 14 transactions.
`pnpm test:widths` marked one of 128 screens in the first run, which we didn't keep, and none in the second.

One thing was broken, and it was the test: `pnpm test:try` still looked for a button of the old front page. Now it does what a visitor does
first, and passes: from the front page to SPY, a test wallet, 10 USDC long at 20 times, closed with $9.75 back
([`5aab6e9c`](https://stellar.expert/explorer/testnet/tx/5aab6e9c9c9646444e1ccea03025f62ee00e19a41430ebac4ae042342c39c2e6)), then the four buttons of /try
([a fund bought](https://stellar.expert/explorer/testnet/tx/5c65ab4a724ad2e69789ccf0e9829356a5d949fca6ae7b48302932137780df31),
[one levelled](https://stellar.expert/explorer/testnet/tx/21c8bfcd72075c236e14e707d1678db5025b12be438968fed3d88bcd5b1b8e28)).

`pnpm verify` went through on the same clone at 22:53 UTC: all 32 deployed contracts are the published files or this source. In quiet mode, `pnpm -s verify`, it used
to stop without a word at step 3. That is fixed, too.

## What the contract tests run against

- **Blend's real pool.** The fund tests deploy Blend's own v2 wasm in the Soroban test host: comet, emitter, pool
  factory, backstop and lending pool, from `contracts/vendor/blend` (hash-checked). They fund the backstop, activate
  the pool, supply lenders and run the fund through the real `flash_loan` and `submit`.
- **Test prices.** `TestFeed` (`contracts/common/src/testfeed.rs`) speaks Reflector's interface
  so a test can move the price and the clock. It is compiled only for tests. The separate liquidation drill uses test signers and made-up prices.

| Area | What is checked |
|---|---|
| Trade | an order never fills at a price signed before its ledger; the median of three, the worse of two, no price from one; two prices past the line for a liquidation; the whole win locked before a position opens, and the pool never pays more; a jump past the line leaves the pool with the rest; deposits and withdrawals settle at the next price; every limit; every fee to the last stroop. Each market's pool is apart from the others. The contract with one pool was also broken on purpose in 60 ways: the tests catch 59, and the last one changes nothing ([the log](deployments/trade-mistakes.log)). [Ten more](deployments/pools-mistakes.log) with the pools apart |
| Funds | first mint at 3x; worth moves 3x the price; pro-rata redeem; full redeem closes the Blend position; a minimum-out guard; shares move and redeem like any token |
| Levelling | refused inside the band; a +5% rally and a −3% drop are corrected; the ten-minute schedule opens only with enough drift; the caller is paid the quoted bounty |
| Ripcord | refused at 3.4x; at 3.63x it pays and returns the fund to 3x |
| Stock funds | 3x and −2x on one share; the reset is due after a day and not before; levelled at once outside the band; a price older than ten minutes stops fund trades and rebalancing; a gap past the line |
| Stock feed | one report makes no price; two that agree do; a third that is off is left out; an old, repeated or wrongly signed report is refused; exact five-minute slots and a rolling history are kept |
| Stale oracle | after 901 s mint, redeem and crank all refuse, and work again when the price is fresh |
| Wind-down | no new mints; redeem still works; `unwind` clears the debt; only the admin can switch it |
| Stress | the replay matches the real fund step by step through a crash and a squeeze; the plain loan dies where Blend would liquidate it |
| Notes | premium against a reference Black-Scholes value; the volatility floor; the whole payout locked at sale; payouts inside the cap, at the cap and at zero; settlement at the recorded price; stale prices and unlisted markets refused; locked USDC cannot be withdrawn |
| Notes, the second contract | a winner who can't receive USDC is owed and holds nothing up; a large deposit around a purchase doesn't bring the premium back; the premium goes back when there is no price for 7 days, not a second sooner, and never while there is one; 24 random runs with four writers against a second bookkeeping; 200 open notes measured on the built wasm. The 39 tests on a clean checkout: [the log](deployments/notes-2-build.log). The contract was also broken on purpose in 12 ways; two got past the tests at first, both tests were sharpened, and each one is caught now |

## The trade page, by hand and by script

The page was built before the contract was online. So it was first tried against a stand-in: a contract that lives in the
browser tab, with the SDK's own arithmetic and Gate's live prices. That shows what a page does when an order fills, a price is
missing or our keeper is silent. It proves nothing about the contract. **164 checks passed there on Dec 24 2026, and the stand-in isn't in
this repository.**

The page was then tried on testnet, in Chrome, with fresh throwaway wallets, the live prices, our keeper on the server and real transactions: **191 checks passed in nine runs** on
Dec 24 2026. Every number the page showed was compared with a second bookkeeping made from the contract's fields and the signed prices alone: opening price,
liquidation price, fees, what comes back now, the result in dollars and percent, and what was paid. None was off by more than its last digit.

| Tried | On testnet |
|---|---|
| A 20x long on SPY, filled at the next price | [`7d1c2d93`](https://stellar.expert/explorer/testnet/tx/7d1c2d935a56cc2d18a8182d03c7b1287516485bc3ee5710fa11643099afd455), [`9b18b415`](https://stellar.expert/explorer/testnet/tx/9b18b4154fed877daf30f0d90d86c9698d03ba956bd664080e1434bdf1e87bb5) |
| Take profit and stop loss, typed, then the line dragged | [`5b353de6`](https://stellar.expert/explorer/testnet/tx/5b353de661743220977abc2f5072903e2a199891cb969205e262e9094ac1848d), [`6bc9bcba`](https://stellar.expert/explorer/testnet/tx/6bc9bcba42f0b1f34070fcbfcaa5f88b97d954526966a8e04c76c205dba76971) |
| A stop loss two cents under TSLA's price, reached a minute later (Dec 27): our keeper closed it, 7 seconds after the price | [`fdb26610`](https://stellar.expert/explorer/testnet/tx/fdb2661016ff1a2dda9e95aca1bbd62b85e33d6c2d8c300365e7c5a2b3daaf91) |
| A quarter closed, then the rest | [`4ffabc7f`](https://stellar.expert/explorer/testnet/tx/4ffabc7f9a44839a60b2304820f6e982c092d8f1ea35f2df144a68b2a80b66ad), [`f05e153d`](https://stellar.expert/explorer/testnet/tx/f05e153d445f5f5e63dd1ba7fe22bdf9d4d20e5e37c1796dc344ac1ab3a02e5b), [`bdf5bfd1`](https://stellar.expert/explorer/testnet/tx/bdf5bfd1603a99c5e99a9105d2d40801afe619392d1b28dced3327d7ac89946a) |
| NVDA short at its most leverage, opened and closed | [`9bf62ada`](https://stellar.expert/explorer/testnet/tx/9bf62ada9e0669f17cf1721c8d2297fd188d520795699b0075595c6a01c9ca45), [`0a8aa2a8`](https://stellar.expert/explorer/testnet/tx/0a8aa2a8d491b49b91195045f13cb63c721f7c0e8f68c5541311fd8e92dcd966) |
| A limit order on GLD, cancelled: all of it back | [`993378b3`](https://stellar.expert/explorer/testnet/tx/993378b335a8ed59495345d61edf9e5d2ea079f869dff9f248e6eb4d7bde9af6), [`17eef7ee`](https://stellar.expert/explorer/testnet/tx/17eef7ee80914f56ff1845f9dc926de9970b0ad35055b69c0feec139a2a85802) |
| A 20x long on QQQ from a phone's window, opened and closed | [`d5645342`](https://stellar.expert/explorer/testnet/tx/d5645342c88400118187460a6c276875f5bc5950500c29f4dd4e33987fe47e89), [`f1092ddc`](https://stellar.expert/explorer/testnet/tx/f1092ddce869127429ca210cbac9cd0ce41b9fc5d18dd0250d244e150e9bd53e) |
| 100 USDC into the pool, and 40 shares out an hour later | [`1ec86fff`](https://stellar.expert/explorer/testnet/tx/1ec86fffa5737a3d347501e656eaaae318e65f9692dd621636c08eacce81c90d), [`b4f4f557`](https://stellar.expert/explorer/testnet/tx/b4f4f557fcb8423d053c7798b5e3b3398f4165f6f9fe4b1ed0402483a2a29c10), [`ed46c459`](https://stellar.expert/explorer/testnet/tx/ed46c45955c0a07eab2e4d418a2967bcdc0c5009bafd2b37f93685b44d255fbe) |
| GLD filled up to its limit by a second account: the page says so and offers the other side | [`d6619d5b`](https://stellar.expert/explorer/testnet/tx/d6619d5b8b611c6d17ff3a7a0e1e123962ce78cb934b9bcf33ce1df19ded3547), [`2c5e6c30`](https://stellar.expert/explorer/testnet/tx/2c5e6c30d6808a79d94b5d5c927c9c2378c49d9504555a7b93f0968a8780e481), [`41898dc2`](https://stellar.expert/explorer/testnet/tx/41898dc21965f66bdaf3e03e8770b04a40b098dd2bb8af03ebbd3df33ecdfe28) |
| 18 orders of others while the wallet's window was open: the first one fails, "Others were quicker", and signing once more opens it | [`34be1ccc`](https://stellar.expert/explorer/testnet/tx/34be1cccf0e8e0b30a7a683bdaf9f1a41990c06c92433941fddb4a4013ede05b), [`f90fdc50`](https://stellar.expert/explorer/testnet/tx/f90fdc50459b88b7ba1193535f3239d0c0ec332ac63e6c4557fdc8fdd0f67e00) |

From pressing the button to the open position it took 13 to 21 seconds in 15 orders, half of them 20 or less.

Not tried on the live contract: a liquidation, a missing price, a silent keeper and an order given back. The page showed them only with the stand-in; the contract's own
tests cover them (any account may fill there, not only our keeper), and the drill copy on testnet was liquidated at made-up prices ([`2be391b8`](https://stellar.expert/explorer/testnet/tx/2be391b8aa5fc3315a736396852fc25cab40485b27bc7400a030f7ea07f36e2b)).

Testnet showed four faults that the stand-in had not, all fixed and tried again: on a phone the open sheet covered the result of a close; with its receipt
beside it that result broke into three lines; a closed position took up to 15 seconds to appear in the history; and the pool's two sums ran over the edge of a
375 px screen once a trade was open.

Every window size is measured, too: the candles are at least 230 px high on a phone of 390x844 while ordering and 150 px at 375x667,
"Close all" is always in sight, and nothing written on the lever touches its parts at 2x, 6x, 10x, 15x and 20x.

## Price comparisons

`pnpm check:prices` verified all three live signatures and read six testnet prices and six Yahoo quotes.
The regular session was closed, so it reported no comparison and exited 2.
[`pnpm check:prices --history`](docs/PRICES.md) matched 1,634 prices across 2,013 rounds.
Nine new reporter tests cover signature changes, missing and stale prices, exchange hours, the alert limit,
exact minute matching, unchanged gold and the cached route.

With `pnpm start` running, `pnpm test:prices` checks both price views, blocked outside quotes, a modified tick
and horizontal overflow at 390 and 1440 px. It passed on [December 31](#december-31-judge-fixes). `/prices` passed `pnpm test:widths` at all eight widths ([below](#every-screen-at-eight-widths)).

## Offline tests of the SDK, the server and the page

The slider in the app runs the contract's math in TypeScript. The unit tests replay recorded answers of the deployed
stress contract and compare every point as integers, so a one-unit difference fails. The server tests check that it
never serves a file outside the built app, and that it starts on the next port, and prints that link, when another app
holds its own on 127.0.0.1, `::1` or all addresses. They also put every line of `.env.example` in a `.env` and check that the
server does what it says, that a real environment variable wins, and that an empty line changes nothing. For the chat online
they hold a connection open for 35 quiet seconds, the way the proxy in front of it does, and ask on it. The page tests check that the
lever shows a fund that is due before one that only drifted further, and says when that one resets. While a market has only two prices the ticket says what that costs,
there and back; the test writes the contract's steps out a second time and compares the sum, long and short.

## Testnet suites

No mocks: they talk to `https://soroban-testnet.stellar.org` and send real transactions.

- **Funds** (13 tests, one per fund): a fresh friendbot account buys USDC on the testnet DEX, buys 20 USDC of the fund,
  checks the leverage and the shares' value, redeems everything, and checks that the round trip cost under 0.3 USDC.
- **Stress** (14 tests): the app's replay equals the contract's for each fund at 1x, 6x and 20x, on that minute's prices, and
  still does when the feed drops its oldest price in between.
- **Keeper** (2 tests): the scan agrees with every fund's own quote; a fresh account cranks an open fund and its USDC
  balance rises by exactly the bounty in the event. This one is skipped when no paid crank is open.
- **Notes** (5 tests): for SPY and XLM the contract's volatility matches the SDK's from the same records; all 27 markets give
  a quote; two buyers who press at the same moment both get their note; 10-minute notes on SPY, NVDA, XLM and the euro lock their payout, settle at the feed's recorded price and release
  the lock.
- **The second notes contract** (2 tests, about 15 minutes, waits for a price; the links are from its full pass on Dec 23 2026, 21:21 UTC): a winner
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
  Bought 186 ledgers into the auction ([`4478a983`](https://stellar.expert/explorer/testnet/tx/4478a983d5d61db4998aed3bfe080472e317a5c91074e6a288aa7bd7915d6765)), it cost the loan $46.9966 of collateral for $46.0971 of debt; the model says the same
  to the fourth decimal. The interest it owed was within 5% of the model.
- **Trade refusals** (7 tests): [seven calls](packages/sdk/test/testnet/cheat.testnet.test.ts) must fail on the ledger for the expected reasons.
- **Agent tools** (16 tests, 3 of them about Trade): each tool the chat can call answers from testnet, and the one that sends is refused by
  default.

### The testnet runs

- **Dec 30 2026, 16:20 UTC**, the new split case in `cheat.testnet.test.ts` passed separately. [Stellar testnet refused the false split](https://stellar.expert/explorer/testnet/tx/935631e13f44ad0d51ea77d5091d7a48ecce612853b6b9621540f8a7a0283876) with `Crypto, InvalidInput`. The position stayed open with the same owner and stake.
- **Dec 30 2026, 07:32 UTC,** only the six new tests of `cheat.testnet.test.ts`: 6 passed, each attempt refused in its ledger for the reason it should be, and
  Horizon names every one of them as failed. The other 59 were not run again that day.
- **Dec 24 2026, 23:26 UTC, to Dec 25, 00:21 UTC,** on `c61e768`: 58 of 59 passed, 1 was skipped, because no note was due at that moment.
- **Dec 24 2026, three runs:** 40 of the SDK's 41 tests passed on a clean checkout. The trustline test of the second notes contract had checked everything and then failed
  while it tidied up, because our own keeper had already settled the last notes. The test now accepts that, and passed when it ran again. The keeper's 15 tests ran
  separately: 14 passed, 1 was skipped, because no note was due at that moment. The three tests of the chat's Trade tools weren't merged yet; they first
  count in the run above.
- **Dec 23 2026:** 54 of 56 passed, four of them on a second try after Friendbot and Horizon hadn't answered; 1 failed for the same reason, 1 was skipped.

`node scripts/tx-table.mjs` checks each distinct hash in `deployments/testnet-txs.jsonl` on Horizon and rewrites [docs/TRANSACTIONS.md](docs/TRANSACTIONS.md).

## A wallet that speaks Freighter's protocol

`apps/web/test/wallet/freighter.mjs` stands where the Freighter extension would. It answers the messages
`@stellar/freighter-api` posts to the page, with the rules read from the extension's source: a site is allowed per account and
network, and a wallet on another network can't sign. The app, Stellar Wallets Kit and the library run unchanged. The keys are
throwaway testnet keys that stay in the test's own process. **The app is
tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension.**

`pnpm start`, then `pnpm test:wallet`. The [December 31 browser jobs](https://github.com/nickthelegend/mochlos/actions/runs/52890747230) passed on `474e39b`. On Dec 30 2026 at 19:45 UTC, on GitHub Actions at `b876e75`: 54 checks passed, with 14 transactions on testnet. The links
below are from the run of Dec 23, which passed the same 54.

| The person | What the app did | On testnet |
|---|---|---|
| says no, or closes the window, when connecting | stays disconnected: "Cancelled in the wallet. Nothing was sent." | |
| connects an account the ledger has never seen | has Friendbot fund it, then swaps XLM for USDC | [`988500d8`](https://stellar.expert/explorer/testnet/tx/988500d8781563baf7a4de9f1968bb83a6e0fb952053771ed19ad11a573e73fc) |
| refuses to sign a buy | says so; the account's sequence number did not move | |
| buys $25 of 3x SPY, then sells it all | both land | [`173d196b`](https://stellar.expert/explorer/testnet/tx/173d196b4e3f20869262000de58224f35a6ce1dbe7667e189d0f938e3d550349), [`219d5138`](https://stellar.expert/explorer/testnet/tx/219d513834ad6327172dd293949e08ae4beffd8e63d2f25b7846428771a6a746) |
| switches to −2x QQQ on the same page, buys $25 and sells it all | both land | [`71abefcc`](https://stellar.expert/explorer/testnet/tx/71abefccd38da5fb39735fa12ef9c760c433c79249b417bd2e4d670108b3f431), [`2d7a7905`](https://stellar.expert/explorer/testnet/tx/2d7a7905f58ece2a6a91d6ab4e9a5ccde5124f085ab9594ec97070c6aff38b06) |
| buys a SPY note of ten minutes and waits on its page | our keeper settled it: "Settled, paid nothing", because SPY ended 0.01% under where it began | [`22a15a0d`](https://stellar.expert/explorer/testnet/tx/22a15a0d721eb0a888326c20c0a7e8045b44c24990dd77484975608a7401dbdd), [`42eab0a0`](https://stellar.expert/explorer/testnet/tx/42eab0a01eabb567b5d815cab1aab7fc831c0340f11a8dbc62889a06648e5c06) |
| puts $25 in the vault | it lands | [`5588108a`](https://stellar.expert/explorer/testnet/tx/5588108a091f39f5ba1df6b74ff09a92dfbd6537883cd94e5de1da334582f971) |
| has money in the first vault | "In the first vault" and a "Withdraw" stand under the new vault's form; it all comes back | [`1b843dda`](https://stellar.expert/explorer/testnet/tx/1b843dda3737518267a704e24f7ac68e2bc2e9b42d0fbfea6317cf1beb48287a) |
| reads the network fee before buying a fund and a note, 20 minutes after storage got cheap | 0.04 and 0.20 XLM on screen; testnet charged 0.035 and 0.174. The guided path says "under 0.01 XLM" | [`e215206c`](https://stellar.expert/explorer/testnet/tx/e215206c41c889b85858a04c4611b2925faf500cd8387d45db168b68472c0f70), [`8695952f`](https://stellar.expert/explorer/testnet/tx/8695952fb026fa85b2f8ef775e4d5b079c71445bedb485fedbda62dbee026c4c) |
| has the wallet on mainnet | the button reads "Switch Varial to Testnet", and works after the switch | [`9d1ebd9c`](https://stellar.expert/explorer/testnet/tx/9d1ebd9ce223cc6ba1180bfb73390d4c1647874911afea92502d390e90d4b1fa) |
| changes network just before signing | the wallet refuses, nothing is sent | |
| changes to another account in the wallet | the wallet signs with the account the app shows | [`3180474d`](https://stellar.expert/explorer/testnet/tx/3180474def7a0c4ae7c82ce7caeb704182a997b56ac1c55a9a6bc83c20385a90) |
| removes the app's account from the wallet | the app sees the wrong signature: "Switch it back to GD52…TCUC. Nothing was sent." | |
| has the wallet locked: when connecting, on reload, when signing | unlocks in the wallet's window; a reload opens no window | [`005009d1`](https://stellar.expert/explorer/testnet/tx/005009d180eb0832a3f85006535379363d3029ad8ceb0848e20127a6a4d833ff) |
| meets a fee above 429 XLM | signs an ordinary transaction; a throwaway account pays in a fee bump | [`aa1a44f4`](https://stellar.expert/explorer/testnet/tx/aa1a44f45be7a63ce1294a206bc36097afc986ff96bd5ddae3cd762447d67c9a) |
| is handed a fee bump by the page | the protocol carries it, signed, and it lands | [`c3e8dac4`](https://stellar.expert/explorer/testnet/tx/c3e8dac436f80b58c1044ba10c023a7d86a956182a7837bc5e6e291da9f2c3dd) |
| asks for more 3x SPY than the desk can fill | "Largest size now: $3,794 Use it", and one tap puts that in the box | |
| comes when the desk is nearly empty, or empty | $25, $100 and $500 are off and it says "Largest size now: $12 Use it"; empty, "The desk is out of SPY." The guided path buys 3x QQQ instead | |

The high fee and the low stock are made in the test browser, by changing what the simulation answers; every transaction is real. Writing and running it
found three faults, now fixed: Stellar Wallets Kit 2.8.0 ships `@stellar/freighter-api` 6.0.0, which never tells the wallet which
account to sign with (pinned to 6.0.2 in `pnpm-workspace.yaml`); the app did not notice a changed account or network; and a
locked wallet would have opened its window on every page load.

Read in the wallets' source, not run: the app only ever asks for a signature on an ordinary transaction, never a fee bump or a
separate authorization, because Rabet can sign neither. Hana's source is not public.

## Every screen at eight widths

`pnpm start`, then `pnpm test:widths`: 21 screens including `/prices` at 375, 390, 768, 1000, 1100, 1180, 1280 and 1440 px on the live contracts. A
screen fails when text is cut, leaves the page or its box, or is printed over other text, when a fee or a reward reads as
nothing, when a choice stands alone on a last line, when the page scrolls sideways or throws an error, or when the first
screen has more than 45 words (35 on the landing page; the docs have no limit). Two sentences aren't counted, because they must stand
on a buy screen: whose price it is, and what you can lose. It leaves a picture of every screen.

The default run now adds home at 1366, 1536, 1728 and 1920 px for 172 cases in all. It checks the full Play link
across six desktop widths and the liquidation text above the lever base on phones.

GitHub Actions previously opened 168 screens. On Dec 30 2026 at 22:05 UTC (`d948aa0`) it found eight, `/cover` at 1000 px and
wider, one to three words too long: the line for extended hours. That line is shorter since, and all eight pass.

Before `/prices` there were 20 screens. All 160 passed on Dec 30 2026, at 09:21 UTC on a build of `98ecefa` and at 19:34 UTC on `b876e75`.

On Dec 25 2026 at 00:02 UTC, on a clean checkout of `c61e768`, all 128 screens passed. A few hours earlier, on `351a74f`, it was 124:
`/keeper` at 1000, 1100, 1180 and 1280 px had 48 words on the first screen while five funds were due, because every due fund brings its
own button and fee. Nothing on them was cut or in the wrong place.

## When testnet storage is dear

It was, on Dec 22 2026: 1 KB for 30 days cost 131 XLM at 15:53 UTC and about 190 at its peak. At 18:40 UTC (ledger 6388230) testnet
raised its storage target from 7 to 9 GB, and the price fell to 0.20. It rises again if testnet grows past 9 GB, so the fee bump
and the top-up stay.

Network fees in XLM for a new visitor's walk, by the price of 1 KB for 30 days. The
fees are one real walk's, scaled with the price; `packages/sdk/test/unit/prices.test.ts` checks every row. *Quiet days* is
how long nobody had used the app: the first caller pays the shared storage's overdue rent, and each step here pays its own.
The team extended shared storage in December ([docs/RUN.md](docs/RUN.md#testnet-storage)).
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

Ordinary fund balances use a 31-day storage target. [Unclaimed note payouts](SECURITY.md#writer-vault-solvency) have a separate 120-day target.

## Done by hand in a real browser

With `pnpm start` and headless Chrome, using the app's own testnet wallet: the whole `/try` path (wallet, buy, stress,
two paid cranks) in under a minute, a redeem, two notes, a vault deposit, and a chat question with its tool calls. Every
route was checked at 375, 390, 768, 1000, 1180, 1280 and 1440 px, with and without a wallet, for overflow, text size, contrast, tap targets and
console errors.

## Not covered

- **The real wallet extensions.** Freighter (now Varial), xBull, Rabet, Hana and Albedo are wired through Stellar Wallets Kit,
  but nobody has signed with one of them yet. Only Freighter's protocol was tested, with a test wallet.
- **Real shares.** The tokens are ours, and the reporters of their prices too. Pyth Pro and RedStone need a paid key.
- **Another kind of machine.** We compared the deployed bytes on macOS (arm64) only; another one may build other bytes.
- **One test failed once, and we don't know why.** `packages/sdk/test/unit/top-up.test.ts` ("refuses on any network but testnet, before
  it asks for anything") failed in one run on Dec 23 2026 at 19:44 UTC. It has passed in every run since. We didn't find the cause; the
  Mac was heavily loaded.
