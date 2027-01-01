//! Every ticker has a pool of its own: what happens in one never touches another, and somebody in a pool can cancel what its
//! traders do to them with a position on the same ticker.
extern crate std;
use super::test::*;
use super::*;
use soroban_sdk::symbol_short;

/// One price for SPY and one for NVDA, said by all three reporters.
fn both(w: &W, at: u64, spy: i128, nvda: i128) -> Tick {
    Tick { at, reports: Vec::from_array(&w.env, [0, 1, 2].map(|i| w.report(i, at, &[(SPY, spy), (NVDA, nvda)]))) }
}

/// Opens a position on any ticker, at these prices.
fn on(w: &W, who: &Address, ticker: &Symbol, long: bool, stake: i128, leverage: u32, spy: i128, nvda: i128) -> u64 {
    let id = w.t.open(who, ticker, &long, &stake, &leverage, &0, &false, &0, &0);
    let at = first_tick(w.now());
    w.at(at + 4);
    assert_eq!(w.t.fill(&id, &both(w, at, spy, nvda), &w.keeper), State::Open);
    w.check();
    id
}

fn close(w: &W, id: u64, spy: i128, nvda: i128) {
    w.t.close(&id, &10_000);
    let at = first_tick(w.now());
    w.at(at + 4);
    assert_eq!(w.t.fill(&id, &both(w, at, spy, nvda), &w.keeper), State::Closed);
    w.check();
}

// ------------------------------------------------------------------ apart from each other

/// The most SPY's traders can win, paid out in full, takes three quarters of SPY's pool. NVDA's pool doesn't lose a stroop, and its
/// shares are worth what they were.
#[test]
fn a_loss_in_one_pool_never_touches_another() {
    let w = world();
    w.t.set_market(&Market { largest_bps: 20_000, net_bps: 20_000, ..market_of(SPY) });
    let (a, b) = (w.trader(10_000 * U), w.trader(1_000 * U));
    // somebody is in NVDA's pool, and somebody trades there
    w.t.ask_deposit(&b, &NVDA, &(1_000 * U), &0);
    on(&w, &a, &NVDA, true, 100 * U, 1_000, 700 * D, 180 * D);
    let (spy, nvda) = (w.t.pool(&SPY), w.t.market(&NVDA));
    let id = on(&w, &a, &SPY, true, 1_500 * U, 1_000, 700 * D, 180 * D);
    assert_eq!(w.t.pool(&SPY).locked, 7_500 * U);
    close(&w, id, 7_000 * D, 180 * D);
    let after = w.t.pool(&SPY);
    assert!(spy.usdc - after.usdc > 7_400 * U && after.usdc > 0, "{after:?}");
    assert_eq!(w.t.market(&NVDA), nvda);
    // who leaves NVDA's pool gets what it is worth at NVDA's price, though SPY has none at all
    w.at(w.now() + LP_WAIT);
    w.t.ask_withdraw(&b, &NVDA, &(1_000 * U), &0);
    let at = first_tick(w.now());
    w.at(at);
    w.env.set_auths(&[]);
    let only = Tick { at, reports: Vec::from_array(&w.env, [0, 1, 2].map(|i| w.report(i, at, &[(NVDA, 180 * D)]))) };
    let got = w.t.settle_ask(&b, &NVDA, &Some(only));
    assert_eq!(got, about(floor(floor(1_000 * U, nvda.2.usdc, nvda.2.shares), 9_990, 10_000), got));
    w.check();
}

