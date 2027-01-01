# Running it

```bash
pnpm start             # the whole app on one port (add --fresh to rebuild)
pnpm verify            # contract and unit tests, live reads, and conditional hash comparisons. Needs Rust; no keys
pnpm test              # unit tests of the SDK, the keeper, the reporters and the page
pnpm splits            # three splits and a crash, offline (SPLITS.md)
pnpm cover:year        # 365 completed holds per market, offline (COVER.md)
pnpm test:splits       # check the pause time and share quote in Chrome
pnpm year              # a year of real prices, a fund against a loan (YEAR.md)
pnpm test:testnet      # real testnet transactions from fresh accounts, about 40 minutes
pnpm test:widths       # every screen at eight widths in Chrome: nothing cut, nothing outside its box
pnpm test:try          # a trade from the front page, then the four buttons of /try, in a fresh Chrome, with real testnet transactions
pnpm check:trades      # seven calls the live Trade contract has to refuse, each a real transaction; no keys
pnpm test:checks       # the same seven pressed on /checks in a fresh Chrome, and what the page says without prices
pnpm test:play         # /play from the first page to the refused price, then on a phone, stopped halfway and taken up again
pnpm test:cover        # /cover: $1,000 of SPY covered with a real short and closed again, and the note when the exchange is closed
pnpm test:pools        # on a page with a pool for each market: a deposit, somebody else's trade, the hedge, both closed
pnpm test:wallet       # drives the running app in Chrome with a test wallet that speaks Freighter's protocol
pnpm check:prices      # our six prices against Yahoo Finance (PRICES.md); exits with 2 while the exchange is closed
pnpm test:prices       # /prices in Chrome, with the app running
pnpm year:trade        # on how many of 365 past days a trade would have been liquidated, at every leverage
pnpm check:feeds       # asks the feeds for every listed market
pnpm keeper --dry-run  # the command-line keeper; without the flag it sends. Ours: --loop 60 --leave 60 --health 5261
pnpm restock:desk      # the largest buy and redeem of every fund, and how to refill the desk for coins
pnpm restock:pool      # what Blend can still lend to the funds; --send supplies the test USDC that is missing
pnpm extend:storage    # when each contract's storage runs out on testnet, and what 180 days cost; --send pays it, --max-price N stops above N
pnpm agent "..."       # the chat in a terminal; needs ANTHROPIC_API_KEY in .env
pnpm dev               # the web app with hot reload
```

