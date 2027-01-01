import { setTimeout as sleep } from "node:timers/promises";
import {
  comparePrices, exchangeHours, exchangeOf, exceedsLimit, FEED_AGE, feedSample, PRICE_LIMIT, price,
  PriceFeed, TESTNET, Ticks, TRADE, tickSample, tradeSettings, verifiedTick, type PriceSample,
} from "@mochlos/sdk";
import { goldEstimate, quote } from "./outside.js";
import { history } from "./price-history.js";
import { TICKERS, type Ticker } from "./sources.js";

async function read<T>(name: string, request: Promise<T>) {
  try {
    return await request;
  } catch (err) {
    console.error(`Could not read ${name}. ${(err as Error).message}`);
  }
}

async function check() {
  console.log("The ticks: five reporters read Kraken, Gate, Hyperliquid, Aster and Raydium, two or three for each market. The five-minute feed: Kraken, Gate and Raydium. Coinbase or Kraken supplies dollar conversion.");
  console.log(`Outside prices come directly from Yahoo Finance. Alert above ±${PRICE_LIMIT}% during regular trading.`);
  const quotes: Partial<Record<Ticker, PriceSample>> = {};
  for (const t of TICKERS) {
    quotes[t] = await read(`Yahoo Finance for ${t}`, quote(t));
    await sleep(500);
  }
  const [settings, tick, chain, gold] = await Promise.all([
    read("Trade settings", tradeSettings()),
    read("the latest tick", new Ticks(TESTNET.d.ticks).latest()),
    Promise.all(TICKERS.map(t => read(`the ${t} feed`, feedSample(t)))),
    read("Reflector XAU", PriceFeed.of(TESTNET, "GOLD").then(f => f.history())),
  ]);
  const valid = tick && settings && verifiedTick(tick, settings.keys);
  console.log(valid ? "All five tick signatures verified against Trade on testnet." :
    valid === false ? "The tick failed signature verification." : "The tick or its on-chain keys were unavailable.");
  const now = Math.floor(Date.now() / 1000);
  const hours = exchangeHours(now * 1000);
  const show = (p?: PriceSample) => p ? `$${p.usd.toFixed(4)} (${now - p.at}s)` : "unavailable";
  let failed = valid === false, incomplete = false;
  function gap(value: number | undefined) {
    if (value === undefined) {
      incomplete = true;
      return "no comparison";
    }
    if (exceedsLimit(value)) failed = true;
    return `${value.toFixed(4)}%${exceedsLimit(value) ? " ALERT" : ""}`;
  }
  console.table(TICKERS.map((market, i) => {
    const ours = valid ? tickSample(tick, market, settings.tolerance[market]) : undefined;
    const outside = quotes[market];
    return {
      market, exchange: exchangeOf(market), regular: hours === "open" ? "open" : "closed",
      feed: show(chain[i]), tick: show(ours), Yahoo: show(outside),
      "feed gap": gap(comparePrices(chain[i], outside, now, FEED_AGE)),
      "tick gap": gap(comparePrices(ours, outside, now)),
    };
  }));

  const xau = gold?.[0];
  if (xau) {
    const reference = goldEstimate(gold);
    const i = TICKERS.indexOf("GLD");
    const ours = valid ? tickSample(tick, "GLD", settings.tolerance.GLD) : undefined;
    console.log(`Reflector testnet XAU: ${show({ usd: price(xau.price), at: Number(xau.timestamp) })}/oz.`);
    console.log(reference ? `Estimated GLD value since the last XAU change: ${show(reference)}.` : `No change seen across ${gold.length} XAU records.`);
    console.log(`GLD vs gold: feed ${gap(comparePrices(chain[i], reference, now, FEED_AGE, FEED_AGE))}, tick ${gap(comparePrices(ours, reference, now, TRADE.fresh, FEED_AGE))}.`);
  } else {
    console.log("Reflector testnet returned no XAU price. GLD vs gold: no comparison.");
    incomplete = true;
  }
  process.exitCode = failed ? 1 : incomplete ? 2 : 0;
}

try {
  if (process.argv.includes("--history")) await history();
  else await check();
} catch (err) {
  console.error(`The price check could not finish. ${(err as Error).message}`);
  process.exitCode = 2;
}
