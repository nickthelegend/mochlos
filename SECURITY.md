# Security notes

Mochlos is hackathon software on Stellar testnet. It is not audited. The main risks, and what the
contracts do about each:

## The stock prices are ours

Trade has five reporters of ours and [a section of its own](#trade-up-to-20x). This one is about the feed of the 3x tokens and the notes.

**SPYx, the tokenized S&P 500 ETF: median of Kraken, Gate and Raydium. We run the three reporters. On mainnet: Pyth Pro.** The same
for QQQ, NVDA, AAPL, TSLA and GLD. [How the feed works](docs/STOCK-PRICES.md) and [how to check the three reporters](docs/PRICES.md).

Run `pnpm check:prices` to verify the five signatures of a tick against Trade’s keys on testnet and compare the tick and
stock feed with Yahoo Finance. The [page](https://mochlos-stellar.vercel.app/prices) gets outside prices through
our server. The command asks Yahoo directly. A gap can expose a wrong price, but the check cannot stop a trade
or prove that the reporters told the truth.

- **Whoever controls our server controls these prices.** All three reporters' keys are on it, and our admin key can replace a reporter.
  The feed's rules stop a broken or wrong exchange, not us. A real deployment needs independent operators, or Pyth Pro.
- **One wrong exchange** can't store a price alone: a price needs two fresh reports within 1% of each other. Next to one honest report
  it can move the price by 0.5% at most.
- **Two wrong ones together** can store a wrong price, up to 15% further with every five-minute slot.
- **Share counts.** [The reporter guard](docs/SPLITS.md) depends on a common Solana mint read. A mismatch can halt signatures. Old signatures remain valid until expiry. At a move of at least 40%, resumption needs 30 agreeing observations. A sustained common error can still pass.
- **Thin nights.** The tokenized shares trade while New York is closed, with fewer traders. They can drift from the last close and jump
  on Monday morning, and the funds go along.
- **No price, no action.** Without two reports that agree there is no new price. With a price over ten minutes old, stock funds refuse buys, redemptions, rebalancing and emergency action, while Blend goes on with the last price for up to 24 hours. A fund can't be levelled in that time.

<a id="try-to-cheat"></a>

## How trades are checked

The Trade contract checks every price, signature and limit itself. [/checks](https://mochlos-stellar.vercel.app/checks) and `pnpm check:trades` send it seven calls it has to refuse, from an account made for it
and with no key of ours. An app asks first and never sends a call that would fail. Here it is sent anyway, so that the refusal
stands in a ledger. These are from Jan 1 2027:

| What is sent | What the contract answers | On testnet | Contract test |
|---|---|---|---|
| Liquidate on signed prices from five minutes ago | `NotFresh` (15) | [`06b6e056`](https://stellar.expert/explorer/testnet/tx/06b6e056dda0fd0c63198baa3ef93d45587b8128bdf7068d5081ba78066101d0) | `the_two_ticks_lie_close_together_and_are_new` |
| Liquidate on prices only one reporter signed | `NoPrice` (19) | [`abf75d11`](https://stellar.expert/explorer/testnet/tx/abf75d11d59bfcac6ca7a0bfc6836b9f16be0abbf90d1be00ead32fa49c8b900) | `no_two_that_agree_is_no_price` |
| Liquidate on a made-up crash in the reporters' names | the signature check fails | [`f656ca0f`](https://stellar.expert/explorer/testnet/tx/f656ca0f8fcf2f571745d6f0fb537f969b2cd69561b703484e4e6860cf8f2714) | `refuses_words_that_no_reporter_signed` |
| Claim a ten-for-one split with a stranger’s signature | `Crypto, InvalidInput` | [`f3ea7515`](https://stellar.expert/explorer/testnet/tx/f3ea75150e8cdaebc75911a92b33376b14bd6b5769ca9e7e32f2cffc339c1032) | `refuses_words_that_no_reporter_signed` |
| Liquidate a healthy position on today's prices | `NotReached` (20) | [`da345c49`](https://stellar.expert/explorer/testnet/tx/da345c49763f82d462b58820ea859dca1f4c0779f2b90a8db1bdc553d4b7d849) | `liquidation_takes_two_ticks_and_gives_back_what_is_left` |
| Close somebody else's position | the owner's signature is missing | [`c99bfd1e`](https://stellar.expert/explorer/testnet/tx/c99bfd1e55ea2c81f3b121df8828015323e6f9c15068e2f12ef55f4743b90bde) | `only_the_owner_touches_a_position_and_only_the_admin_the_limits` |
| SPY at 100x | `BadLeverage` (4) | [`128341a9`](https://stellar.expert/explorer/testnet/tx/128341a91f5276b770c1e8cee11ae132ea09aa2463ded34e259442bcd26ed3f9) | `refuses_orders_that_cant_be` |

The page shows the error the ledger names, never one it expects, and if a call went through it would say so. It goes for the open
position that is furthest from its line. So that there is one, we opened #6, a 2x long on SPY with 20 test USDC
([`63ec5f6e`](https://stellar.expert/explorer/testnet/tx/63ec5f6eff9f12d9694dbca1afcabd69ea353913e0eb1958dc144bb525f124ea), `pnpm check:trades --target`); its key is kept nowhere, so nobody can close it any more.

**What none of this stops is us.** Whoever holds two of the reporters' keys can sign any price, and all five are ours: the next section.

<a id="trade-up-to-20x"></a>

## Trade, up to 50x

- **Three contracts.** The page trades in the one with [a pool for each market](docs/HOW.md#pools), 40 markets up to 50x. The one with a single pool for the same 40 markets still runs for what is open in it. What follows is true of both; where it gives shares of the pool,
  they are the single pool's, and the last points say what is different with 40 pools. The first one, six markets up to 20x, still runs with its
  own pool and three reporters. It differs in three points: all of the pool may be locked, a take profit on the wrong side pays up to 1% less than the tick, and its reporters come from the stock feed.
- **Whoever has our server decides the price.** Five reporters sign a price every ten seconds, and all five keys are on our
  server. With two of them somebody could open, close and liquidate at any price. Pyth Pro is not connected.
- **Our admin key alone can't.** The contract keeps the five keys itself. When the admin of the [list of reporters](contracts/reporters/src/lib.rs) replaces one, that has to be
  announced here first (`announce`, anybody can), and the new key counts a day later at the earliest (`change_keys`), only if the
  feed still names it then. `keys` shows what is announced and from when. Everybody can close before that as long as the old
  reporters still sign. Around such a change our reporters therefore have to sign with both sets of keys: with the old ones until
  `change_keys`, with the new ones after it.
- **Exactly one instance of the reporters may run.** Two would sign two slightly different prices for the same tick, and whoever
  brings a tick could choose.
- **Chart history is for display.** The ticks server keeps up to 2,160 medians per ticker, and a copy on disk once a minute. The history response
  itself is unsigned. It guides the ETF choice and draws the short candles. Orders still require signed reports. The page
  hides quotes at 30 seconds and never treats chart history as a fresh quote.
- **Reloading Play.** The browser stores the ETF, leverage and an expiry under the wallet and contract addresses while a
  submission is pending. This reminder delays another Long while the page checks the wallet. It grants no authority and
  cannot submit an order. A manual $10 ETF market long can match the same search.
- **What the admin can do:** set the limits for new orders and stop new positions. Orders that still wait then go back in full.
  Tolerance and spread are written into an order when it is sent, and an order that no longer fits the limits goes back in full too.
  A change never touches an open position: its size, its line, its fees and what it can win stay as they were
  (`the_admin_changes_new_positions_and_no_open_one`). No call closes a position, holds up a close or moves anybody's money. The
  pool's value never depends on a setting: it always takes prices up to 1% apart.
- **A trader loses the stake at most.** If the price jumps past a position's line between two ticks, the rest of that loss is the
  pool's. Liquidation needs two qualifying ticks 10–60 seconds apart. Each must leave at most 0.5% of position size after
  fees. Settlement uses the better price and charges holding costs through the later tick. At 50x that returns $0–$25 per
  $100 staked, at 20x $0–$10. Every other winner is still paid in full, because the most a position can win is locked before it opens.
- **50x is short.** The line is about 1.4% from the opening price, and opening and closing cost 5% of the stake. When the price jumps by more than about 1.9%
  between two ticks, the stake doesn't cover the loss. Whoever holds the other side is still paid in full, and the pool pays the rest: with 1,000 USDC at 50x each way and a jump of 5% that is about 1,500. So only the three calmest markets have 50x, and one position
  there can be a fifth of the pool at the most. [How each market's maximum was chosen](docs/MARKETS.md).
- **Long and short before a gap.** One person can hold both at 20x: when the price jumps by 8%, one side loses its stake (5% of its
  size), the other wins 8%, and the pool pays the difference. The limits per ticker keep that small. All positions of a ticker are at
  most `total` when one opens, and longs minus shorts at most `net` (shares of the pool). When one side has closed, the other can be
  as large as half of `total` + `net`. So an 8% jump costs the pool at most 4% of `total` + `net`, with no loser on the other side.
- **All 40 at once.** ETFs and stocks often fall together, and the limits of all markets add up to more than the pool. What stops the sum is the lock: every open position's largest win
  is set aside, and together they are at most three quarters of the pool when one opens. So a crash on all markets can cost whoever put money in up to three quarters of it.
- **Pool requests.** Deposits and withdrawals settle at the next eligible tick after the
  ledger that took them, like orders, with a least amount below which everything goes back. Shares stay for an hour after a deposit,
  and 0.1% stays when they leave.
  - Their value comes from sums over all open positions. A position that jumped past its stake counts a little too well for the
    pool until it is closed.
  - Without a price a deposit goes back. For a withdrawal whatever has no price counts as if it had won the most it can. That is the
    lowest value there is, so only its owner can take it, with their own signature. They can also ask again. So nobody is locked
    in, and nobody else can choose that value for them by coming late or by leaving reports out.
  - One open position on a ticker without a price is enough for that, however small it is: all deposits go back, and every withdrawal
    waits for its owner's signature, until the ticker has a price again or the position is gone.
  - Money that open positions could win stays. No position opens when more than three quarters of the pool would be locked. The pool can shrink after that.
    [The contract](contracts/trade/src/lib.rs#L710) checks that it can cover existing locks and the new win.
- **A pool for each market.** The contract the page uses has the same rules, reporters and admin powers as the one with a single pool. Every stake, lock, share and fee is kept per market, and a position can only be paid from
  its own market's pool: a crash on all markets can cost each pool up to three quarters, and a market without a price holds up only its own. All of it still lies in one contract, so a mistake in its code could reach every pool. Its limits allow more against a smaller pool: one position up to half of it, longs minus shorts up to all of it.
  So a jump costs more of one pool: with 100% net and 200% in all, 8% between two ticks costs at most 12% of it, if the losing side has nothing left to pay with. The admin can change limits for new positions, as before.
- **The hedge is a normal position** of whoever presses it, with its own stake and its own liquidation. The contract doesn't know that it is one, and nothing adjusts it.
- **No keeper awake.** An order can only open at one tick, but somebody has to bring that tick. If nobody does, its owner sees the
  price first and can choose not to, and gets the stake back. The same goes for requests to the pool, and for whoever has two
  orders waiting of which only one still fits: they can fill the better one first. A keeper takes these choices away. Ours looks at
  every tick, does liquidations and closes first and large orders before small ones, and anybody can run one.
- **A keeper that gets no answer.** When testnet doesn't say what became of a transaction, our keepers look at the contract again and may
  send a new one for the same job. The contract does each job once, so nothing is paid out twice. It can cost the keeper a second network fee.
- **Orders in the same ledger.** Positions have running numbers, and a transaction names in advance what it writes. So an order also
  names the next 15 numbers. When more than 15 orders of others get in between its simulation and its ledger, it fails and has to be
  signed again. Somebody who sends that many small orders into every ledger can keep others from opening. They can't keep anybody in:
  closes, stops, liquidations, cancels and requests to the pool don't depend on a running number. Numbers per owner in the contract
  would end this.
- **Two prices instead of three.** Where only two exchanges have a price, everybody gets the one that is worse for them: when they
  open, when they close, and in the pool. So whoever pushes one thin book gains nothing with it. It costs at most the tolerance.
  15 seconds after a tick two reports are enough, so that a dead reporter stops nobody. Whoever brings only two of three from then on
  gets everybody the worse price, never a better one. Leaving one out never helps a trader, but somebody else could do it to
  another trader's close when no keeper filled it for 15 seconds. The effect grows with leverage. The [configured tolerance](packages/sdk/src/markets.ts) is 0.25%.
  At that setting 700 and 698 alone are too far apart to close. The following example assumes a wider 0.30% tolerance. At 20x that can cost 6% of the stake, rising to 20% at the 1% tolerance after ten minutes, and at 50x 15% and 50%.
  A 100 USDC long at 20x with nothing won or lost pays 98.00 with all three reports. When the one left out was one of two that said 700 and the third said 698, it is
  92.28. After ten minutes, with 693.50 as the third, it is 97.98 and 79.41.
- **The exchanges are thin, and whoever has a few thousand dollars can push them.** In the night to Dec 25 2026 it took about 1,200
  USDC to move Raydium's GLD pool by 0.1%, and 2,400 to 2,600 for 0.2%. Selling again brings that back, less about 0.2% in fees.
  - **One pushed:** as long as the other two agree, our price stays between them. Where only two count, everybody gets the worse one. A
    trader wins nothing with that, but others pay up to 0.25% more to the pool for opening and closing, 5% of the stake at 20x and 12.5% at 50x.
  - **One pushed so far that no two agree:** there is no price for as long as that lasts. Nothing opens, stops and liquidations don't
    run, and closes wait, after ten minutes for prices up to 1% apart. So somebody can hold off their own liquidation. For GLD
    about 3,000 to 3,400 USDC were enough that night, because Gate's price didn't count in nine of ten ticks.
  - **Two pushed together are the price,** and no rule in the contract can tell. It is easiest for GLD, where Gate's book was nearly
    empty at night: 0.5% took up to 7,300 USDC, of which about $15 went in fees, and could have won $120 each time at our limits.
    Here that would be real money spent to win test USDC. With real money in the pool these exchanges are not enough: Pyth Pro.
- **Stop loss and take profit.** Whoever brings the tick can choose among those of the last 30 seconds that reached the level, so a stop
  can fill at any of them. Our keeper takes the first. A take profit pays its own price, and at most 0.25% less than the tick when it was
  set on the wrong side.
- **A close can require retries.** Without a price it waits, and it is asked for again about 40 seconds after a tick that all three signed
  without a price. After ten minutes it takes prices up to 1% apart. When nobody brings a price for a request made after seven days,
  someone can call `refund` to return the remaining stake for the requested share without profit or loss. That shows that nobody brought one, not that there was none.

## Oracle staleness

- Funds, desks and new note sales use `lastprice` from Reflector or the stock feed. They refuse prices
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
  expiry. The stock feed keeps exact slots for two days. If the exact slot is missing, [settlement](contracts/notes/src/lib.rs#L681)
  looks for the earliest qualifying price in up to 20 recent records, then tries `lastprice`.
  - A delay can change the payout when the expiry price is unavailable.
  - `settle` pays its caller nothing, so nobody hurries. On Dec 23 2026 three notes were up to 12 hours overdue. Since that
    evening our own keeper looks every minute. When it stops, notes wait again.
  - The fallback gives timing optionality only to whoever calls `settle`, and anyone can call it.
- **Old strike on short notes. Open, not fixed.** A note's strike is the feed's last recorded price, which can be minutes
  old. Somebody who watches a faster price can buy a note that has already moved their way. For 10-minute BTC notes, an
  outside check of 25 hours to Dec 23 2026 found that in 107 of 299 five-minute slots BTC had passed the note's break-even
  by minute 4. The vault loses that money, never more than the note's locked payout. A possible contract change would set the strike
  from a price recorded after purchase. This is still open.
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
| Trade, both with 40 markets | list tickers, set the limits for new orders, and stop new positions. It can't close, block or change an open position, or move the pool's money. |
| Desk | add or withdraw inventory. It can't take funds' assets; it only quotes swaps. |
| Blend pool | Blend's usual admin powers (reserve configs with a 7-day timelock once active, status). |

## The app and its server

- **Keys.** The browser wallet is a testnet key in this browser's local storage. Never put a mainnet key there. The
  chat's server holds no wallet; the Anthropic key stays on it and is never sent to the page.
- **Our keeper** (`deploy/keeper`) is an ordinary testnet account without any rights in the contracts. It makes its key at its
  first start, in a file only its container reads. Whoever gets hold of it has test XLM and the rewards, and nothing of the funds.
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

- Real shares. SPY, QQQ and NVDA are test tokens. Reporters adjust prices for share counts. There are no cash distributions or trading-halt protections. Pyth's and RedStone's stock
  prices need a paid key and are not used.
- There is no mainnet deployment.

## Reporting

Open an issue or contact the author. Don't test against anything but testnet.
