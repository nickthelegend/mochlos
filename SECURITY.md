# Security notes

Mochlos is hackathon software on Stellar testnet. It is not audited. The main risks, and what the
contracts do about each:

## The stock prices are ours

**SPYx, the tokenized S&P 500 ETF: median of Kraken, Gate and Raydium. We run the three reporters. On mainnet: Pyth Pro.** The same
for QQQ, NVDA, AAPL, TSLA and GLD. [How the feed works](docs/STOCK-PRICES.md).

- **Whoever controls our server controls these prices.** All three reporters' keys are on it, and our admin key can replace a reporter.
  The feed's rules stop a broken or wrong exchange, not us. A real deployment needs independent operators, or Pyth Pro.
- **One wrong exchange** can't store a price alone: a price needs two fresh reports within 1% of each other. Next to one honest report
  it can move the price by 0.5% at most.
- **Two wrong ones together** can store a wrong price, up to 15% further with every five-minute slot.
- **Thin nights.** The tokenized shares trade while New York is closed, with fewer traders. They can drift from the last close and jump
  on Monday morning, and the funds go along.
- **No price, no action.** Without two reports that agree there is no new price. After ten minutes the stock funds refuse everything,
  the emergency too, while Blend goes on with the last price for up to 24 hours. A fund can't be levelled in that time.

## Oracle staleness