For all hash comparisons see [the tool versions and Git history required](../TESTING.md#the-deployed-contracts-are-this-source).

## Testnet storage

[The storage log](../deployments/extend-storage.jsonl) records extensions on Dec 22, 23 and 25, 2026.
The December 25 batches include Trade, the pools and contract code, with estimated expiry on June 23, 2027.
Batches can extend the same entries again. Use `pnpm extend:storage` to read remaining lifetimes.
Contracts can renew entries before they expire. The keeper is an ordinary account.

**The high price is history, and it can come back.** On Dec 22 2026 testnet held more than its 7 GB target, and 1 KB for 30 days
rose to about 190 XLM. At 18:40 UTC (ledger 6388230) the target became 9 GB and the price fell to 0.20 XLM. It rises
again if testnet grows past 9 GB. The app is ready for that: we scaled that day's real fees to 4,000 XLM per KB, about 20 times the peak,
and every step can still be paid. High fees go out in a fee bump, and the app gets more test XLM by itself (tried live:
[`e6c24c08`](https://stellar.expert/explorer/testnet/tx/e6c24c083e80a62f3fb573ebfdda606f977ed128bdfdb9187504ccf69e9dee73), then [`796c3540`](https://stellar.expert/explorer/testnet/tx/796c35402e40a0331c44daa05dcd31b7b688b4b4a5a4cece35183743b63906f4)). The table is in
[TESTING.md](../TESTING.md#when-testnet-storage-is-dear).

## Deploying

`docker compose up -d --build` runs everything on one port on any server. `vercel.json` builds the web
app alone as a static site; the chat then says it is off. The page online is made that way:
`scripts/deploy-web.sh <vercel project>` builds a committed checkout and uploads only the result, and
[/commit.txt](https://mochlos-stellar.vercel.app/commit.txt) says which commit it is. Settings are in [.env.example](../.env.example):
copy it to `.env`, and `pnpm start` reads it. A real environment variable wins.

A chat for strangers is `deploy/chat`: 10 questions an hour and 30 a day for one visitor, 200 a day for all, and
$1 a day, which stands in [online.ts](../packages/keeper/src/online.ts) and in no setting. The page reaches it through Vercel
(`scripts/deploy-web.sh <vercel project> --chat <server>`). Our keeper is `deploy/keeper`: it makes its own key at the first
start and keeps it on that server. `deploy/up.sh` puts either one up, and `deploy/check.sh` tests both.

Trade's second version has a price server and a keeper of its own, `deploy/up.sh perps-ticks` and `deploy/up.sh perps-keeper`, next to the first version's `ticks` and `trade-keeper`.
The contract itself: `scripts/deploy-perps.sh`, its 40 markets: `scripts/perps-markets.sh`.

## A pool for each market

The page online trades in [the contract with 40 pools](HOW.md#pools). `VITE_TRADE` chooses it when the page is built:

```bash
VITE_TRADE=pools pnpm start --fresh                       # on your own computer, the page as it is online
deploy/up.sh perps-ticks ssh root@server                  # the reporters sign each price for both contracts
deploy/up.sh pools-keeper ssh root@server                 # the keeper of the 40 pools, with its own eight accounts
VITE_TRADE=pools scripts/deploy-web.sh <vercel project>   # the page online
```

Without `VITE_TRADE` the page trades in the contract with one pool, as it did until January 2, 2027. That is also the way back, and the way to a trade that is still open there: **the page with the pools doesn't show it.**
Shares in the one pool are on both, here under Earn as "First pool". The chat's trading tools follow with `MOCHLOS_TRADE=trade_pools` on its server.

`scripts/deploy-pools.sh` deployed the contract, listed its markets and made the first deposits; run again, it only does what is missing. `scripts/deploy-pools.sh proof` makes a second copy with
reporters' keys of its own. `packages/keeper/drill/pools.ts` is a run through two pools, a trade and its hedge at real prices.

## What is where

| Path | What |
|---|---|
| `contracts/trade` | orders, positions, signed ticks and the trading pool |
| `contracts/fund`, `contracts/common` | the leverage fund and its rebalance rules |
| `contracts/notes` | notes, writer vault and the pricing math |
| `contracts/stress`, `contracts/lens` | read-only: the stress replay and batched reads |
| `contracts/desk`, `contracts/oracle-adapter` | swaps at the feed's price; prices for Blend |
| `contracts/stock-feed`, `packages/reporter` | the stock feed, and the reporter that signs one exchange's price |
| `packages/sdk` | typed clients, the replay in TypeScript, the keeper's job list |
| `packages/keeper` | command-line keeper, agent, and the one server behind `pnpm start` |
| `apps/web` | the app |

## Restock the swap desk

```sh
pnpm restock:desk             # the largest buy and redeem of every fund; sends nothing
pnpm restock:desk --send 2    # swaps in 9,900 test XLM from each of 2 new accounts
```

Anyone can run it. The desk for coins swaps at Reflector's price for whoever sends it tokens, so no owner key is needed. Each new account
adds about $350 to the largest 3x XLM buy and takes about 1,100 USDC, which redeems and -2x buys need, so send no more than `pnpm verify`
asks for. It warns under $1,000 and fails under $100. The other funds can also stop at what Blend has left to lend; more XLM doesn't help
then, but `pnpm restock:pool --send` does: a new account buys test USDC with its XLM and supplies it to Blend. The desk for stocks holds
SPY, QQQ and NVDA test tokens that only we can issue, so only we can refill it.
