# Mochlos: Stellar Hacks: Full Orbit submission (draft)

> Draft for Nick. Rewrite it in your own words before you submit. The deadline is Dec 29 2026 20:00 UTC
> on DoraHacks. Only work from Dec 14–29 is scored. Mochlos's first commit is Dec 17. The repo is local
> only: push it and add the link when you're ready. The demo video is not recorded yet.

## Project name

Mochlos

## One line

Leverage on Stellar two ways: tokens that stay 3x, −2x or 2x, rebalanced on chain inside Blend, and
capped notes that can never be liquidated.

## Summary

- **Leverage funds** (3x XLM, −2x XLM, 2x Gold).
  - Each fund is a SEP-41 token over one position in a Blend v2 pool priced by Reflector.
  - Mint and redeem happen at NAV in a single call: a Blend flash loan, a swap at the oracle price,
    then collateral posted.
  - Keepers rebalance whenever leverage leaves a band (3x: 2.85–3.15).
  - Anyone can pull a ripcord at 3.6x for a bounty.
  - A wind-down mode lets holders exit pro rata.
- **Capped notes** ("XLM up to +10% in one day, at 3x").
  - The buyer pays a premium, and a writer vault locks the full maximum payout at sale.
  - The buyer can lose only the premium, and nothing is ever liquidated.
  - The contract prices the premium itself (a Black-Scholes call or put spread, in fixed-point on chain)
    from the realised volatility of Reflector's own history, and settles from Reflector's recorded
    price at expiry.
- **Keeper and agent.** A keeper rebalances and settles. A Claude Haiku explainer shows every tool call
  it makes and can run the keeper.

## What is new on Stellar

- **The first NAV leverage token on Stellar.**
  - Turbolong loops Blend from a UI but issues no fund token. moor.fund does this on Solana devnet.
  - Mochlos's funds lever atomically with Blend v2's flash loans.
- **No-liquidation leverage priced on chain.** The premium comes from the oracle's own price history,
  not an off-chain quote. Options and leverage are on the event's own "nearly empty" list.
- **A Blend v2 pool wired to Reflector.** Blend's official testnet pool runs on a mock admin oracle.
  Mochlos runs Blend's unmodified v2 contracts through an admin-less adapter, so every Blend price is
  Reflector's.

## What runs today (testnet; every hash is in the README and docs/TRANSACTIONS.md)

- **Deployed:** our Blend v2 instance (pool, factory, backstop, emitter, comet), the Reflector adapter,
  the swap desk, three funds and the notes vault.
- **Funds:**
  - Mints at 3.006x, −2.004x and 2.002x.
  - Fresh-account mint/redeem round trips on all three funds.
  - A **live keeper delever**: the −2x fund went from −2.109x to −2.000x after XLM rallied.
- **Notes:** bought, max payout locked, and **settled by the keeper from Reflector's recorded
  expiry-slot price**.
- **Tests:** see TESTING.md. They cover the Rust contracts (against Blend's real wasm), the SDK, and
  real testnet transactions.
- **Web app:** funds, fund detail with a Hyperliquid-style ticket and a band gauge, notes with payoff
  curves, writer vault, keeper and agent console, docs. It works with Freighter or a testnet burner
  wallet.

## BLOCKED or ours (stated plainly in the app and README)

- **Nasdaq-100 and stocks:** "Setup required: Pyth Pro key". There are no fake prices.
- **What is ours on testnet:**
  - the pool's lenders, the desk inventory and the writer LPs are the Mochlos team plus anyone who joins;
  - the Blend backstop is our own tokens and insures nothing;
  - the 2x Gold fund holds a GOLD stand-in we issue, priced by Reflector's real XAU feed.

## Target users

- **Traders who want leverage without managing it.** They hold one token instead of watching a health
  factor.
- **People who want upside on XLM or gold, later stocks, with a known worst case.** Their maximum loss
  is the premium.
- **USDC holders** who want to earn premiums by writing notes, with the payout fully collateralized
  up front.

## Market and competition

- **moor.fund:** leverage tokens on Solana devnet.
- **Roster Finance:** no-liquidation capped stock leverage on Solana (Stocklana 1st place).
- **Turbolong:** Blend leverage loops on Stellar, a UI without a fund token.
- **OrbitSpread:** collateralized option spreads in this gallery.
- On Stellar, Mochlos is the only one that combines a fund token with on-chain-priced capped notes.

## Tech

Soroban (soroban-sdk 30), Blend v2, Reflector, SEP-41, SEP-40, TypeScript SDK, React and Vite, Claude Haiku.

## Team

Nivesh Gajengi (Nick).

## Links

- Repo: TODO (local only; push on Nick's go)
- Demo video: TODO
- Live app: TODO (static build of `apps/web`)
