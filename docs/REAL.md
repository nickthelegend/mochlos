# What is real and what is not

The short list is in the [README](../README.md#what-is-not-real-yet).

## Contracts and prices

Every contract is on Stellar testnet, and nothing is quoted from a made-up price. `pnpm verify` compares each contract with this source. [It says so](../TESTING.md#the-deployed-contracts-are-this-source) when a tool or the history for it is missing.
Trade uses signed ticks. Fund trades and new note sales require fresh feed prices. [Settlement has separate rules](../SECURITY.md#oracle-staleness).

## Trade

- **A trade follows a price.** No share is bought or sold, by you or by us. The other side is the market's pool.
- **The pools' money is ours**, 215,000 test USDC in 40 pools, plus anyone's who joins. The contract with one pool holds another 300,000, the first version 200,000. The first trades are our own tests.
- **The prices are signed by us.** Five reporters, one per exchange, on one server of ours. With two of their keys somebody could open,
  close and liquidate at any price ([SECURITY.md](../SECURITY.md#trade-up-to-20x)).
- **A pool for each market is new.** The page has traded there since January 2, 2027. On the page online we have tried [a deposit, a trade against it and the hedge](../TESTING.md#pools). Closing a hedge and withdrawing we have tried only on a copy of the contract,
  with real exchange prices signed by keys we made for that on our Mac. All sides of both were us: who put money in, who traded, and the keeper.
- **Trades still open in the contract with one pool** aren't shown on the page any more. Our keeper still closes them at their take profit, stop loss or liquidation. To close one by hand, call the contract, or build the page without `VITE_TRADE` ([RUN.md](RUN.md#a-pool-for-each-market)).
- **A hedge covers what is open when you press it.** It doesn't follow by itself, it has fees, and it can be liquidated. [What it doesn't cover](HOW.md#the-hedge)
- **50x is short.** On 42 of the 365 days to Dec 24 2026 a 50x long on SPY opened at midnight UTC would have been liquidated before
  the next midnight, on QQQ 77. At 20x it was 1 and 4. By Gate's hourly highs and lows: `pnpm year:trade`.
- **A gap can take the whole stake.** Liquidation returns what remains after fees. A large jump can leave nothing.
- **The liquidation we show ran on made-up prices.** A second copy of the contract with test signers went through it on testnet, because
  the real price did not move 1.4% while we watched. That copy is not used by the app.
- **Our keeper fills the orders.** Others can fill orders for a reward. We have no evidence of independent keepers.

## Stocks and ETFs

- **The price.** Trade reads [two or three exchanges per market](MARKETS.md) and takes the median of three that agree, or the worse of two. They show tokens of a share or perpetual futures on it, which trade around the clock, so the price
  can differ from the stock's.
- **The feed of the funds and notes is ours too.** Three reporters sign what Kraken, Gate and Raydium show, and a price needs two reports within 1%
  of each other. A jump over 15% needs all three. All three run on one server of ours, so for these prices you trust us. The feed began on Dec 23 2026 at 18:45 UTC.
  [How it works](STOCK-PRICES.md).
- **The tokens inside the funds are ours.** SPY, QQQ and NVDA are test tokens with no claim on a real share: no dividends, no votes,
  nothing to redeem.
- **No key, no Pyth.** Pyth Pro and RedStone sell stock prices for contracts and need a paid key. We have none, and we don't work
  around it. A pool on mainnet would use one of them.
- **Mochlos holds no real tokenized shares.** DTC-tokenized assets "are expected to become available on the Stellar network in the
  first half of 2027" ([stellar.org](https://stellar.org/case-studies/dtcc)); which ones is not announced.

## Other people's money

We have no evidence of outside deposits. The trading pools, the lenders, the swap desks' stock and the first 3,000 USDC in the writer vault are ours, plus anyone who joins.

The first notes contract sells nothing in the app any more. All its notes are settled, and whoever has
money in its vault finds a "Withdraw" for it on the Vault page.

## Swap desks

Finite. A 3x buy takes three times its money in shares or coins out of a desk. The app reads the desk's stock and what Blend can lend,
offers no size above that, and says "Sold out for now" when nothing is left. On Dec 22 2026 our own test buys had emptied the crypto
desk and a $25 buy failed; it was refilled from throwaway accounts
([`3d95e0f6`](https://stellar.expert/explorer/testnet/tx/3d95e0f62430253b9212f6690bf2c0a0b945a202847c8ba28e1fdf2ebf49edf6)).
[How to restock](RUN.md#restock-the-swap-desk).

## BTC, ETH and gold inside the funds

Test tokens we issue. Their prices are Reflector's. XLM and USDC are the real testnet assets.
Reflector's testnet gold feed often repeats one price for hours, so gold funds and notes barely move there. At times it has none, as on Dec 28 2026 from about midnight UTC. Gold fund trades and new gold note sales then stop. `pnpm verify` checks that the funds refuse a mint.

## Blend

Blend's own v2 wasm, but our own pools. Their backstop holds our tokens and insures nothing ([why](feasibility.md)).
We supply the test USDC that the funds borrow ourselves (`pnpm restock:pool`). The interest they pay
says nothing about mainnet.

## Stress slider

- Old days, picked by a rule and stored in [past-days.ts](../packages/sdk/src/past-days.ts): Gate's 15-minute closes for the tokenized
  shares, Coinbase's 15-minute prices for the coins. And today, from the feed the fund itself uses.
- Each is shown with and without costs. With: today's Blend interest, and Blend's own auction when the loan breaks. Checked on a real
  loan we let Blend liquidate: the model said the auction would take $0.8995 and it took $0.8995
  ([`4478a983`](https://stellar.expert/explorer/testnet/tx/4478a983d5d61db4998aed3bfe080472e317a5c91074e6a288aa7bd7915d6765)).
  Without, for today: exactly what the stress contract answers.
- It assumes that somebody levels the fund at every price. It does not promise profit: in a violent day a fund can end with less than
  the loan had left.

## Keeper pay

Thin, and it grows with the fund while the fee does not. On Dec 22 2026 a turn cost 0.035 to 0.07 XLM ($0.004 to $0.007) and paid
$0.005 to $0.010 on funds holding about $200, so three of the four funds that had drifted paid for themselves. A 3x fund breaks even at
about $130 and a 2x one at $190 when it drifts by half a percent. A keeper in the browser or the terminal skips a turn that would lose
money, unless the fund has left its band.

## Our own keeper

On Dec 23 2026 nobody came for 12 hours, and three notes stayed unpaid that long. Since that evening one runs on our server, from an
ordinary testnet account without any rights:
[`GBMR…TDKS`](https://stellar.expert/explorer/testnet/account/GBMRKDQ3Q2PGYJWZCSF7CY2YDQVX2IJNZPJETSIECVQXWCGYFBNYTDKS). It checks for due
notes every minute. It levels a fund that has left its band at once, and any other fund only when nobody has done it within an hour
after it was due. It can pay a fee above its reward, up to 1 XLM. If it stops, the funds and notes wait for somebody else.
[Its health](https://mochlos-api.201-18-198-162.sslip.io/api/keeper/health) says how much XLM it has left.

## Agent chat

Online it is limited: 10 questions an hour for one visitor, $1 a day for all. On your own computer it needs `ANTHROPIC_API_KEY`.
Without it the chat says "Setup required"; everything else works.

## Wallets

**Tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension.** With that wallet the app bought
([`d4187946`](https://stellar.expert/explorer/testnet/tx/d41879464a74261303e4a5badc451d93e5ab8c187fed1397e4ddd341cd3dcf26)), sold
([`b674de1e`](https://stellar.expert/explorer/testnet/tx/b674de1e2dfb3aa042ede3c0588b25001173c230c2f6babeb556a10d00b0060e)), wrote a note
([`5e10d32e`](https://stellar.expert/explorer/testnet/tx/5e10d32e87b46e5ddadfee96e41dff6ba68296948546dfad166b36aebb0ed0ed)) and filled the
vault ([`6764a3e5`](https://stellar.expert/explorer/testnet/tx/6764a3e54c423239ed44311c1586832e14f6eabea4161f59f9ef070cc8daa15d)), and
handled a refusal, a locked wallet, a wrong network and a changed account
([TESTING.md](../TESTING.md#a-wallet-that-speaks-freighters-protocol)). The Freighter extension (now called Varial), xBull, Rabet, Hana
and Albedo are wired through Stellar Wallets Kit and **not tested**.

## Audit, mainnet

Neither.
