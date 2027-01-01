# Where the stock prices come from

**SPYx, the tokenized S&P 500 ETF: median of Kraken, Gate and Raydium. We run the three reporters. On mainnet: Pyth Pro.**
The same goes for QQQ, NVDA, AAPL, TSLA and GLD.

An xStock is a token backed by a real share or ETF. It trades around the clock on open exchanges. Each venue is converted to dollars per displayed share. Our reporters then apply the [opening share factor](SPLITS.md) before signing. It is not the price of the stock exchange in New York.

## Who signs it
Every five minutes three reporters each read one exchange and sign what it shows. One transaction brings the three signed
reports to the contract [`stock-feed`](../contracts/stock-feed/src/lib.rs),
[`CCQBOS2H…BOVLT`](https://stellar.expert/explorer/testnet/contract/CCQBOS2HMYCOQ2UUFDTGZAUP4STS4AD6AFSSYQVFGOHDQST373YBOVLT) on testnet.

| Reporter | Reads | Made comparable |
|---|---|---|
| `KRAKEN` | the best offers for SPYx in dollars | |
| `GATE` | the best offers for SPYx in USDT | USDT become dollars, at Coinbase's price (Kraken's while Coinbase is down) |
| `RAYDIUM` | the SPYx/USDC pool, from Solana itself | USDC become dollars, and the raw token one share: an xStock pays dividends by standing for a little more than a share, 1.0098 for SPYx on Dec 23 2026. The number is written in the token |

If one of these can't be read, that reporter leaves the ticker out. It never signs an older price instead.

The contract stores the median, once for each five-minute slot, if
- two of the reports are fresh (under 5 minutes) and within 1% of each other; one that is further off doesn't count;
- it is no more than 15% from the last price. A bigger step needs all three, within 1%.

A stored price is final. The first one is from Dec 23 2026, 18:45 UTC; nothing before that was filled in.

**Why 1%:** a listing alone proves nothing. KuCoin's last SPYx trade stood at $590.10 on Dec 23 2026 at 18:22 UTC, when
Kraken showed $732. Hardly anybody trades it there.

## Every ten seconds, for trades

Trading at 50x needs a price more often than every five minutes. So five reporters of their own sign what Kraken, Gate, Hyperliquid, Aster and Raydium show at
every full ten seconds, for [40 markets with two or three exchanges each](MARKETS.md). Ticks are not posted individually on a schedule. Whoever opens, closes or liquidates brings the signed prices along, and the
contract [`trade`](../contracts/trade/src/ticks.rs) checks the signatures itself. The first version of Trade goes on with the three reporters above and six markets.

- **They always sign,** also when their exchange has nothing to show: then without a price. An exchange that takes longer than
  4 seconds counts as having none. An older price is never used in its place.
- **Three qualifying prices:** the median. **Two qualifying prices:** everybody gets the one that is worse for them. **One, or none close enough to another:** no
  price at that moment, so nothing opens and nothing is liquidated. The normal tolerance is 0.25% for all 40. A close waiting ten minutes can use 1%.
- **A signature is good for one contract, one network and one moment.** One made for the five-minute feed is refused here, and the
  other way round.
