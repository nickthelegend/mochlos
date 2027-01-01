# mochlos-sdk

Trade ETFs and stocks with leverage on Stellar testnet, through [Mochlos](https://mochlos-stellar.vercel.app)' contract: 40 markets, from SPY, QQQ and gold up to 50x to single stocks and country ETFs up to 5x, 10x or 25x.

```bash
npm install mochlos-sdk @stellar/stellar-sdk
```

## A quote, without a wallet

```js
import { priceIn, quoteTrade, TESTNET, Ticks, Trade } from "mochlos-sdk";

const trade = await Trade.connect(TESTNET);
const { market } = (await trade.markets()).find((m) => m.market.ticker === "SPY");
const tick = await new Ticks(TESTNET.d.ticks).latest();          // signed prices, a new one every ten seconds
const now = tick && priceIn(tick, "SPY", market.tolerance_bps);  // undefined: no two of its exchanges agree

if (now) {
  const quote = quoteTrade({ stake: 100_0000000n, leverage: 5_000, long: true, price: now.toOpen(true), spreadBps: market.spread_bps });
  console.log(quote.entry, quote.line);                          // opening price and liquidation line, 14 decimals
}
```

`PERP_MARKETS` lists all 40 with their exchanges and their maximum leverage. What counts is what the contract says: `trade.markets()`.

## A real trade on testnet

[example.mjs](https://github.com/nickthelegend/mochlos/blob/main/packages/sdk/npm/example.mjs) makes a new test wallet, opens 10 test USDC long on SPY at 50x and closes it again. It takes about a minute:

```bash
node node_modules/mochlos-sdk/example.mjs trade
```

## What is not real yet

Testnet only, no audit, test money. A position gives you no share and no rights, only the price. We run the five price reporters and most of the pool. With 50x, a move of about 1.4% against you starts a liquidation.

## From 0.1 to 0.2

`TESTNET.d.trade` is a new contract. The one 0.1.0 used still runs, as `TESTNET.d.trade_v1`: `Trade.connect(TESTNET, signer, TESTNET.d.trade_v1)`. Its ticks come from `ticksOf(TESTNET, TESTNET.d.trade_v1)`.

[Source, tests and proofs](https://github.com/nickthelegend/mochlos). MIT.
