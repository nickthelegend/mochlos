# How it works

## Trade

```
  you ── stake, side, leverage ──▶ Trade ◀── the next eligible tick for a market order ── anyone (our keeper)
                                     │
                                     ▼
                         the pool locks the most you can win
```

- **The price.** Every ten seconds three reporters sign what Kraken, Gate and Raydium show. Trade takes the median of three qualifying prices,
  the worse of two for the trader, and no price with fewer than two. How close they must be is set per ticker: 0.25% for all six, widening to 1% on a close after ten minutes.
- **Market orders and closes.** The [eligible tick](../contracts/trade/src/math.rs) is the next ten-second tick more than two seconds after the request ledger’s timestamp.
  A caller has 30 seconds after that tick to fill. A missed market order can be cancelled for a full refund. A missed close can be requested again.
  A resting limit waits for a qualifying price, then needs a new tick to fill. If the price moves away it can return to waiting.
- **Size.** 2x to 20x on SPY, QQQ and GLD, 2x to 10x on NVDA, AAPL and TSLA. The contract holds one maximum per ticker.
- **The most you can lose is the stake.** The most you can win is five times the stake, or half the size if that is less. That sum is
  locked in the pool before the position opens. $100 can win $500 at 20x and at 10x, but only $100 at 2x.
- **Liquidation.** When what is left of the stake is 0.5% of the size, at 20x about 4.4% against you. Two prices 10 to 60 seconds apart
  must both be past the line, and the better one counts. You get what remains after fees. At 20x, that’s $0–$10 per $100 staked.
- **Fees.** 0.05% of the size to open, the same to close, and 0.005% of it an hour. They go to the pool.
- **Exits and limits.** Take profit, stop loss, a limit price that waits up to 7 days, closing a part, adding stake.
- **Anyone can be the keeper.** Filling an order, an exit and a liquidation can pay up to 0.02 USDC, capped by the fee. Ours looks at every
  price. When it is silent, the page does it for your own positions.