- **The contract keeps the reporters' keys itself.** Other keys have to be announced on chain and count a day later at the earliest.
- **The latest one:** [https://mochlos-api.201-18-198-162.sslip.io/api/perps/ticks/latest](https://mochlos-api.201-18-198-162.sslip.io/api/perps/ticks/latest), and the first version's [here](https://mochlos-api.201-18-198-162.sslip.io/api/ticks/latest).

How far the first version's three lay apart on Dec 24 2026 from 14:30 to 18:00 UTC, the whole of a short US trading day, in our own recording of 1,260 looks, one every ten seconds. Every one of them made a price:

| | Half of the time within | 99 of 100 times within | Largest move in ten seconds |
|---|---:|---:|---:|
| SPY | 0.05% | 0.16% | 0.05% |
| QQQ | 0.05% | 0.12% | 0.06% |
| GLD | 0.11% | 0.22% | 0.12% |
| NVDA | 0.05% | 0.12% | 0.23% |
| AAPL | 0.06% | 0.14% | 0.14% |
| TSLA | 0.05% | 0.13% | 0.23% |

**What only two prices cost.** From 18:00 UTC that day to 06:00 the next morning GLD had only two prices in 92 of 100 looks: Gate's
best offers lay more than 1% apart, or its price too far from the others. The two left were 0.02% apart half of the time and within
0.12% in 99 of 100. Opening and closing at such prices costs that distance on top of the fees: at 20x 0.4% and 2.3% of the stake. Two of
the 4,320 looks had no price for GLD, because Kraken didn't answer; the next look had one again. The other five had three prices in more
than 99.8% of the looks. What somebody can do who pushes one or two of the exchanges: [SECURITY.md](../SECURITY.md#trade-up-to-20x).

## Whom you trust
**Today: us.** We run all eight reporters, three for the feed and five for trades. Their keys sit on one server, and our admin key can replace a reporter. The rules
below stop a broken or wrong exchange. They don't stop us. For trades, two keys decide at which price somebody opens, closes and is
liquidated. The next step would be three independent operators; on mainnet, Pyth Pro.

- **One dishonest reporter** can't store a price alone. Next to one honest report it can pull the price by 0.5% at most, and
  while the two others agree it can't push it past them.
- **Two together** can store a wrong price, up to 15% further with every slot. All three have no limit.
- **The sender** can't change a report, but could leave one of three out: 0.5% at most.
- **The admin** can add a ticker and replace a reporter. No call sets a price or changes a stored one, and the code can't be
  swapped. Whoever replaces the reporters still decides who signs.

## When exactly
A slot's price may be seen at any moment of its five minutes: if a round is late, the 18:45 price can be from 18:49. The time
the contract gives is the slot's beginning. In the first nine slots
(Dec 23 2026, 18:45 to 19:25 UTC) no round was late: prices were seen at most 8 seconds into the slot, and stored after
13 seconds (median) and 18 seconds (worst).

## When there is no price
- **One exchange down:** two agreeing prices can suffice unless the jump rule or split guard intervenes. **Two down, or no two within 1%:** no price for that slot.
  [Health](https://mochlos-api.201-18-198-162.sslip.io/api/stock-feed/health) says why.
- **After a jump of more than 15%** all three must agree, so the feed stands still for as long as one exchange is down.
- **A missing feed slot** does not stop Trade by itself. Without qualifying Trade ticks, new positions and liquidations wait.
  [Closes can require retries](../SECURITY.md#trade-up-to-20x). Stock funds refuse buys, redemptions, rebalancing and emergency action
  when their feed price is over ten minutes old. New note sales need a price no older than 15 minutes.
  [Expired notes](../SECURITY.md#oracle-staleness) can settle later or qualify for a refund. Blend can use the last price for 24 hours.
- **Nights and weekends:** xStocks trade on while New York is closed. With fewer traders they can drift from the last close
  and jump on Monday morning, and this price goes along. The [app’s calendar](../packages/sdk/src/hours.ts) marks 21:00 to 04:00 New York time before trading days as extended hours.
  It uses a fixed holiday list through 2027, not a live exchange status feed.
- **Splits and reinvested dividends** change the share factor. [The signing rules](SPLITS.md) pause a market on a mismatch. Without a usable share count even two good books can be withheld.

## Check it yourself
`pnpm --filter @mochlos/reporter check 24` reads the rounds of the last 24 hours from the ledger, checks every signature and
every median, and holds the reports of Kraken and Gate against those exchanges' own five-minute candles.

For the same nine slots, 54 prices: every signature and median was right, and the three reports were at most 0.12% apart.
Kraken's reports were at most 0.23% outside Kraken's candles, Gate's at most 0.06%. A separate script asked the three exchanges
itself in eight of these slots. The stored prices differed from its answers by at most 0.06% (Kraken), 0.03% (Gate) and 0.11% (Raydium).

A round costs about 0.014 test XLM, so 4 XLM a day. The [December 25 extension](../deployments/extend-storage.jsonl) lists June 23, 2027 for the stock feed.
The [contract](../contracts/stock-feed/src/lib.rs) stores exact slots for two days and keeps the latest 24 prices per ticker separately.
It extends that history to 31 days when its remaining lifetime falls to a day.

## On mainnet
[Pyth Pro](https://docs.pyth.network/price-feeds/pro/integrate-as-consumer/stellar) has a contract on Stellar that checks its
signed prices. It needs a paid key, so it isn't used here. Mochlos reads any feed that speaks SEP-40, so an adapter for Pyth
would take this contract's place.