/// A pool that is down to almost nothing takes no more positions. The one beside it goes on.
#[test]
fn an_empty_pool_stops_only_its_own_ticker() {
    let w = world();
    let a = w.trader(1_000 * U);
    w.at(T0 + LP_WAIT);
    w.t.ask_withdraw(&w.lp, &SPY, &(9_999 * U), &0);
    assert!(w.t.pool(&SPY).usdc < 12 * U);
    refused!(w.t.try_open(&a, &SPY, &true, &(100 * U), &1_000, &0, &false, &0, &0), Error::Full);
    on(&w, &a, &NVDA, true, 100 * U, 1_000, 700 * D, 180 * D);
    // and a ticker that was only just listed has none yet
    let gold = symbol_short!("GOLD");
    refused!(w.t.try_pool(&gold), Error::UnknownMarket);
    refused!(w.t.try_ask_deposit(&a, &gold, &(20 * U), &0), Error::UnknownMarket);
    w.t.set_market(&market_of(gold.clone()));
    assert_eq!(w.t.pool(&gold), Pool::default());
    refused!(w.t.try_open(&a, &gold, &true, &U, &200, &0, &false, &0, &0), Error::Full);
    // listing it again, with other limits, leaves its pool alone
    w.t.ask_deposit(&a, &gold, &(20 * U), &0);
    w.t.set_market(&Market { max_leverage: 500, ..market_of(gold.clone()) });
    assert_eq!(w.t.pool(&gold).usdc, 20 * U);
    w.check();
}

/// The same person in two pools: two requests at a time, an hour each, and shares that have nothing to do with each other.
#[test]
fn money_goes_into_one_pool_and_comes_out_of_that_one() {
    let w = world();
    let (a, b) = (w.trader(1_000 * U), w.trader(3_000 * U));
    assert!(w.t.mine(&b).is_empty());
    on(&w, &a, &SPY, true, 100 * U, 1_000, 700 * D, 180 * D);
    // nothing is open on NVDA: that one is done at once. SPY's waits for its tick
    let nvda = w.t.pool(&NVDA);
    assert_eq!(w.t.ask_deposit(&b, &SPY, &(1_000 * U), &0), 0);
    assert_eq!(w.t.ask_deposit(&b, &NVDA, &(2_000 * U), &0), 2_000 * U);
    assert_eq!(w.t.pool(&NVDA), Pool { usdc: nvda.usdc + 2_000 * U, shares: nvda.shares + 2_000 * U, ..nvda });
    assert_eq!((w.t.pool(&SPY).waiting, w.t.lp(&b, &SPY).shares), (1_000 * U, 0));
    let mine = w.t.mine(&b);
    let (spy, nvda) = (mine.get(0).unwrap(), mine.get(1).unwrap());
    assert_eq!((mine.len(), spy.0, nvda.0), (2, SPY, NVDA));
    assert_eq!((spy.2.unwrap().usdc, nvda.1.shares, nvda.2), (1_000 * U, 2_000 * U, None));
    refused!(w.t.try_ask_deposit(&b, &SPY, &(10 * U), &0), Error::AskedAlready);
    refused!(w.t.try_settle_ask(&b, &NVDA, &None), Error::NotAsked);

    w.at(w.now() + 600);
    let got = w.settled_late(&b);
    assert_eq!((got, w.usdc.balance(&b)), (0, 1_000 * U));
    w.t.ask_deposit(&b, &SPY, &(1_000 * U), &0);
    assert!(w.settled(&b, 700 * D) > 990 * U);
    // NVDA's hour is over before SPY's
    w.at(w.t.lp(&b, &NVDA).since + LP_WAIT);
    refused!(w.t.try_ask_withdraw(&b, &SPY, &U, &0), Error::LpWait);
    let spy = w.t.pool(&SPY);
    // shares of one pool buy nothing of the other
    refused!(w.t.try_ask_withdraw(&b, &NVDA, &(2_000 * U + 1), &0), Error::BadAmount);
    assert_eq!(w.t.ask_withdraw(&b, &NVDA, &(2_000 * U), &0), 1_998 * U);
    assert_eq!((w.t.pool(&SPY), w.t.lp(&b, &NVDA).shares), (spy, 0));
    assert_eq!(w.t.mine(&b).len(), 1);
    w.check();
}

/// Money that is locked for wins on one ticker holds nobody in another one's pool.
#[test]
fn what_one_pool_has_locked_holds_nobody_in_another() {
    let w = world();
    let a = w.trader(10_000 * U);
    w.t.set_market(&Market { largest_bps: 20_000, net_bps: 20_000, ..market_of(SPY) });
    on(&w, &a, &SPY, true, 1_500 * U, 1_000, 700 * D, 180 * D);
    w.at(w.now() + LP_WAIT);
    // 7,500 of SPY's 10,000 are locked
    w.t.ask_withdraw(&w.lp, &SPY, &(5_000 * U), &0);
    assert_eq!(w.settled(&w.lp, 700 * D), 0);
    assert_eq!(w.t.lp(&w.lp, &SPY).shares, 9_999 * U);
    assert!(w.t.ask_withdraw(&w.lp, &NVDA, &(9_999 * U), &0) > 9_980 * U);
    w.check();
}

