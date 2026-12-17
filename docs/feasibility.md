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
   (txs in the README). Borrowing 10 USDC against the same 100 XLM is refused with Blend's
   `InvalidHf` (#1205): $11.85 of XLM x 0.80 collateral factor = $9.48 of borrowing power.

## Which assets the pool can really hold

| Asset | Token on testnet | Price source | Verdict |
|---|---|---|---|
| XLM | native SAC `CDLZFC3S…CYSC` | Reflector external `XLM` | real asset, real price |
| USDC | Circle testnet USDC SAC `CBIELTK6…DAMA` (bought on the testnet DEX) | Reflector external `USDC` | real asset, real price |
| Gold | `GOLD` stand-in issued by us | Reflector FX `XAU` | real price, **stand-in token** |
| BTC | none (no BTC token on testnet) | Reflector external `BTC` | price only; not listed |
| Nasdaq-100 / stocks | none | needs Pyth Pro | **BLOCKED: Pyth Pro key** |

Gold has a real oracle price but no real testnet token, so the gold fund's collateral is a token we
issue. It is labelled as a stand-in everywhere it appears.

## What is ours on testnet (said plainly)

- The backstop (MBLND:MBUSD comet LP) is our own tokens. It satisfies Blend's activation rule and
  insures nothing.
- The pool's lenders (5,000 USDC, 25,000 XLM, 2,000 GOLD) are us.
- The swap desk's inventory is us. On mainnet the swap leg would route through a DEX aggregator.

## Credit

Blend's design (pool factory, backstop, isolated pools, flash loans in v2) does all the lending.
Mochlos adds the fund, desk and adapter contracts on top.
