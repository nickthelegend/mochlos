# Fresh-clone judge round (Dec 19 2026)

A judge's run of Mochlos from a clean `git clone` into a scratch folder, following the README and JUDGES.md, with no
`.env` copied and `HOME` pointed at an empty folder (no Anthropic key). macOS arm64, Node 26.5, pnpm 10.29, Rust stable.

## README steps

| Step | First run (README as it was) | After fixes (final clean clone at d27c6f9) |
|---|---|---|
| How to run | only one line, buried under "Repo", with no port | a How to run section: install, build, test, verify, web on :5190, keeper, testnet suite, wallet, agent |
| `pnpm install` | pass | pass |
| `pnpm build` | pass | pass |
| `pnpm test` | pass, 7/7 | pass, 7/7 |
| `pnpm typecheck` | pass | pass |
| `pnpm verify` | **failed with no message**: verify.sh piped `cargo test` through `grep "^test result"`, so the error was hidden (the cause was rustc being SIGTERMed mid-compile on this shared, low-RAM Mac; a rerun passed) | prints cargo's output on failure; the same SIGTERM showed up once more, then passed with `CARGO_BUILD_JOBS=1`: Blend wasm hashes OK, contract tests 3 + 6 + 15 + 16 = 40, SDK 7, live reads 8 ok |
| `pnpm --filter @mochlos/web dev` | pass, http://localhost:5190 | pass |
| `pnpm keeper --dry-run` | pass | pass |
| `pnpm keeper` | settled expired note #3 on testnet from Reflector's recorded price: [`2d4a279b…`](https://stellar.expert/explorer/testnet/tx/2d4a279be5f4b98a90cc952053394e5ec1a04cda6cf925a5e2d6bb98a8539cbb) (it was sitting "expired · settle open" on the Keeper page) | |
| `pnpm agent "…"` without a key | `Setup required: ANTHROPIC_API_KEY …`, exit 2 | same |
| `pnpm test:testnet` | not re-run (about 25 minutes) | |

## Every route at 1440 and 390 px

`/`, `/funds`, `/funds/XLM3L|XLM2S|GOLD2L`, `/notes`, `/notes/XLM|GOLD|NDX|AAPL`, `/vault`, `/keeper`, `/docs`, bad fund and
market ids and an unknown path; without a wallet and with a testnet burner connected (also 375 px for the top bar).

| Finding | Result |
|---|---|
| `/keeper` at 390 px | **was blank**: a Framer Motion pulse on the agent's status dot (not rendered at phone width) threw `commitStyles: Target element is not rendered` inside an effect, and React unmounted the whole app. Fixed |
| Phone top bar | **was broken**: the brand shrank under its wordmark so "MOCHLOS" ran under the Testnet chip, and with a wallet connected the page was 406 px wide at 375/390. Fixed (no font, colour or nav change; under 390 px the chip shows only its dot) |
| Overflow on every other route, both widths, both wallet states | none |
| No wallet | "Connect" opens a sheet with Freighter and Testnet burner; choosing Freighter without the extension says "Freighter is not installed", and nothing breaks |
| Testnet burner | works from the UI: friendbot, 300 XLM swapped to USDC on the testnet DEX, then a 5 USDC and a 2 USDC mint of the 3x fund at 390 px ([`ece65517…`](https://stellar.expert/explorer/testnet/tx/ece6551775185ec3742d4884a6d1988c2d4c936691df868de0a5c5f4034c52b5), [`d44fb0d5…`](https://stellar.expert/explorer/testnet/tx/d44fb0d594593a50807435edae95ff9273c199c87deb2d94759c1cbacdd41880)) |
| Stocks (`/notes/NDX`, `/notes/AAPL`) | "Setup required: Pyth Pro key"; no price is shown or invented |
| Keeper agent without the agent server | "SETUP REQUIRED: The agent server isn't running…" with the command to start it; the failed fetch to :8787 shows in the console only |
| Bad ids / unknown path | "No such fund", "No such market", "Page not found" |

## On-chain references

- All 56 distinct transaction hashes in the README and `docs/TRANSACTIONS.md` return `successful: true` on Horizon testnet.
- All 14 contract IDs linked in the README have live instances on Soroban RPC.
- `pnpm verify`'s live reads: pool active with the Reflector adapter as oracle, adapter prices equal Reflector's,
  all three funds fresh and in band, writer vault solvent.

## Fixes (commits in this repo)

| Commit | Fix |
|---|---|
| 809cd08 | verify.sh: print cargo's output when the contract tests fail |
| ae537f2 | Web: stop the Keeper page going blank at phone width |
| 9b6af8c | Web: fit the phone top bar at 375 and 390 px |
| 95153e2 | README: How to run section and a What's real vs BLOCKED table |
| d27c6f9 | TESTING: record this run |

## Still BLOCKED / not done

- **Stocks and the Nasdaq-100: BLOCKED on a Pyth Pro API key** (`PYTH_PRO_API_KEY`, for Pyth Lazer). The state is clean:
  not listed on chain, "Setup required: Pyth Pro key" in the app and the agent.
- **Freighter signing: untested.** No extension in headless Chrome; the no-wallet path and the "not installed" path are
  clean, and the burner covers the signing flow.
- **Haiku agent:** needs `ANTHROPIC_API_KEY`; "Setup required" without it (checked in the CLI and the Keeper page).
- The Blend pool, desk inventory and writer-vault LPs are the team's own testnet tokens (said in the README).

## Score (honest, Full Orbit rubric)

| Line | Score | Why |
|---|---|---|
| Working product (30) | 7 / 10 | Clean clone builds, tests, verifies live state and trades from the UI on testnet; two phone-width bugs (one blank page) were real until today; stocks blocked; Freighter unexercised |
| Innovation (25) | 7 / 10 | NAV-priced leverage tokens on a real Blend v2 pool via flash loans, and capped notes priced on chain from Reflector's own history; both follow known products (moor.fund, Roster) |
| Market (25) | 6 / 10 | Leverage without liquidation is a clear retail want, but the liquidity is the team's own testnet tokens |
| Code (20) | 7.5 / 10 | 40 contract tests against Blend's real wasm, typed SDK, keyless live verification, every claim linked to a tx |

Weighted: about **6.8 / 10**.