/// The three limits are shares of the pool, but of no more than `counted`: a pool that anybody can make larger doesn't let in
/// more than the admin said the market bears.
#[test]
fn a_pool_counts_up_to_its_limit_and_no_further() {
    let w = world();
    let a = w.trader(10_000 * U);
    // half of 10,000 is the largest, in a pool of any size
    w.t.set_market(&Market { counted: 10_000 * U, ..market_of(SPY) });
    w.mint(&w.lp, 90_000 * U);
    w.put(&w.lp, 90_000 * U);
    refused!(w.t.try_open(&a, &SPY, &true, &(501 * U), &1_000, &0, &false, &0, &0), Error::Full);
    w.opened(&a, true, 500 * U, 1_000, 700 * D);
    w.opened(&a, true, 500 * U, 1_000, 700 * D);
    // longs minus shorts: 10,000
    refused!(w.t.try_open(&a, &SPY, &true, &U, &1_000, &0, &false, &0, &0), Error::Full);
    // a smaller pool counts as what it is
    w.t.set_market(&Market { counted: 1_000_000 * U, ..market_of(NVDA) });
    refused!(w.t.try_open(&a, &NVDA, &true, &(501 * U), &1_000, &0, &false, &0, &0), Error::Full);
    w.t.open(&a, &NVDA, &true, &(500 * U), &1_000, &0, &false, &0, &0);
    w.check();
}

/// What a pool says it earned is every fee that was paid on its ticker, less what those got who brought the ticks.
#[test]
fn a_pool_counts_its_own_fees() {
    let w = world();
    let a = w.trader(1_000 * U);
    let (x, y) = (on(&w, &a, &SPY, true, 100 * U, 1_000, 700 * D, 180 * D), on(&w, &a, &NVDA, false, 100 * U, 2_000, 700 * D, 180 * D));
    assert_eq!((w.t.pool(&SPY).fees, w.t.pool(&NVDA).fees), (U / 2 - REWARD, U - REWARD));
    w.at(w.now() + 7_200);
    close(&w, x, 700 * D, 180 * D);
    assert_eq!(w.t.pool(&SPY).fees, w.t.position(&x).fees - 2 * REWARD);
    // nothing else came in, but for a stroop of rounding
    assert!((0..=1).contains(&(w.t.pool(&SPY).usdc - 10_000 * U - w.t.pool(&SPY).fees)));
    // a stake that is lost pays no fee any more, and none is counted. What the pool won isn't a fee either
    let before = w.t.position(&y).fees;
    let (one, two) = ((w.now() / 10 + 1) * 10, (w.now() / 10 + 2) * 10);
    w.at(two + 1);
    w.t.liquidate(&y, &both(&w, one, 700 * D, 270 * D), &both(&w, two, 700 * D, 270 * D), &w.keeper);
    assert_eq!((w.t.position(&y).fees, w.t.pool(&NVDA).fees), (before, before - 2 * REWARD));
    w.check();
}

// ------------------------------------------------------------------ the hedge

/// How many units somebody has to buy (or sell, below 0) so that the price no longer matters to them. With a part `f` of the pool
/// they are short a part `f` of what its traders are long. Their own position is one of the pool's too, so it takes more: of
/// `x` bought they are the other side of `f x` themselves. `own` is what they have open already.
fn hedge(w: &W, lp: &Address, own: i128) -> i128 {
    let (_, b, pool) = w.t.market(&SPY);
    let mine = w.t.lp(lp, &SPY).shares;
    let net = b.long.units - b.short.units;
    (mine * net - own * pool.shares) / (pool.shares - mine)
}

