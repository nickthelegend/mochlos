// node example.mjs           what 100 USDC on SPY at 20x looks like now
// node example.mjs trade     open it for real on testnet and close it, with a new test wallet (about a minute)
import { Keypair } from "@stellar/stellar-sdk";
import { buyUsdc, friendbot, keypairSigner, priceIn, quoteTrade, TESTNET, Ticks, Trade, TradeState } from "mochlos-sdk";

const U = 10_000_000n, usd = (x) => (Number(x) / 1e7).toFixed(2), price = (x) => (Number(x) / 1e14).toFixed(2);
const reader = await Trade.connect(TESTNET); // no key needed to read
const { market } = (await reader.markets()).find((m) => m.market.ticker === "SPY");
const tick = await new Ticks(TESTNET.d.ticks).latest(), now = tick && priceIn(tick, "SPY", market.tolerance_bps);
if (!now) throw new Error("SPY has no price that two of the three sources agree on right now.");
const quote = quoteTrade({ stake: 100n * U, leverage: 2_000, long: true, price: now.toOpen(true), spreadBps: market.spread_bps });
console.log(`SPY ${price(now.price)}. 100 USDC long at 20x: size ${usd(quote.size)}, opens at ${price(quote.entry)}, liquidation from ${price(quote.line)}`);

if (process.argv[2] === "trade") {
  const me = Keypair.random(), signer = keypairSigner(me, TESTNET.passphrase);
  await friendbot(TESTNET, me.publicKey()); // free test XLM
  await buyUsdc(TESTNET, signer, "50"); // some of it becomes test USDC
  const trade = await Trade.connect(TESTNET, signer);
  const until = async (id, state) => {
    for (const end = Date.now() + 90_000; Date.now() < end; await new Promise((r) => setTimeout(r, 1500))) {
      const p = await trade.position(id);
      if (p.state === state) return p;
    }
    throw new Error(`position ${id} did not get there in 90 seconds`);
  };
  const opened = await trade.open(me.publicKey(), { ticker: "SPY", long: true, stake: 10n * U, leverage: 2_000 });
  const p = await until(opened.result, TradeState.Open); // at the first signed price after your transaction
  console.log(`position ${opened.result} open at ${price(p.entry)}: https://stellar.expert/explorer/testnet/tx/${opened.txHash}`);
  const closing = await trade.close(opened.result);
  const q = await until(opened.result, TradeState.Closed);
  console.log(`closed at ${price(q.exit)}, ${usd(q.paid)} of 10.00 USDC back: https://stellar.expert/explorer/testnet/tx/${closing.txHash}`);
}
