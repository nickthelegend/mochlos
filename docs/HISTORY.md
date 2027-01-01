# Built during the hackathon

Nothing of Mochlos existed before the hackathon opened on Dec 14 2026: no code, no contract, no design, no art. The earliest
commit is [`4236a6f`](https://github.com/nickthelegend/mochlos/commit/4236a6f) of Dec 17, and so is the first transaction on testnet. Days are
UTC; `git log` shows the author's own time, 4 hours ahead until Dec 19 and 5.5 after that.

| When | Commits | What was built |
|---|---|---|
| Before Dec 14 | none | Nothing |
| Dec 17 | [`4236a6f`](https://github.com/nickthelegend/mochlos/commit/4236a6f) to [`005f80f`](https://github.com/nickthelegend/mochlos/commit/005f80f), 26 commits | The first contracts (fund, notes, swap desk, Reflector adapter) on our own Blend pool, the SDK, the keeper, the chat and the first web app |
| Dec 18 and 19 | [`42baedc`](https://github.com/nickthelegend/mochlos/commit/42baedc) to [`eaf1e70`](https://github.com/nickthelegend/mochlos/commit/eaf1e70), 8 commits | Motion, more art, phone fixes, a first run from a fresh clone |
| Dec 21, 23:31, to Dec 22 | [`33a1426`](https://github.com/nickthelegend/mochlos/commit/33a1426) to [`7dc5e74`](https://github.com/nickthelegend/mochlos/commit/7dc5e74) | The second contracts (paid levelling, the stress replay, batched reads, 21 markets), the guided path, one start command, every screen redrawn, fees at any storage price, tests with a wallet, CI |
| Dec 22, 23:21, to Dec 23 | [`c4a9f16`](https://github.com/nickthelegend/mochlos/commit/c4a9f16) to [`dc793d3`](https://github.com/nickthelegend/mochlos/commit/dc793d3) | The page and the chat online, a keeper of our own, the one-year test, the deployed contracts compared with the source |
| Dec 23, evening | [`2e4f201`](https://github.com/nickthelegend/mochlos/commit/2e4f201) to [`b07fcd8`](https://github.com/nickthelegend/mochlos/commit/b07fcd8) | Stocks and ETFs: our price feed with three reporters, a Blend pool of its own, 3x SPY, 3x QQQ, 3x NVDA and −2x QQQ, and a second notes contract with six stock markets |
| Dec 24 | [`50aff1d`](https://github.com/nickthelegend/mochlos/commit/50aff1d) to [`c61e768`](https://github.com/nickthelegend/mochlos/commit/c61e768) | Trade: the contract with up to 20x and its pool, prices signed every ten seconds, the keeper that fills orders, and the trade page |
| Dec 25 to 29 | [`8580704`](https://github.com/nickthelegend/mochlos/commit/8580704) to [`8d13058`](https://github.com/nickthelegend/mochlos/commit/8d13058) | Test runs, storage paid ahead, the trade chart, and funds that show no price when their feed has none |
| Dec 30 | [`1b0e444`](https://github.com/nickthelegend/mochlos/commit/1b0e444) to [`bcae8df`](https://github.com/nickthelegend/mochlos/commit/bcae8df) | The page that shows how trades are checked, /play, Cover and its replay of past windows, the guard against share splits, and the public price check, followed by Play recovery and short charts |
| Dec 31 | [`37b4861`](https://github.com/nickthelegend/mochlos/commit/37b4861) to [`474e39b`](https://github.com/nickthelegend/mochlos/commit/474e39b) | Browser results, Play button and trade chart fixes |
| Jan 1 | [`b837a8a`](https://github.com/nickthelegend/mochlos/commit/b837a8a) and after | Trade's second version: 40 markets, up to 50x, prices from five exchanges, its own pool and keeper. The app rebuilt as a trading terminal |
| Jan 2, after the event's deadline | [`41be744`](https://github.com/nickthelegend/mochlos/commit/41be744) and after | A pool for each of the 40 markets, and the Hedge button. Written and put on testnet in the evening of January 1, on the page since January 2 |

**Shared with our other Stellar projects of the same days.** The chat's loop (`packages/keeper/src/agent.ts`) and the motion
helpers (`apps/web/src/motion/kit.tsx`) started in Daka on Dec 17 and 18. The fee bump and the top-up
(`packages/sdk/src/fee-bump.ts`, `top-up.ts`) started in Orak on Dec 22.

**Not ours.** Blend's contracts (their wasm, unchanged, in `contracts/vendor/blend`), Reflector's prices, the prices that Kraken, Gate,
Hyperliquid, Aster, Raydium and Coinbase publish, the packages in
`package.json` and `Cargo.toml`, and the fonts, coin icons and flags named in [ART.md](ART.md).