/// Somebody who has `part` of SPY's pool, with everything of theirs in it, and the traders' net is against them. What they have in
/// the end when the price moves and everybody closes, with a hedge or without one.
fn in_the_end(part: i128, traders_long: bool, hedged: bool, price: i128) -> (i128, i128) {
    let w = world();
    let (a, b) = (w.trader(10_000 * U), w.trader(40_000 * U));
    // of a pool with 10,000 of somebody else
    let mine = 10_000 * U * part / (100 - part);
    w.put(&b, mine);
    let other = w.opened(&a, !traders_long, 50 * U, 400, 700 * D);
    let net = w.opened(&a, traders_long, 500 * U, 1_000, 700 * D);
    let start = w.usdc.balance(&b) + mine;
    let mut own = None;
    if hedged {
        let x = hedge(&w, &b, 0);
        assert_eq!(x > 0, traders_long);
        // at 5x, as the page does it
        let id = w.opened(&b, x > 0, x.abs() * 700 * D / SCALE / 5, 500, 700 * D);
        let p = w.t.position(&id);
        // nothing is left to hedge, to a thousandth
        assert!(hedge(&w, &b, if p.long { p.units } else { -p.units }).abs() < x.abs() / 1_000);
        own = Some(id);
    }
    w.at(w.now() + LP_WAIT);
    for id in [Some(net), Some(other), own].into_iter().flatten() {
        w.closed(id, price);
    }
    let fees = own.map_or(0, |id| w.t.position(&id).fees);
    w.t.ask_withdraw(&b, &SPY, &w.t.lp(&b, &SPY).shares, &0);
    w.check();
    (w.usdc.balance(&b) - start, fees + mine / 1_000)
}

/// Up 6%, down 6% or not at all. Without the hedge the provider wins or loses their part of it. With it the result is the same
/// everywhere, but for the 0.1% that stays in the pool when they leave, which is 0.1% of a little more or less, and no worse than the
/// fees they paid.
#[test]
fn a_hedge_cancels_the_exposure_whichever_way_the_price_goes() {
    for (part, long) in [(10, true), (50, true), (50, false), (70, false)] {
        let end = |hedged: bool| [658, 700, 742].map(|p| in_the_end(part, long, hedged, p * D));
        let (without, with) = (end(false), end(true));
        // 4,800 net, 6%, and their part of it
        let exposed = 288 * U * part / 100;
        let (low, high) = (without.iter().map(|x| x.0).min().unwrap(), without.iter().map(|x| x.0).max().unwrap());
        assert!(high - low > exposed * 2 * 98 / 100, "{part}: {low} {high}");
        let (low, high) = (with.iter().map(|x| x.0).min().unwrap(), with.iter().map(|x| x.0).max().unwrap());
        // their part of the pool moves by as much as the hedge does, and that is more than before: the hedge is in it
        let in_the_pool = exposed * 100 / (100 - part);
        assert!(high - low < in_the_pool * 2 / 1_000 + U / 100, "{part}: {low} {high}");
        for (got, fees) in with {
            assert!(got > -fees && got < fees, "{part}: {got} {fees}");
        }
    }
}

/// A trader closes and the hedge is too large. What there is to do now brings it back to nothing, by closing a part of it.
#[test]
fn a_hedge_follows_what_is_open() {
    let w = world();
    let (a, b) = (w.trader(10_000 * U), w.trader(40_000 * U));
    w.put(&b, 10_000 * U);
    let (one, two) = (w.opened(&a, true, 200 * U, 1_000, 700 * D), w.opened(&a, true, 300 * U, 1_000, 700 * D));
    let x = hedge(&w, &b, 0);
    let id = w.opened(&b, true, x * 700 * D / SCALE / 5, 500, 700 * D);
    w.closed(two, 700 * D);
    let own = w.t.position(&id).units;
    let less = hedge(&w, &b, own);
    // three fifths of it are too much
    assert!(less < 0 && (less * 10_000 / own + 6_000).abs() < 10, "{less} {own}");
    w.t.close(&id, &((-less * 10_000 / own) as u32));
    assert_eq!(w.fill(id, 700 * D), State::Open);
    assert!(hedge(&w, &b, w.t.position(&id).units).abs() < own / 1_000);
    w.closed(one, 700 * D);
}
