# Mochlos: Stellar Hacks, Full Orbit

Text for the submission form. Nothing of Mochlos existed before the hackathon opened on Dec 14 2026: the first commit is Dec 17.
What was built when, with commits: [README](README.md#built-during-the-hackathon).

## Name

Mochlos

## One line

3x on Stellar in one token. When it drifts, anyone can put it back at 3x and gets paid for it, long before the line where a loan is liquidated.

## What it does

- **Leverage funds.** Hold one token; the contract holds a Blend loan for everyone in the fund and trades a little when
  it drifts. Six funds: 3x XLM, 3x BTC, 3x ETH, −2x XLM, −2x BTC, 2x gold. Buying borrows, swaps and posts collateral in
  one transaction with a Blend flash loan. Replayed on the last year of real prices, held for 30 days from every midnight, an
  ordinary 3x XLM loan was liquidated in 133 of 336 holds and the fund in none; in 208 of them the loan ended higher. The holds
  overlap, and somebody has to level the fund.
- **Capped notes.** Pay a small premium for "BTC up to +10% by tomorrow, at 3x". The premium is the most you can lose
  and the whole payout is locked before you sign. 21 markets on live Reflector prices.
- **A stress slider.** It replays a real day, with bigger moves, through the contract's own
  rebalance math, next to an ordinary 3x loan.
- **A keeper in the browser.** Levelling a fund is a public call that pays the caller. One button makes a testnet wallet
  and does it.
- **An agent.** A Claude Haiku chat that answers from live contract reads, with every tool call shown.

## What is new on Stellar

- Leverage as a token you can hold and move today, long and short, priced at what it is worth. Turbolong has a
  rebalancing vault on testnet; its transferable token is still planned.
- Capped leverage priced on chain. The contract works out the premium from how much Reflector's own prices moved, not
  from an off-chain quote.
- A Blend v2 pool priced by Reflector through an adapter that has no admin.

## Built with

Soroban (soroban-sdk 30), Blend v2, Reflector (SEP-40), SEP-41 tokens, Stellar Wallets Kit, TypeScript, React, Claude
Haiku.

## Who it is for

- Traders who want leverage without watching a health factor.
- People who want upside on a coin, a currency or gold with a known worst case.
- USDC holders who want to earn premiums, with every payout locked up front.

## Others in this space

moor.fund (leverage tokens on Solana devnet), Roster Finance (capped stock leverage on Solana), Turbolong (Blend loops on
Stellar mainnet, a rebalancing vault on testnet), OrbitSpread (collateralised option spreads on Stellar).

## What is not real yet

- Stocks and the Nasdaq-100 are **BLOCKED: setup required, Pyth Pro key**. Nothing is quoted.
- The lenders, the swap desk's stock and most of the writer vault are ours. BTC, ETH and gold inside the funds are test
  tokens we issue, priced by Reflector.
- Wallets: tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension. xBull, Rabet, Hana and
  Albedo are wired and not tested either.
- No audit, no mainnet.

## Links

- Code: https://github.com/nickthelegend/mochlos
- Try it: `pnpm start`, then open http://localhost:5260/try
- Every transaction: [docs/TRANSACTIONS.md](docs/TRANSACTIONS.md)
- Demo video: none
- Live app: https://mochlos-stellar.vercel.app