- **The pool** is the other side of every trade. It keeps what losers lose, pays winners, and carries the part of a loss that is bigger
  than a stake. Its limits per ticker are in the table below. The listed limits target at most 75% locked. If the pool shrinks, the locked share can rise. A deposit or withdrawal targets the next eligible tick. [Missing prices can delay a withdrawal](../SECURITY.md#trade-up-to-20x). Shares stay an hour, and 0.1% stays
  when they leave.

| | Most leverage | One position | All together | Longs minus shorts | Opens worse by |
|---|---:|---:|---:|---:|---:|
| SPY | 20x | 10% | 45% | 25% | 0% |
| QQQ | 20x | 10% | 35% | 20% | 0% |
| GLD | 20x | 5% | 20% | 15% | 0% |
| NVDA | 10x | 5% | 20% | 10% | 0% |
| AAPL | 10x | 5% | 15% | 10% | 0% |
| TSLA | 10x | 5% | 15% | 10% | 0.05% |

The three shares are of the pool. Read from the contract on Dec 24 2026; the admin can change them for new positions.

## Funds and notes

```
        USDC in                         our stock feed (SPY, QQQ, NVDA)
           │                            Reflector (coins, currencies, gold)
           │                                          │
   ┌───────▼────────┐    flash loan     ┌─────────────▼─┐
   │ Fund (a token) ├──────────────────▶│ Blend v2 pool │   prices reach the pool through
   │ worth = held   │◀── collateral ────│               │   an adapter with no admin
   │        − owed  │                   └───────┬───────┘
   └───────▲────────┘                           │
           │ level it, get paid                 ▼
      any keeper                      swap desk, at the same price
```

- **Buy and redeem** happen at what the fund is worth. Each buyer pays their own swap fee: 0.1% of the trade, which for a 3x fund is
  0.3% of the money. The next buyer gets the leverage of that moment, not exactly 3x.
- **The daily reset of the stock and ETF funds.** A day after the last one, anyone may put the fund back at its multiple if it has
  drifted by half a percent. When it leaves its band, 2.85x to 3.15x (1.9x to 2.1x for a 2x fund), anyone may do it at once.
- **The coin and gold funds** use the same band, and may be levelled ten minutes after the last time.
- **The pay** for either is 0.2% of what the fund trades. The trade itself pays 0.1% to the swap desk.
- **Ripcord.** At 3.6x (2.4x for the others) anyone may pull it. The fund returns to its target at once and pays 0.1% of its value.
  Blend would only liquidate a 3x stock fund at 5x.
- **Notes.** The contract prices each note itself, from how much the feed's last prices moved, with a floor per market and a 10% margin
  for the writers. It pays from the writer vault, which can never owe more than it holds.
- **No fresh price, no trade.** Stock fund trades stop when prices are over ten minutes old. Other funds and new note sales use fifteen minutes. Trade uses separate signed ticks.
- **Agent.** A Claude Haiku chat on the Keeper page answers with tool calls you can open. For trades it reads the markets, the pool and your
  positions, and works out a quote; it opens none. It cannot send transactions unless you start
  it with `MOCHLOS_AGENT_KEEPER=1`.

What the daily reset costs next to a loan: [YEAR.md](YEAR.md). How the stock price is made: [STOCK-PRICES.md](STOCK-PRICES.md).

## Contracts

| | Address |
|---|---|
| **Trade and its pool** | [`CATN…3TDS`](https://stellar.expert/explorer/testnet/contract/CATN4SB2SZKZBNX3GDVJHTIE37ETM3FQALK2A42OKIPGYSTOKOD23TDS) |
| 3x SPY · 3x QQQ · 3x NVDA · −2x QQQ | [`CDDH…PF2V`](https://stellar.expert/explorer/testnet/contract/CDDHB7Q7EEDDNLP22UPHELTA37SQMR2HZSKLNUD44SJJMK2JKEH3PF2V) · [`CBRS…G7RJ`](https://stellar.expert/explorer/testnet/contract/CBRSYK43EVDMYSIBIS3GG72IN5OVO6IZ7B4RDOCOA6JRC44RU4IVG7RJ) · [`CAZC…ANNN`](https://stellar.expert/explorer/testnet/contract/CAZCVEQSXD3QXRFPFETDIFJU7VYH4BXYPQR76QG4F5LWRP5BPQ2IANNN) · [`CD4K…5SIV`](https://stellar.expert/explorer/testnet/contract/CD4KAKO4WL7WC5XQ4B3FU44IWLAZV6LOVTE2WO33F2F3CIFBMFN55SIV) |
| Stock feed | [`CCQB…OVLT`](https://stellar.expert/explorer/testnet/contract/CCQBOS2HMYCOQ2UUFDTGZAUP4STS4AD6AFSSYQVFGOHDQST373YBOVLT) |
| Stocks: Blend pool · swap desk · price adapter | [`CAH7…B7RM`](https://stellar.expert/explorer/testnet/contract/CAH75BKRYGIHUXKV6ILRF4OMF5ZUJHQYN5NQ5BRILXZIIWEPJRGIB7RM) · [`CDU5…EAZC`](https://stellar.expert/explorer/testnet/contract/CDU5QHZ33BHXOWZNYBO6GJ6CQN7CUZORHGPSSD4AS5XBZALHUELDEAZC) · [`CDDK…6JTU`](https://stellar.expert/explorer/testnet/contract/CDDK64BA2ZY3GIL5OAYPL3JTHR4TKSTZYX5WQUUQ36PFG3B7CXYD6JTU) |
| 3x XLM · 3x BTC · 3x ETH | [`CAOP…S6QI`](https://stellar.expert/explorer/testnet/contract/CAOPCRZZNHQP5UKMR3GVWDD5F4YCQ767JW72IZPCJNHLAUHA5Q2CS6QI) · [`CAL4…WHDZ`](https://stellar.expert/explorer/testnet/contract/CAL4KZ25BBTPJ374MRMQULSGARZGHPYGPLHAERVN3IOPERXQ2XV5WHDZ) · [`CALP…DAXS`](https://stellar.expert/explorer/testnet/contract/CALP6RKQI4ZV27LYA4N5AO4YI3WWYZ7G7DGYAUD2PSWQZEJBFLLRDAXS) |
| −2x XLM · −2x BTC · 2x gold | [`CAPM…4RN3`](https://stellar.expert/explorer/testnet/contract/CAPMZBDTNFXDIM4YHE5JEF2AB32T3YVUDITC26XYTV67HJ67F4JH4RN3) · [`CDYZ…CRSJ`](https://stellar.expert/explorer/testnet/contract/CDYZWR7JIGQDRDZ3M6I6AHTV3QCOM4MCDLAQCNRIKMF5IEHCXZACCRSJ) · [`CBYC…6QVS`](https://stellar.expert/explorer/testnet/contract/CBYCR4PXLIEBNET3UQCPJGPORWXKOIHFKB2PR7O5TOFY7Y3ISC236QVS) |
| Coins and gold: Blend pool · swap desk · price adapter | [`CD3K…ULAC`](https://stellar.expert/explorer/testnet/contract/CD3KWATO7UUIJYEJNZGDUKJLORHIAASRUNTHGHSD2LW7XHPH4QDZULAC) · [`CBTR…72WY`](https://stellar.expert/explorer/testnet/contract/CBTR3GUPACGC5KJ5PDFCROYXLJUGGOIXE2OFOIFJEWWDGAXZF6WT72WY) · [`CCWZ…V6EX`](https://stellar.expert/explorer/testnet/contract/CCWZ2K7464P3VNEKECIZE2WV7XSVODNKMBAAC3MWQC3AYA2QVNHHV6EX) |
| Notes and writer vault · the contract before it, with every note settled | [`CA33…WU25`](https://stellar.expert/explorer/testnet/contract/CA33O4UZDF5J67G2R2Z62FL5AHAFM2RGOVSVAPJAEJRNHP3J26MOWU25) · [`CDDH…NUH2`](https://stellar.expert/explorer/testnet/contract/CDDHGG3Y6GSBN2HSKAAZGB4XZ2VNVR7BPRVYANTVRWC2BG2QVXPSNUH2) |
| Stress replay · batch reader | [`CBNG…V5AJ`](https://stellar.expert/explorer/testnet/contract/CBNGWVM7UA4VS7LYVHGMIWHCVX7A4IRL6YZ7JMYTWVYDW2ZBJ5O3V5AJ) · [`CD5Y…LWVS`](https://stellar.expert/explorer/testnet/contract/CD5YZUDL5445ISV46ASKCTZD66ESZPTJZYIY47LUIJNGYQ66Z2E5LWVS) |
| First version, still live (3x XLM, −2x XLM, 2x gold; levelling pays nothing) | [`CC3R…QZYK`](https://stellar.expert/explorer/testnet/contract/CC3RJXXXZ73Q3ZY3H6I7JR3LEXSUGFLTIRSDLZO7JHKPL2OLFD7YQZYK) · [`CAXT…KANX`](https://stellar.expert/explorer/testnet/contract/CAXTVVM566NLTL5XAOHWHLXMCODHS6V6H24GT3I5ZY76LGHCVHJDKANX) · [`CCY3…ZYCG`](https://stellar.expert/explorer/testnet/contract/CCY37D7GHGN7PXLCBMWYCT26UTSW6QTVH2MNC2YWROOOQH357DJ2ZYCG) |
| Reflector feeds (not ours) | [crypto](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) · [currencies and gold](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |

See [deployments/testnet.json](../deployments/testnet.json) for deployment IDs and [network.ts](../packages/sdk/src/network.ts) for Reflector.
[Verification](../TESTING.md#the-deployed-contracts-are-this-source) compares Mochlos builds and published Blend hashes with deployed Wasm.
