# Mochlos

**3x on Stellar in one token. When it drifts, anyone can put it back at 3x and gets paid for it, so a bad day cannot
liquidate you the way a loan does.**

*Mochlos* (μοχλός) is Greek for "lever". It runs on Stellar testnet with real Reflector prices and Blend's own
lending code.

![Mochlos: the 3x XLM fund on its lever, read live from testnet](docs/media/landing.jpg)

## Try it in 60 seconds

```bash
git clone https://github.com/nickthelegend/mochlos && cd mochlos
pnpm start          # Node 22+ and pnpm 10. No keys, no wallet extension.
```

`pnpm start` installs, builds and prints a link (http://localhost:5190). Open **/try** and press the buttons in order:

1. **Make a wallet.** A testnet key made in your browser, funded with test XLM and test USDC.
2. **Buy 3x XLM with 25 USDC.** One transaction. The fund borrows on Blend, swaps and posts the collateral.
3. **Make the day worse.** Drag the slider. The last 21 hours of real Reflector prices are replayed with bigger moves,
   and you see the hour an ordinary 3x loan is liquidated while the fund is still open.
4. **Level a fund and get paid.** Any fund that drifted pays the first person who puts it back. Your browser does it.

Ctrl-C stops everything. With Docker instead: `docker compose up --build`.

## What it does

A normal 3x position is a loan. When the price drops, someone sells your collateral. Mochlos gives you two other ways:

- **Leverage funds.** Hold one token. The contract holds a Blend loan for everyone in the fund and trades a little
  whenever it drifts from its target. Six funds: 3x XLM, 3x BTC, 3x ETH, −2x XLM, −2x BTC and 2x gold.
- **Capped notes.** Pay a small premium for "BTC up to +10% by tomorrow, at 3x". The premium is the most you can lose,
  and the full payout is locked before you sign. 21 markets: every crypto, currency and metal price that Reflector's
  testnet feeds really serve.

Nobody runs the funds. Keeping one at its target is a public call that pays the caller, so anyone with a browser tab
can be the keeper.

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
Check the live contracts yourself, without keys: `pnpm verify`.

| 3x XLM fund | BTC note | Keeper |
|---|---|---|
| ![3x XLM fund page](docs/media/fund.jpg) | ![BTC note page](docs/media/note.jpg) | ![Keeper page](docs/media/keeper.jpg) |

## What is real and what is not

| Part | State |
|---|---|
| Funds, notes, keeper bounties, stress contract | Real contracts on testnet, real Reflector prices |
| Other people's money | None yet. The lenders, the swap desk's stock and the first 3,000 USDC in the writer vault are ours, plus anyone who joins |
| BTC, ETH and gold inside the funds | Test tokens we issue, because testnet has no such tokens. Their prices are Reflector's. XLM and USDC are the real testnet assets |
| Blend | Blend's own v2 wasm, but our own pool. Its backstop holds our tokens and insures nothing ([why](docs/feasibility.md)) |
| Stress slider | Assumes someone levels the fund at every 15-minute price, and leaves out interest and Blend's auction penalty. It does not promise profit: in a violent day a fund can end with less than the loan had left |
| Keeper pay | Less than it costs today. With about 200 USDC in a fund a crank pays 0.004 to 0.05 USDC. Its network fee was 0.005 to 0.1 test XLM until Dec 22 2026, when testnet's storage passed its 7 GB target and rent jumped. A first buy then cost 15.47 XLM, because the first caller after a quiet spell paid the overdue rent. With that rent paid ahead (see Testnet storage) it was 5.17. The app shows the fee before you sign, and a keeper that cannot pay it stops. The pay grows with the fund; the fee does not |
| Gold's price | Reflector's testnet gold feed often repeats one price for hours, so gold funds and notes barely move there |
| Stocks and the Nasdaq-100 | **BLOCKED: setup required, Pyth Pro key.** Nothing is quoted or sold |
| Agent chat | Needs `ANTHROPIC_API_KEY`. Without it the chat says "Setup required"; everything else works |
| Varial (the new Freighter), xBull, Rabet, Hana and Albedo | Wired through Stellar Wallets Kit, the same path the burner uses. We signed with the burner only; the extensions are **not tested** |
| Audit, mainnet | Neither |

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
Soroban transaction. Leverage tokens exist on other chains; on Stellar we found only borrow-and-loop screens, where
each user still watches their own health factor.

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
pnpm test:testnet      # real testnet transactions from fresh accounts, about 20 minutes
pnpm check:feeds       # asks Reflector for every listed market
pnpm keeper --dry-run  # the command-line keeper; without the flag it sends
pnpm extend:storage    # when each contract's storage runs out on testnet, and what more costs; --send pays it
pnpm agent "..."       # the chat in a terminal; needs ANTHROPIC_API_KEY in .env
pnpm dev               # the web app with hot reload
```

**Testnet storage, Dec 22 2026.** Paid from outside with `pnpm extend:storage`: the stress replay, the batch reader and our
three test tokens run to Jan 31 2027; the funds, desk, notes and adapter to Feb 24. Every payment is in
[deployments/extend-storage.jsonl](deployments/extend-storage.jsonl). The first version's funds were left to run out.

**Deploying.** `docker compose up -d --build` runs everything on one port on any server. `vercel.json` builds the web
app alone as a static site; the chat then says it needs the server. Settings are in [.env.example](.env.example).

| Path | What |
|---|---|
| `contracts/fund`, `contracts/common` | the leverage fund and its rebalance rules |
| `contracts/notes` | notes, writer vault and the pricing math |
| `contracts/stress`, `contracts/lens` | read-only: the stress replay and batched reads |
| `contracts/desk`, `contracts/oracle-adapter` | swaps at Reflector's price; Reflector for Blend |
| `packages/sdk` | typed clients, the replay in TypeScript, the keeper's job list |
| `packages/keeper` | command-line keeper, agent, and the one server behind `pnpm start` |
| `apps/web` | the app |

## Prior art and credit

[moor.fund](https://moor.fund) (leverage tokens on Solana devnet) is where the fund model comes from.
[Roster Finance](https://roster.finance) (capped leverage on stocks) inspired the notes. On Stellar, Turbolong loops
Blend positions from a screen and OrbitSpread sells collateralised option spreads.
[Blend](https://blend.capital) does all the lending and [Reflector](https://reflector.network) gives every price.
Coin icons: [cryptocurrency-icons](https://github.com/spothq/cryptocurrency-icons) (CC0). Flags:
[circle-flags](https://github.com/HatScripts/circle-flags) (MIT). The 3D art was generated with ChatGPT
([docs/ART.md](docs/ART.md)).

More: [TESTING.md](TESTING.md) · [SECURITY.md](SECURITY.md) · [JUDGES.md](JUDGES.md)

MIT © 2026 Nivesh Gajengi. Testnet software, not investment advice.
