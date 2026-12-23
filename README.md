# Mochlos

**3x on Stellar in one token. When it drifts, anyone can put it back at 3x and gets paid for it, long before the line
where a loan is liquidated.**

**Open it: [mochlos-stellar.vercel.app](https://mochlos-stellar.vercel.app)**, no wallet needed. Testnet, test money.

*Mochlos* (μοχλός) is Greek for "lever". It runs on Stellar testnet with real Reflector prices and Blend's own
lending code.

![Mochlos: the 3x XLM fund on its lever, read live from testnet](docs/media/landing.jpg)

## Try it in 60 seconds

Online: [mochlos-stellar.vercel.app/try](https://mochlos-stellar.vercel.app/try). To run it yourself, you need Node 22 or newer and pnpm. No keys, no wallet extension.

```bash
npm install -g pnpm@10     # if you don't have pnpm
git clone https://github.com/nickthelegend/mochlos && cd mochlos
pnpm start
```

`pnpm start` installs, builds and prints a link, usually in under a minute the first time: http://localhost:5260, or the next port
if another app has that one. Open **/try** and press the buttons in order:

1. **Make a wallet.** A testnet key made in your browser, funded with test XLM and test USDC.
2. **Buy 3x XLM with 25 USDC.** One transaction. The fund borrows on Blend, swaps and posts the collateral.
3. **Make the day worse.** Drag the slider. A real day is replayed with bigger moves, for the fund and for an ordinary 3x
   loan: the day XLM fell 18%, a day it spiked and turned back, or today. A steady fall breaks the loan first. A spike that
   turns back can break the fund first. The page says which one ended higher.
4. **Level a fund and get paid.** Any fund that drifted pays the first person who puts it back. Your browser does it.

Ctrl-C stops everything. With Docker instead: `docker compose up --build`.

## What it does

A normal 3x position is a loan. When the price drops, someone sells your collateral. We replayed the last year: $1,000 in our fund
and $1,000 in such a loan, held for 30 days from every midnight.

| | Loan liquidated | Fund liquidated | Loan ended higher | Months that don't overlap: loan liquidated |
|---|---:|---:|---:|---:|
| 3x XLM | 133 of 336 | 0 | 208 of 336 | 6 of 12 |
| 3x BTC | 102 of 336 | 0 | 206 of 336 | 4 of 12 |
| 3x ETH | 117 of 336 | 0 | 194 of 336 | 4 of 12 |
| −2x XLM | 99 of 336 | 0 | 229 of 336 | 3 of 12 |
| −2x BTC | 27 of 336 | 0 | 261 of 336 | 0 of 12 |

The fund was never liquidated, and that has a price: a loan that lasted usually ended higher. In the median, a 3x XLM loan that lasted
had $1,103 at the end and the fund $864. One that was liquidated had $256 and the fund $391.

This is a test on past prices, not a record and not a promise. The holds overlap, so the last column has the months that don't. All
three coins fell by about half that year. Interest is left out. And somebody levels the fund at every 15-minute price, which nobody
has to do. `pnpm year` prints it; more in [docs/YEAR.md](docs/YEAR.md).

Mochlos gives you two ways to hold leverage:

- **Leverage funds.** Hold one token. The contract holds a Blend loan for everyone in the fund and trades a little
  whenever it drifts from its target. Six funds: 3x XLM, 3x BTC, 3x ETH, −2x XLM, −2x BTC and 2x gold.
- **Capped notes.** Pay a small premium for "BTC up to +10% by tomorrow, at 3x". The premium is the most you can lose,
  and the full payout is locked before you sign. 21 markets: every crypto, currency and metal price that Reflector's
  testnet feeds really serve.

Keeping a fund at its target is a public call that pays the caller, so anyone with a browser tab can be the keeper. One
keeper is ours. It settles due notes every minute, and levels a fund only when it has left its band or when nobody has
levelled it for an hour.

## Proof

Each claim, its transaction or contract on testnet, and the code.

| Claim | On testnet | Code |
|---|---|---|
| Buying a fund is one transaction: flash loan, swap at Reflector's price, collateral posted | [`7b1f2b15`](https://stellar.expert/explorer/testnet/tx/7b1f2b1519ed7686d26d8ea9e1d4fa3100dc9af3530635bcd79459853d6bfaec), bought from `/try` with a fresh browser wallet | [contracts/fund/src/lib.rs:270](contracts/fund/src/lib.rs#L270) |
| Anyone can level a fund and is paid for it | [`5df4645f`](https://stellar.expert/explorer/testnet/tx/5df4645f0862124d99baafaa0f121e55a3042e56878cc829d910cbf49f38d8b8) took 3x XLM from 3.02x to 3.00x and paid 0.0093 USDC; [`9517e48f`](https://stellar.expert/explorer/testnet/tx/9517e48fc564a2145b03ac24966926a1d3ed08c220c8e323bb1332d356b89893) did −2x XLM | [contracts/fund/src/lib.rs:343](contracts/fund/src/lib.rs#L343) |
| A fresh account earns exactly the bounty the fund reports | [`edcea91e`](https://stellar.expert/explorer/testnet/tx/edcea91e9972fe4900b9a897861b1f55b3582fa3ba9bab0b0e29666c08f887fc) | [packages/sdk/test/testnet/keeper.testnet.test.ts:21](packages/sdk/test/testnet/keeper.testnet.test.ts#L21) |
| The stress slider uses the contract's own rebalance math | [`CBNG…V5AJ`](https://stellar.expert/explorer/testnet/contract/CBNGWVM7UA4VS7LYVHGMIWHCVX7A4IRL6YZ7JMYTWVYDW2ZBJ5O3V5AJ) | [contracts/stress/src/lib.rs:115](contracts/stress/src/lib.rs#L115), [packages/sdk/src/stress.ts:57](packages/sdk/src/stress.ts#L57) |
| 21 note markets, each on a live Reflector feed | [`CDDH…NUH2`](https://stellar.expert/explorer/testnet/contract/CDDHGG3Y6GSBN2HSKAAZGB4XZ2VNVR7BPRVYANTVRWC2BG2QVXPSNUH2), for example BTC [`12132a87`](https://stellar.expert/explorer/testnet/tx/12132a87e0797f950a2047123a89d35e83e03e1762050a1e0549f08d091c4877) and the euro [`bdb76189`](https://stellar.expert/explorer/testnet/tx/bdb761899f35e0aab5955066b0b7f577eb38d4dab6af721685d67a8ea1bcffbe) | [scripts/list-markets.sh:1](scripts/list-markets.sh#L1) |
| A note locks its whole payout before it is sold | [`01fb7574`](https://stellar.expert/explorer/testnet/tx/01fb75744684c71688e353cb3e373fa238d0be205e3f2da9c477995c4018ca79) locked 30 USDC for a 0.23 USDC premium | [contracts/notes/src/lib.rs:275](contracts/notes/src/lib.rs#L275) |
| Notes settle at Reflector's recorded price, by anyone | BTC note [`49dfeba1`](https://stellar.expert/explorer/testnet/tx/49dfeba13fcbfc608c6692392f2d32bb7db58830d5b81e29ad1f3a5788fb3897) paid its holder 0.0088 USDC; the browser keeper settled [`7a110192`](https://stellar.expert/explorer/testnet/tx/7a110192828d6f0def1376d29f39d94d0e4589abfab06f18c5aee418e6d0c64d), which paid nothing | [contracts/notes/src/lib.rs:339](contracts/notes/src/lib.rs#L339) |
| Every price is Reflector's; the adapter has no admin | [`CCWZ…V6EX`](https://stellar.expert/explorer/testnet/contract/CCWZ2K7464P3VNEKECIZE2WV7XSVODNKMBAAC3MWQC3AYA2QVNHHV6EX) | [contracts/oracle-adapter/src/lib.rs:95](contracts/oracle-adapter/src/lib.rs#L95) |
| The lending is Blend's unmodified v2 code | [`CD3K…ULAC`](https://stellar.expert/explorer/testnet/contract/CD3KWATO7UUIJYEJNZGDUKJLORHIAASRUNTHGHSD2LW7XHPH4QDZULAC) | [contracts/vendor/blend/SHA256SUMS](contracts/vendor/blend/SHA256SUMS) |

Every transaction we sent, re-checked on Horizon: [docs/TRANSACTIONS.md](docs/TRANSACTIONS.md).

**Check it yourself:** `pnpm verify` runs the contract tests, the unit tests and 25 checks of the live contracts. It needs
[Rust](https://rustup.rs), no keys, and about two minutes the first time, most of it compiling.

GitHub Actions does all of this on a clean machine too: clone, start, the four buttons and verify
([fresh-clone.yml](.github/workflows/fresh-clone.yml)).

| 3x XLM fund | BTC note | Keeper |
|---|---|---|
| ![3x XLM fund page](docs/media/fund.jpg) | ![BTC note page](docs/media/note.jpg) | ![Keeper page](docs/media/keeper.jpg) |

## What is real and what is not

| Part | State |
|---|---|
| Funds, notes, keeper bounties, stress contract | Real contracts on testnet, real Reflector prices |
| Other people's money | None yet. The lenders, the swap desk's stock and the first 3,000 USDC in the writer vault are ours, plus anyone who joins |
| Swap desk | Finite: a 3x XLM buy takes three times its money in XLM out of it. The app reads the desk's stock and what Blend can lend, offers no size above that, and says "Sold out for now" when nothing is left. On Dec 22 2026 our own test buys had emptied it and a $25 buy failed; it was refilled from throwaway accounts ([`3d95e0f6`](https://stellar.expert/explorer/testnet/tx/3d95e0f62430253b9212f6690bf2c0a0b945a202847c8ba28e1fdf2ebf49edf6)). [How to restock](#restock-the-swap-desk) |
| BTC, ETH and gold inside the funds | Test tokens we issue, because testnet has no such tokens. Their prices are Reflector's. XLM and USDC are the real testnet assets |
| Blend | Blend's own v2 wasm, but our own pool. Its backstop holds our tokens and insures nothing ([why](docs/feasibility.md)) |
| Stress slider | Two old days with Coinbase's prices, picked by a rule and stored in [past-days.ts](packages/sdk/src/past-days.ts), and the last 22 hours of Reflector. It shows each with and without costs. With: today's Blend interest, and Blend's own auction when the loan breaks. Checked on a real loan we let Blend liquidate: the model said the auction would take $0.8995 and it took $0.8995 ([`4478a983`](https://stellar.expert/explorer/testnet/tx/4478a983d5d61db4998aed3bfe080472e317a5c91074e6a288aa7bd7915d6765)). Without: for today, exactly what the stress contract answers. Both assume someone levels the fund at every 15-minute price. It does not promise profit: in a violent day a fund can end with less than the loan had left |
| Keeper pay | Thin, and it grows with the fund while the fee does not. On Dec 22 2026 a turn cost 0.035 to 0.07 XLM ($0.004 to $0.007) and paid $0.005 to $0.010 on funds holding about $200, so three of the four funds that had drifted paid for themselves. A 3x fund breaks even at about $130 and a 2x one at $190 when it drifts by half a percent. While testnet's storage was dear, the first caller after a quiet day also paid the shared storage's overdue rent, about 10 XLM ($1.13); that storage is now paid ahead ([below](#testnet-storage)). A keeper in the browser or the terminal skips a turn that would lose money, unless the fund has left its band |
| Our own keeper | On Dec 23 2026 nobody came for 12 hours, and three notes stayed unpaid that long. Since that evening one runs on our server, from an ordinary testnet account without any rights: [`GBMR…TDKS`](https://stellar.expert/explorer/testnet/account/GBMRKDQ3Q2PGYJWZCSF7CY2YDQVX2IJNZPJETSIECVQXWCGYFBNYTDKS). [Its health](https://mochlos-api.201-18-198-162.sslip.io/api/keeper/health) says how much XLM it has left. It pays a fee that is higher than its reward, up to 1 XLM. If it stops, the funds and notes wait for somebody else |
| Gold's price | Reflector's testnet gold feed often repeats one price for hours, so gold funds and notes barely move there |
| Stocks and the Nasdaq-100 | **BLOCKED: setup required, Pyth Pro key.** Nothing is quoted or sold |
| Agent chat | Online it is limited: 10 questions an hour for one visitor, $1 a day for all. On your own computer it needs `ANTHROPIC_API_KEY`. Without it the chat says "Setup required"; everything else works |
| Wallets | **Tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension.** With that wallet the app bought ([`d4187946`](https://stellar.expert/explorer/testnet/tx/d41879464a74261303e4a5badc451d93e5ab8c187fed1397e4ddd341cd3dcf26)), sold ([`b674de1e`](https://stellar.expert/explorer/testnet/tx/b674de1e2dfb3aa042ede3c0588b25001173c230c2f6babeb556a10d00b0060e)), wrote a note ([`5e10d32e`](https://stellar.expert/explorer/testnet/tx/5e10d32e87b46e5ddadfee96e41dff6ba68296948546dfad166b36aebb0ed0ed)) and filled the vault ([`6764a3e5`](https://stellar.expert/explorer/testnet/tx/6764a3e54c423239ed44311c1586832e14f6eabea4161f59f9ef070cc8daa15d)), and handled a refusal, a locked wallet, a wrong network and a changed account ([TESTING.md](TESTING.md#a-wallet-that-speaks-freighters-protocol)). The Freighter extension (now called Varial), xBull, Rabet, Hana and Albedo are wired through Stellar Wallets Kit and **not tested** |
| Audit, mainnet | Neither |

## Built during the hackathon

Nothing of Mochlos existed before the hackathon opened on Dec 14 2026: no code, no contract, no design, no art. The first
commit is [`4236a6f`](https://github.com/nickthelegend/mochlos/commit/4236a6f) of Dec 17, and so is the first transaction on testnet. The whole
history is here:

| When | Commits | What was built |
|---|---|---|
| Before Dec 14 | none | Nothing |
| Dec 17 | [`4236a6f`](https://github.com/nickthelegend/mochlos/commit/4236a6f) to [`005f80f`](https://github.com/nickthelegend/mochlos/commit/005f80f), 26 commits | The first contracts (fund, notes, swap desk, Reflector adapter) on our own Blend pool, the SDK, the keeper, the chat and the first web app |
| Dec 18 and 19 | [`42baedc`](https://github.com/nickthelegend/mochlos/commit/42baedc) to [`eaf1e70`](https://github.com/nickthelegend/mochlos/commit/eaf1e70), 8 commits | Motion, more art, phone fixes, a first run from a fresh clone |
| Dec 22 on | [`33a1426`](https://github.com/nickthelegend/mochlos/commit/33a1426) to the latest | The second contracts (paid levelling, the stress replay, batched reads, 21 markets), the guided path, one start command, every screen redrawn, fees at any storage price, tests with a wallet, CI |

**Shared with our other Stellar projects of the same days.** The chat's loop (`packages/keeper/src/agent.ts`) and the motion
helpers (`apps/web/src/motion/kit.tsx`) started in Daka on Dec 17 and 18. The fee bump and the top-up
(`packages/sdk/src/fee-bump.ts`, `top-up.ts`) started in Orak on Dec 22.

**Not ours.** Blend's contracts (their wasm, unchanged, in `contracts/vendor/blend`), Reflector's prices, the packages in
`package.json` and `Cargo.toml`, and the fonts, coin icons and flags named [below](#prior-art-and-credit).

## How it works

```
        USDC in                                     Reflector (crypto, currencies, gold)
           │                                                     │
   ┌───────▼────────┐    flash loan     ┌───────────────┐        │ prices, through an
   │ Fund (a token) ├──────────────────▶│ Blend v2 pool │◀───────┤ adapter with no admin
   │ worth = held   │◀── collateral ────│               │        │
   │        − owed  │                   └───────┬───────┘        │
   └───────▲────────┘                           │                │
           │ level it, get paid                 ▼                │
      any keeper                           swap desk ◀───────────┘
```

- **Buy and redeem** happen at what the fund is worth. Each buyer pays their own swap fee (0.1%).
- **Levelling.** Anyone may call it when a 3x fund leaves 2.85x to 3.15x, or when ten minutes have passed and it has
  drifted by half a percent. The caller gets 0.2% of what the fund trades. A 2x fund uses 1.9x to 2.1x.
- **Ripcord.** At 3.6x (2.4x for the others) anyone may pull it. The fund returns to target at once and pays 0.1% of
  its value. Blend would only liquidate a 3x fund at 5x.
- **Notes.** The contract prices each note itself, from how much Reflector's last 20 prices moved, with a floor per
  market and a 10% margin for the writers. It pays from the writer vault, which can never owe more than it holds.
- **Agent.** A Claude Haiku chat on the Keeper page answers with tool calls you can open. It cannot send transactions
  unless you start it with `MOCHLOS_AGENT_KEEPER=1`.

## Why Stellar

Blend's pools and Reflector's feeds already live here, and a buy that borrows, swaps and posts collateral fits in one
Soroban transaction. Leverage tokens exist on other chains. On Stellar, Turbolong loops Blend positions on mainnet and
has an auto-rebalancing vault on testnet.

## Contracts

| | Address |
|---|---|
| 3x XLM · 3x BTC · 3x ETH | [`CAOP…S6QI`](https://stellar.expert/explorer/testnet/contract/CAOPCRZZNHQP5UKMR3GVWDD5F4YCQ767JW72IZPCJNHLAUHA5Q2CS6QI) · [`CAL4…WHDZ`](https://stellar.expert/explorer/testnet/contract/CAL4KZ25BBTPJ374MRMQULSGARZGHPYGPLHAERVN3IOPERXQ2XV5WHDZ) · [`CALP…DAXS`](https://stellar.expert/explorer/testnet/contract/CALP6RKQI4ZV27LYA4N5AO4YI3WWYZ7G7DGYAUD2PSWQZEJBFLLRDAXS) |
| −2x XLM · −2x BTC · 2x gold | [`CAPM…4RN3`](https://stellar.expert/explorer/testnet/contract/CAPMZBDTNFXDIM4YHE5JEF2AB32T3YVUDITC26XYTV67HJ67F4JH4RN3) · [`CDYZ…CRSJ`](https://stellar.expert/explorer/testnet/contract/CDYZWR7JIGQDRDZ3M6I6AHTV3QCOM4MCDLAQCNRIKMF5IEHCXZACCRSJ) · [`CBYC…6QVS`](https://stellar.expert/explorer/testnet/contract/CBYCR4PXLIEBNET3UQCPJGPORWXKOIHFKB2PR7O5TOFY7Y3ISC236QVS) |
| Notes and writer vault | [`CDDH…NUH2`](https://stellar.expert/explorer/testnet/contract/CDDHGG3Y6GSBN2HSKAAZGB4XZ2VNVR7BPRVYANTVRWC2BG2QVXPSNUH2) |
| Stress replay · batch reader | [`CBNG…V5AJ`](https://stellar.expert/explorer/testnet/contract/CBNGWVM7UA4VS7LYVHGMIWHCVX7A4IRL6YZ7JMYTWVYDW2ZBJ5O3V5AJ) · [`CD5Y…LWVS`](https://stellar.expert/explorer/testnet/contract/CD5YZUDL5445ISV46ASKCTZD66ESZPTJZYIY47LUIJNGYQ66Z2E5LWVS) |
| Blend pool · swap desk · Reflector adapter | [`CD3K…ULAC`](https://stellar.expert/explorer/testnet/contract/CD3KWATO7UUIJYEJNZGDUKJLORHIAASRUNTHGHSD2LW7XHPH4QDZULAC) · [`CBTR…72WY`](https://stellar.expert/explorer/testnet/contract/CBTR3GUPACGC5KJ5PDFCROYXLJUGGOIXE2OFOIFJEWWDGAXZF6WT72WY) · [`CCWZ…V6EX`](https://stellar.expert/explorer/testnet/contract/CCWZ2K7464P3VNEKECIZE2WV7XSVODNKMBAAC3MWQC3AYA2QVNHHV6EX) |
| First version, still live (3x XLM, −2x XLM, 2x gold; no crank bounty) | [`CC3R…QZYK`](https://stellar.expert/explorer/testnet/contract/CC3RJXXXZ73Q3ZY3H6I7JR3LEXSUGFLTIRSDLZO7JHKPL2OLFD7YQZYK) · [`CAXT…KANX`](https://stellar.expert/explorer/testnet/contract/CAXTVVM566NLTL5XAOHWHLXMCODHS6V6H24GT3I5ZY76LGHCVHJDKANX) · [`CCY3…ZYCG`](https://stellar.expert/explorer/testnet/contract/CCY37D7GHGN7PXLCBMWYCT26UTSW6QTVH2MNC2YWROOOQH357DJ2ZYCG) |
| Reflector feeds (not ours) | [crypto](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) · [currencies and gold](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |

The full list is in [deployments/testnet.json](deployments/testnet.json) and on the app's Docs page.

## Commands

```bash
pnpm start             # the whole app on one port (add --fresh to rebuild)
pnpm verify            # Blend hashes, contract tests, unit tests, live testnet reads. Needs Rust; no keys
pnpm test              # SDK and keeper unit tests
pnpm year              # the table above: a year of Coinbase's prices, a fund against a loan
pnpm test:testnet      # real testnet transactions from fresh accounts, about 40 minutes
pnpm test:widths       # every screen at eight widths in Chrome: nothing cut, nothing outside its box
pnpm test:try          # presses the four buttons of /try in a fresh Chrome, with real testnet transactions
pnpm test:wallet       # drives the running app in Chrome with a test wallet that speaks Freighter's protocol
pnpm check:feeds       # asks Reflector for every listed market
pnpm keeper --dry-run  # the command-line keeper; without the flag it sends. Ours: --loop 60 --leave 60 --health 5261
pnpm restock:desk      # the largest 3x XLM buy the swap desk can fill, and how to refill it
pnpm extend:storage    # when each contract's storage runs out on testnet, and what 180 days cost; --send pays it, --max-price N stops above N
pnpm agent "..."       # the chat in a terminal; needs ANTHROPIC_API_KEY in .env
pnpm dev               # the web app with hot reload
```

### Testnet storage

**Paid ahead to June 20 2027**, the longest testnet allows (180 days), on Dec 22 2026 with `pnpm extend:storage`: both versions'
funds, desks and oracle adapters, the notes and their vault, the stress replay, the batch reader, our test tokens, and
Blend's pools and backstop. That is 168 entries: 35 transactions and 1,059 XLM from friendbot accounts, listed in
[deployments/extend-storage.jsonl](deployments/extend-storage.jsonl). Our contracts renew their own storage from May 20. Blend renews
sooner: its loan records from March 12, its reserves from May 6. The keeper is an ordinary account and stores nothing that runs out.

**The high price is history, and it can come back.** On Dec 22 2026 testnet held more than its 7 GB target, and 1 KB for 30 days
rose to about 190 XLM. At 18:40 UTC (ledger 6388230) the target became 9 GB and the price fell to 0.20 XLM. It rises
again if testnet grows past 9 GB. The app is ready for that: we scaled that day's real fees to 4,000 XLM per KB, about 20 times the peak,
and every step can still be paid. High fees go out in a fee bump, and the app gets more test XLM by itself (tried live:
[`e6c24c08`](https://stellar.expert/explorer/testnet/tx/e6c24c083e80a62f3fb573ebfdda606f977ed128bdfdb9187504ccf69e9dee73), then [`796c3540`](https://stellar.expert/explorer/testnet/tx/796c35402e40a0331c44daa05dcd31b7b688b4b4a5a4cece35183743b63906f4)). The table is in
[TESTING.md](TESTING.md#when-testnet-storage-is-dear).

### Deploying

`docker compose up -d --build` runs everything on one port on any server. `vercel.json` builds the web
app alone as a static site; the chat then says it is off. The page online is made that way:
`scripts/deploy-web.sh <vercel project>` builds a committed checkout and uploads only the result, and
[/commit.txt](https://mochlos-stellar.vercel.app/commit.txt) says which commit it is. Settings are in [.env.example](.env.example):
copy it to `.env`, and `pnpm start` reads it. A real environment variable wins.

A chat for strangers is `deploy/chat`: 10 questions an hour and 30 a day for one visitor, 200 a day for all, and
$1 a day, which stands in [online.ts](packages/keeper/src/online.ts) and in no setting. The page reaches it through Vercel
(`scripts/deploy-web.sh <vercel project> --chat <server>`). Our keeper is `deploy/keeper`: it makes its own key at the first
start and keeps it on that server. `deploy/up.sh` puts either one up, and `deploy/check.sh` tests both.

| Path | What |
|---|---|
| `contracts/fund`, `contracts/common` | the leverage fund and its rebalance rules |
| `contracts/notes` | notes, writer vault and the pricing math |
| `contracts/stress`, `contracts/lens` | read-only: the stress replay and batched reads |
| `contracts/desk`, `contracts/oracle-adapter` | swaps at Reflector's price; Reflector for Blend |
| `packages/sdk` | typed clients, the replay in TypeScript, the keeper's job list |
| `packages/keeper` | command-line keeper, agent, and the one server behind `pnpm start` |
| `apps/web` | the app |

### Restock the swap desk

```sh
pnpm restock:desk             # what the desk holds and the largest 3x XLM buy it can fill; sends nothing
pnpm restock:desk --send 2    # swaps in 9,900 test XLM from each of 2 new accounts
```

Anyone can run it. The desk swaps at Reflector's price for whoever sends it tokens, so no owner key is needed. Each new account adds about
$350 to the largest 3x XLM buy and takes about 1,100 USDC, which redeems and -2x buys need, so send no more than `pnpm verify`
asks for. It prints the largest buy of each fund, warns under $1,000 and fails under $100.

## Prior art and credit

[moor.fund](https://moor.fund) (leverage tokens on Solana devnet) is where the fund model comes from.
[Roster Finance](https://roster.finance) (capped leverage on stocks) inspired the notes. On Stellar, Turbolong
([its Community Fund page](https://communityfund.stellar.org/submissions/rec3XPXsjkWBdR107)) loops Blend positions, and
OrbitSpread sells collateralised option spreads.
[Blend](https://blend.capital) does all the lending and [Reflector](https://reflector.network) gives every price.
Coin icons: [cryptocurrency-icons](https://github.com/spothq/cryptocurrency-icons) (CC0). Flags:
[circle-flags](https://github.com/HatScripts/circle-flags) (MIT). The 3D art was generated with ChatGPT
([docs/ART.md](docs/ART.md)).

More: [TESTING.md](TESTING.md) · [SECURITY.md](SECURITY.md) · [JUDGES.md](JUDGES.md)

MIT © 2026 Nivesh Gajengi. Testnet software, not investment advice.