- Every Mochlos contract that acts on a price reads its feed, Reflector or our stock feed, through `lastprice`. It refuses prices
  older than `max_age`: 900 s, which is three Reflector slots, and 600 s for the stock funds and their desk.
  - **Fund:** `mint`, `redeem`, `rebalance`, `ripcord` and `unwind` revert with `StaleOracle` (#1).
    `snapshot` still answers, with `fresh: false`. There is a test for this:
    `stale_oracle_stops_mint_redeem_and_rebalance`.
  - **Desk:** refuses to quote or swap (#2). Because of this, no fund leg can trade on a stale price.
  - **Notes:** refuses to sell on a stale spot (#2).
- **Blend's own check is looser.** It accepts a price up to 24 h old (`load_price`). A Blend
  liquidation could therefore run on an older price than Mochlos would ever use. A stale feed freezes
  the funds; it does not make Blend stricter.
- **Settlement.** A note settles at its feed's recorded price for the first 5-minute slot at or after
  expiry. If that slot has aged out of the feed's ~20-record window, it falls back to the oldest record
  after expiry that is still in the window, then to `lastprice` if that is after expiry.
  - A note left unsettled for hours therefore settles at a later price than its expiry slot.
  - `settle` pays its caller nothing, so nobody hurries. On Dec 23 2026 three notes were up to 12 hours overdue. Since that
    evening our own keeper looks every minute. When it stops, notes wait again.
  - The fallback gives timing optionality only to whoever calls `settle`, and anyone can call it.
- **Old strike on short notes. Open, not fixed.** A note's strike is the feed's last recorded price, which can be minutes
  old. Somebody who watches a faster price can buy a note that has already moved their way. For 10-minute BTC notes, an
  outside check of 25 hours to Dec 23 2026 found that in 107 of 299 five-minute slots BTC had passed the note's break-even
  by minute 4. The vault loses that money, never more than the note's locked payout. The fix is in the contract: take the
  strike from the first price after the purchase.
- **Gold.** Reflector's testnet FX feed published the same XAU price ($3,670.68) across every record we
  read on Dec 17 2026. Gold realised volatility is then 0, so the 12% floor prices gold notes. This is
  the feed's real state, not ours.
- **Adapter.** The adapter has no admin and no setter. A wrong mapping would mean redeploying the pool
  with a new oracle.

## Blend pool risk

- **Our instance, our backstop.** The pools are our own instance of Blend's unmodified v2 contracts. The
  backstop holds only our MBLND:MBUSD comet LP, deposited to pass Blend's activation threshold.
  **It insures nothing:** if a position goes bad, the backstop cannot cover real losses.
- **Liquidity is ours.** The lenders are us. Stock pool: 9,000 USDC, 100 SPY, 100 QQQ and 500 NVDA. Second pool: 8,000 USDC, 12,000 XLM, 20 GOLD, 5 BTC and 100 ETH.
  First pool: 5,000 USDC, 25,000 XLM and 2,000 GOLD. SPY, QQQ, NVDA, GOLD, BTC and ETH are test
  tokens we issue.
  - Funds need free pool liquidity to flash-borrow. A redeem of a long fund borrows the collateral asset.
  - At high utilisation a mint or redeem reverts with Blend #1207. It does not trade at a bad price.
- **Liquidation lines.**
  - 3x SPY, QQQ and NVDA: Blend liquidates at 5x (c_factor 0.80), against a 3.6x ripcord. −2x QQQ: about 4.2x against 2.4x. For a 3x
    fund that is a fall of 16.7% from target with nobody acting. In the last year NVDA fell 14% in its worst 24 hours, SPY 4.9%.
  - 3x XLM: Blend liquidates at 5x (c_factor 0.80 × l_factor 1.00), against a 3.6x ripcord. XLM would
    have to fall ~16.7% from target with no keeper acting.
  - −2x XLM: Blend's line is ~4.2x (USDC c 0.95, XLM l 0.85), against a 2.4x ripcord.
  - If keepers stop, a fund can still be liquidated by Blend. So it can with keepers, when one price is 16.7% under the
    last: nobody can act in between. The notes product exists for anyone who wants leverage that can't be.
- **Swap leg.** The swap leg is our desk. It quotes at the feed's price minus 10 bps, from inventory we
  deposit.
  - It cannot be sandwiched or moved by trade size, but its inventory caps fund size (#5 `Inventory`): when it runs
    short, buys fail and nothing is lost. Anyone can sell the desk for coins the XLM it lacks (`pnpm restock:desk`). The desk for
    stocks only we can refill, because only we can issue its tokens.
  - On mainnet this leg would route through a DEX aggregator, and the price impact would have to be
    bounded by the fund (`min_out` is already enforced).
- **Flash-loan receiver.** `exec_op` on the desk only swaps the unbooked balance into the route the
  caller primed for itself (`prime` needs the caller's auth). A third party calling it gets an ordinary
  oracle-priced swap of what they sent, and nothing else.
- **Crank pay.** `rebalance` pays the caller 0.2% of the value traded, out of the fund.
  - It is only open outside the band, or with at least 0.5% drift after 600 s (stock funds: 24 hours), so a caller cannot farm it: a
    crank brings leverage back to target, and the next one needs a new price move.
  - The most the schedule can cost holders is bounded by the trade it makes. In a choppy market a fund still
    loses to buying high and selling low; the stress slider shows this instead of hiding it.
  - The first-version funds have no crank pay, only the ripcord's.
- **The stress and lens contracts** only read. They hold nothing and have no admin.
- **Rounding.** Repays and withdrawals are padded by 10 stroops and rely on Blend capping at the actual
  position. Dust stays in the fund and counts toward NAV. The last redeemer sweeps it.

## Writer-vault solvency

- **Full collateral.** Every note locks its full `max_payout` = notional × leverage × cap at sale. Sales
  that would lock more than free USDC (plus the incoming premium) revert with `VaultFull`.
- **Invariant:** `USDC held ≥ locked + owed`. Payouts are bounded by `max_payout`, so a settlement can never
  pay more than was locked. `verify-live.ts` checks on testnet that the vault's own USDC covers what is locked.
  - A premium is never more than the note's `max_payout` (`quote` caps it). So a refund can't take the vault below what is locked, and
    `assets − unearned` can't go negative.
- **A winner who can't receive USDC** (trustline closed, frozen or full) can't hold up the vault. `settle` goes through,
  frees the whole `max_payout`, and books the payout for the owner. `owed(owner)` shows it, and `claim(owner)` sends it: anyone
  may call it, and only the owner is paid.
  - In the first notes contract `settle` failed instead, and for the price of one premium a buyer could keep up to the note's full
    payout locked for as long as they liked. Found on testnet on Dec 23 2026, fixed in the second contract. The attack is a test:
    `a_closed_trustline_cannot_hold_the_vault`.
  - Owed USDC isn't in `vault().assets`, so writers can't withdraw it, no note is sold on it, and the share price leaves it out.
  - A booking's storage is paid for 120 days. After that it is archived, not deleted, and has to be restored before the claim.
- **What can still keep a note open, and its payout locked:**
  - **A feed without a price from after the note's end** (its ticker is dropped, the feed fails, or it is gone). After 7 days anyone may
    call `refund(id)`: the owner gets the premium back, by the same way as a payout, and the vault's money is free again. The note then
    says `refunded`. While there is a price, however late it came, `refund` fails and the note can only be settled. The admin can end
    the wait sooner by giving the market another feed.
    - A refund is no payout: whoever had won by then gets only the premium.
    - A feed that can't be called counts as silent. A caller can't bring that about from outside, by calling from too deep inside other
      contracts: `nobody_can_make_the_feed_fail_by_calling_from_too_deep`. This holds for feeds that answer without calling other
      contracts. The three behind our markets do (checked on testnet on Dec 23 2026); the admin has to look before listing another.
    - Leaving the feed's data out of the transaction's footprint, or paying for too little work, doesn't make a feed silent either: the
      host can't be made to go on after that, so the whole refund fails (`is_recoverable` in soroban-env-host 30.0.1, `error.rs:148`).
  - **An owner who opens or closes the trustline** in the seconds between a caller's simulation and its transaction, if the caller
    names only what the simulation touched: a Soroban transaction can't touch anything else, so that attempt fails. Our SDK's `settle`,
    and so our keeper and the page, names what both endings touch (`packages/sdk/src/both-endings.ts`).
  - Not among them: an absurd price (it pays the cap, or nothing), a 60-day note whose storage ran out (it is restored), too small a
    fee (the transaction fails and books nothing).
- **What can keep a claim from paying:** the owner still can't receive USDC, or Circle, who can freeze any USDC balance, froze the
  contract's. The booking stays in both cases.
- **What a writer gets.** Their deposits, plus their part of every premium earned while they were in, minus their part of every payout.
  A premium is earned evenly from the sale to the note's end. `unearned` is the rest of it: it backs the payouts, but is in no share
  price. Test, in random order with four writers: `nobody_gets_more_than_their_part_in_any_order`.
  - In the first notes contract a premium was the writers' at the sale, while its risk stayed with whoever was still in. In a vault of
    1,000 USDC, somebody could deposit 100,000, buy a note with a premium of 2.11 USDC and withdraw, all at once: the note cost them
    0.02, and the other writers carried its payout of up to 300. Fixed in the second contract. The attack is a test:
    `a_large_deposit_for_a_second_does_not_buy_the_premium_back`.
  - **Open: a writer can leave before a note pays.** Shares aren't priced by what the open notes would pay now. A writer who sees that a
    note will pay can withdraw before it settles, up to `free`, and leaves the loss to the others. Between a note's end and its
    settlement that is certain money. Our keeper looks every minute, so it is usually about that long; when it stops, longer. The same
    goes for a note that waits for a refund: its premium counts as earned until it goes back. And somebody who joins shares in the
    outcome of the notes that are open.
  - **Open: the first deposit.** Shares are priced by the USDC the contract holds, so USDC sent to it directly counts for the writers.
    Whoever holds the only few shares of an otherwise empty vault can make a share so dear that the next depositor loses part of
    a deposit to rounding. A deposit that would give no share at all fails. We make the first deposit and leave it in.
- **Premium model.**
  - Realised volatility comes from at most 20 five-minute records (~100 min), which is a noisy
    estimate. The per-market floor (XLM 50%, gold 12%) and the 10% margin are the writers' protection.
  - There is no skew and no rate term, and premiums are floored at 0.01 USDC.
  - A writer can still lose money on a big move. That loss is capped, never unbounded.
- **Thin feeds.** Each of the 27 markets has its own volatility floor (8% for the Canadian dollar up to 60% for
  small coins), because 100 minutes of a quiet feed can say "0%".
- **Open-note cap.** At most 200 notes can be open, which keeps every call small: with 200 open, the dearest one takes 2% of what a
  transaction may (`a_full_vault_still_fits_into_a_transaction`).
  - **Open: the list can be filled cheaply.** The smallest note costs 0.01 USDC, so 200 of them cost 2 USDC, and no other note can be sold
    until they end, up to 60 days later. Notes that are already sold, deposits, withdrawals, settling and refunds go on.
    A higher smallest size wouldn't help: a fair premium comes back in payouts on average, so only a charge above the fair price costs
    anything, and that would make honest small notes too dear.

## Admin powers

| Contract | Admin can |
|---|---|
| Fund | switch wind-down on or off. It cannot move user funds or change parameters. |
| Notes | list or disable markets, and give a market another price feed. It cannot withdraw the vault's USDC, but the feed decides what open notes pay: a false one could send vault money to note owners, up to each note's locked payout, and one without prices would turn payouts into refunds after 7 days. |
| Stock feed | add a ticker or replace a reporter. No call sets or changes a price, but whoever replaces the reporters decides who signs. |
| Desk | add or withdraw inventory. It can't take funds' assets; it only quotes swaps. |
| Blend pool | Blend's usual admin powers (reserve configs with a 7-day timelock once active, status). |

## The app and its server

- **Keys.** The browser wallet is a testnet key in this browser's local storage. Never put a mainnet key there. The
  chat's server holds no wallet; the Anthropic key stays on it and is never sent to the page.
- **Our keeper** (`deploy/keeper`) is an ordinary testnet account without any rights in the contracts. It makes its key at its
  first start, in a file only its container reads. Whoever steals it gets test XLM and the rewards, and nothing of the funds.
- **Extra test XLM.** When a step costs more than the paying account holds, the app or the keeper makes a throwaway
  account, has Friendbot fund it, and merges it into the payer. Above 429 XLM, the most an ordinary transaction can offer,
  a throwaway pays a browser wallet's fee in a fee bump. Its key stays in memory, a wallet gets at most four, counted from the
  ledger, and the code refuses any network but testnet.
- **What a wallet returns** is checked before it is sent: the same transaction, signed by the account the app shows. This was
  tested with our own wallet that speaks Freighter's protocol, not with the Freighter extension.
- **The server** (`packages/keeper/src/server.ts`) listens on 127.0.0.1 unless `MOCHLOS_HOST` says otherwise, serves
  only files inside the built app, sends no CORS headers, limits a request to 64 KB, answers one chat at a time and at
  most `MOCHLOS_AGENT_DAILY` a day.
- **The agent** has read-only tools. `run_keeper` is refused unless the operator starts it with
  `MOCHLOS_AGENT_KEEPER=1`, and even then it can only make calls that anyone may make.

## Not in scope

- Real shares. SPY, QQQ and NVDA are test tokens; splits, dividends and trading halts are not handled. Pyth's and RedStone's stock
  prices need a paid key and are not used.
- There is no mainnet deployment.

## Reporting

Open an issue or contact the author. Don't test against anything but testnet.
