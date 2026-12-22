# Day-1 feasibility: a Blend v2 pool on Reflector prices

Question: can Mochlos run its funds inside its own Blend v2 pool on Stellar testnet, priced by
Reflector, instead of Blend's official testnet pool (which runs on a mock admin oracle,
`CAZOKR2Y5E2OSWSIBRVZMJ47RUTQPIGVWSAQ2UISGAVC46XKPGDG5PKI`)? Answer: **yes**, with one detour.

## What we checked (Dec 17 2026, testnet)

1. **Blend's official factory deploys pools** (`poolFactoryV2` `CDV6RX4C…NTF6` is live). But a pool
   can only borrow in status 0/1 (`require_action_allowed`: borrow is refused when status > 1), and
   reaching status 0 needs its backstop above `calc_pool_backstop_threshold`:
   `(blnd/1e7)^4 * (usdc/1e7) >= 1e25`. The official comet LP is 80/20 BLND:USDC; meeting the
   threshold takes ~210k of its LP tokens (~$630k at its own spot price of 2.98 testnet USDC), and
   testnet BLND can only be minted by Blend's emitter. Not reachable for us.
2. **So we run our own Blend v2 instance from Blend's own code.** All of Blend's v2 wasm is already
   on testnet. `scripts/deploy-blend.sh` fetches nothing new: it deploys comet, emitter, pool factory,
   backstop and one pool from those wasm hashes (unmodified; see `contracts/vendor/blend/`), funds the
   backstop with our own testnet tokens (MBLND, MBUSD) and activates the pool.
3. **Oracle:** Blend asks `lastprice(Asset::Stellar(token))`; Reflector keys by ticker. Our
   `oracle-adapter` contract maps token -> (Reflector feed, ticker) at deploy time and has no admin and
   no price setter. Every price the pool sees is Reflector's.
4. **Proof it works:** 100 XLM posted as collateral, 5 USDC borrowed and repaid, at Reflector's price
   (hashes in [TRANSACTIONS.md](TRANSACTIONS.md)). Borrowing 10 USDC against the same 100 XLM is refused with Blend's
   `InvalidHf` (#1205): $11.85 of XLM x 0.80 collateral factor = $9.48 of borrowing power.

## Which assets the pool can really hold

| Asset | Token on testnet | Price source | Verdict |
|---|---|---|---|
| XLM | native SAC `CDLZFC3S…CYSC` | Reflector external `XLM` | real asset, real price |
| USDC | Circle testnet USDC SAC `CBIELTK6…DAMA` (bought on the testnet DEX) | Reflector external `USDC` | real asset, real price |
| Gold | `GOLD` stand-in issued by us | Reflector FX `XAU` | real price, **stand-in token** |
| BTC, ETH | `BTC` and `ETH` stand-ins issued by us (added Dec 22) | Reflector external `BTC`, `ETH` | real price, **stand-in tokens** |
| Nasdaq-100 / stocks | none | needs Pyth Pro | **BLOCKED: Pyth Pro key** |

Gold, BTC and ETH have real oracle prices but no real testnet tokens, so those funds hold tokens we
issue. They are labelled as test tokens wherever they appear.

## The second pool (Dec 22 2026)

A pool's oracle and reserves are fixed when it is made, so BTC and ETH needed a second one: "Mochlos v2", from
the same unmodified Blend factory, with five reserves (XLM, USDC, gold, BTC, ETH) and its own adapter.
`scripts/deploy-v2.sh` builds it. The first pool and its three funds are untouched and still live.

## What is ours on testnet (said plainly)

- The backstop (MBLND:MBUSD comet LP) is our own tokens. It satisfies Blend's activation rule and
  insures nothing.
- The pools' lenders are us: 5,000 USDC, 25,000 XLM and 2,000 GOLD in the first; 8,000 USDC, 12,000 XLM, 20 GOLD,
  5 BTC and 100 ETH in the second.
- The swap desks' inventory is us. On mainnet the swap leg would route through a DEX aggregator.

## Credit

Blend's design (pool factory, backstop, isolated pools, flash loans in v2) does all the lending.
Mochlos adds the fund, desk and adapter contracts on top.
