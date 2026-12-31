# mochlos-sdk

Trade ETFs and stocks with leverage on Stellar testnet, through [Mochlos](https://mochlos-stellar.vercel.app)' contract: SPY, QQQ and GLD up to 20x, NVDA, AAPL and TSLA up to 10x.

```bash
npm install mochlos-sdk @stellar/stellar-sdk
```

## A quote, without a wallet

```js
import { priceIn, quoteTrade, TESTNET, Ticks, Trade } from "mochlos-sdk";

const trade = await Trade.connect(TESTNET);
const { market } = (await trade.markets()).find((m) => m.market.ticker === "SPY");
const tick = await new Ticks(TESTNET.d.ticks).latest();          // signed prices, a new one every ten seconds
const now = tick && priceIn(tick, "SPY", market.tolerance_bps);  // undefined: no two of the three sources agree

if (now) {
  const quote = quoteTrade({ stake: 100_0000000n, leverage: 2_000, long: true, price: now.toOpen(true), spreadBps: market.spread_bps });
  console.log(quote.entry, quote.line);                          // opening price and liquidation line, 14 decimals
}
```

## A real trade on testnet

[example.mjs](https://github.com/nickthelegend/mochlos/blob/main/packages/sdk/npm/example.mjs) makes a new test wallet, opens 10 test USDC long on SPY at 20x and closes it again. It takes about a minute:

```bash
node node_modules/mochlos-sdk/example.mjs trade
```

## What is not real yet

Testnet only, no audit, test money. A position gives you no share and no rights, only the price. We run the three price reporters and most of the pool. With 20x, a move of about 4.4% against you starts a liquidation.

[Source, tests and proofs](https://github.com/nickthelegend/mochlos). MIT.
