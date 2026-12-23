//! The stock funds: 3x SPY, 3x QQQ, 3x NVDA and -2x QQQ in a Blend pool of their own. The dollar comes from one feed and the
//! stocks from another, as on testnet (Reflector and our stock feed), so a silent stock feed stops only what needs it.
extern crate std;
use crate::test::testworld::*;
use super::*;
use mochlos_common::testfeed::{TestFeed, TestFeedClient};
use mochlos_desk::{Desk, DeskClient};
use mochlos_oracle_adapter::{OracleAdapter, Source};
use soroban_sdk::{symbol_short, testutils::Address as _, vec, Address, String, Symbol};

const CENT: i128 = USD_P / 100;
const SPY_P: i128 = 73_200 * CENT;
const QQQ_P: i128 = 65_800 * CENT;
const NVDA_P: i128 = 13_926 * CENT;

struct Stocks {
    c: Chain,
    stocks: TestFeedClient<'static>,
    dollar: TestFeedClient<'static>,
    pool: blend::Client<'static>,
    spy: FundClient<'static>,
    qqq: FundClient<'static>,
    nvda: FundClient<'static>,
    qqq_short: FundClient<'static>,
}

fn near(a: i128, b: i128, tol: i128) -> bool {
    (a - b).abs() <= tol
}

fn stocks() -> Stocks {
    let c = chain();
    let (env, admin, usdc) = (c.env.clone(), c.admin.clone(), c.usdc.clone());
    let listed = [("SPY", SPY_P, token(&env, &admin)), ("QQQ", QQQ_P, token(&env, &admin)), ("NVDA", NVDA_P, token(&env, &admin))];
    let dollar = TestFeedClient::new(&env, &env.register(TestFeed, ()));
    dollar.set(&symbol_short!("USDC"), &USD_P);
    let stocks = TestFeedClient::new(&env, &env.register(TestFeed, ()));
    let mut sources = vec![&env, Source { token: usdc.clone(), feed: dollar.address.clone(), symbol: symbol_short!("USDC") }];
    for (name, price, t) in listed.iter() {
        stocks.set(&Symbol::new(&env, name), price);
        sources.push_back(Source { token: t.clone(), feed: stocks.address.clone(), symbol: Symbol::new(&env, name) });
    }
    let oracle = env.register(OracleAdapter, (sources,));
    let [(_, _, spy), (_, _, qqq), (_, _, nvda)] = listed.clone();
    let s = (8_000_000, 8_500_000);
    let pool = c.pool(&oracle, &[(&usdc, 9_500_000, 10_000_000), (&spy, s.0, s.1), (&qqq, s.0, s.1), (&nvda, s.0, s.1)]);
    let desk = DeskClient::new(&env, &env.register(Desk, (admin.clone(), oracle.clone(), 10u32, 600u64)));
    for (t, n) in [(&usdc, 400_000 * U), (&spy, 1_000 * U), (&qqq, 1_000 * U), (&nvda, 5_000 * U)] {
        mint(&env, t, &admin, 2 * n);
        pool.submit(&admin, &admin, &admin, &vec![&env, blend::Request { address: t.clone(), amount: n, request_type: 0 }]);
        desk.add_token(t);
        desk.deposit(t, &n);
    }
    let fund = |stock: &Address, long: bool, symbol: &str| {
        let config = Config {
            admin: admin.clone(),
            pool: pool.address.clone(),
            desk: desk.address.clone(),
            oracle: oracle.clone(),
            usdc: usdc.clone(),
            collateral: if long { stock.clone() } else { usdc.clone() },
            debt: if long { usdc.clone() } else { stock.clone() },
            long,
            target: if long { 30_000_000 } else { 20_000_000 },
            band_lo: if long { 28_500_000 } else { 19_000_000 },
            band_hi: if long { 31_500_000 } else { 21_000_000 },
            ripcord: if long { 36_000_000 } else { 24_000_000 },
            bounty_bps: 10,
            crank_bps: 20,
            period: 86_400,
            min_drift_bps: 50,
            max_age: 600,
            name: String::from_str(&env, symbol),
            symbol: String::from_str(&env, symbol),
        };
        FundClient::new(&env, &env.register(Fund, (config,)))
    };
    let (a, b, d, e) = (fund(&spy, true, "SPY3L"), fund(&qqq, true, "QQQ3L"), fund(&nvda, true, "NVDA3L"), fund(&qqq, false, "QQQ2S"));
    Stocks { c, stocks, dollar, pool, spy: a, qqq: b, nvda: d, qqq_short: e }
}

impl Stocks {
    fn user(&self, usdc: i128) -> Address {
        let u = Address::generate(&self.c.env);
        mint(&self.c.env, &self.c.usdc, &u, usdc);
        u
    }
    /// New prices in percent of the first ones, ten minutes later.
    fn later(&self, spy: i128, qqq: i128, nvda: i128) {
        self.after(600, spy, qqq, nvda);
    }
    fn after(&self, seconds: u64, spy: i128, qqq: i128, nvda: i128) {
        let env = &self.c.env;
        use soroban_sdk::testutils::Ledger;
        env.ledger().set_timestamp(env.ledger().timestamp() + seconds);
        env.ledger().set_sequence_number(env.ledger().sequence() + seconds as u32 / 5);
        self.dollar.set(&symbol_short!("USDC"), &USD_P);
        for (s, p) in [("SPY", SPY_P * spy), ("QQQ", QQQ_P * qqq), ("NVDA", NVDA_P * nvda)] {
            self.stocks.set(&Symbol::new(env, s), &(p / 100));
        }
    }
}

#[test]
fn every_stock_fund_opens_at_its_target_and_moves_with_its_stock() {
    let w = stocks();
    let me = w.user(4_000 * U);
    let funds = [(&w.spy, 300), (&w.qqq, 300), (&w.nvda, 300), (&w.qqq_short, -200)];
    for (f, times) in funds {
        f.mint(&me, &(1_000 * U), &0);
        let l = f.snapshot().leverage;
        assert!(near(l, times * U / 100, 100_000), "leverage {l}");
    }
    let before = funds.map(|(f, _)| f.snapshot().nav);
    w.later(101, 101, 101);
    for ((f, times), n0) in funds.iter().zip(before) {
        let moved = (f.snapshot().nav - n0) * 10_000 / n0;
        assert!(near(moved, *times, 5), "moved {moved} bps, not {times}");
    }
}

#[test]
fn anyone_puts_a_stock_fund_back_and_is_paid() {
    let w = stocks();
    let me = w.user(2_000 * U);
    w.spy.mint(&me, &(1_000 * U), &0);
    w.qqq_short.mint(&me, &(1_000 * U), &0);
    let keeper = Address::generate(&w.c.env);
    w.later(97, 104, 100);
    for (f, target) in [(&w.spy, 30_000_000), (&w.qqq_short, -20_000_000)] {
        let had = soroban_sdk::token::TokenClient::new(&w.c.env, &w.c.usdc).balance(&keeper);
        let due = f.crank().bounty;
        assert!(due > 0);
        assert!(near(f.rebalance(&keeper), target, 30_000));
        let paid = soroban_sdk::token::TokenClient::new(&w.c.env, &w.c.usdc).balance(&keeper) - had;
        assert!(near(paid, due, 2), "paid {paid}, said {due}");
    }
}

/// Inside its band a stock fund is levelled once a day, as leveraged ETFs are, and not after every small move.
#[test]
fn inside_its_band_it_is_levelled_once_a_day() {
    let w = stocks();
    let me = w.user(1_000 * U);
    w.spy.mint(&me, &(1_000 * U), &0);
    let keeper = Address::generate(&w.c.env);
    w.later(101, 100, 100);
    assert!(w.spy.snapshot().leverage < 29_600_000);
    assert!(w.spy.try_rebalance(&keeper).is_err());
    w.after(86_400, 101, 100, 100);
    assert!(near(w.spy.rebalance(&keeper), 30_000_000, 30_000));
    w.later(102, 100, 100);
    assert!(w.spy.try_rebalance(&keeper).is_err());
}

/// A stock can open 8% lower than it closed. The emergency brings the fund back; 17% at once is past Blend's line.
#[test]
fn a_gap_at_the_open_is_caught_down_to_blends_line() {
    let w = stocks();
    let me = w.user(1_000 * U);
    w.nvda.mint(&me, &(1_000 * U), &0);
    let keeper = Address::generate(&w.c.env);
    w.later(100, 100, 92);
    assert!(w.nvda.snapshot().leverage >= 36_000_000);
    w.nvda.ripcord(&keeper);
    let s = w.nvda.snapshot();
    assert!(near(s.leverage, 30_000_000, 50_000), "leverage {}", s.leverage);
    let left = s.nav * 100 / (1_000 * U);
    assert!(near(left, 75, 1), "{left}% left");
    w.later(100, 100, 76); // another 17.4% at once
    assert!(w.nvda.snapshot().leverage > 50_000_000, "past the 5x where Blend liquidates");
}

/// 10% against every fund within one price slot, five minutes after the last one. The daily rule doesn't make anyone wait:
/// the emergency is open at once, Blend finds nothing to liquidate, and what the levelling costs is the swap fee and the
/// keeper's pay, no more.
#[test]
fn a_drop_through_the_band_in_one_slot_is_levelled_at_once() {
    let w = stocks();
    let env = &w.c.env;
    let me = w.user(4_000 * U);
    let funds = [(&w.spy, true), (&w.nvda, true), (&w.qqq_short, false)];
    for (f, _) in funds {
        f.mint(&me, &(1_000 * U), &0);
    }
    w.after(300, 90, 110, 90);
    let safe = |f: &FundClient| {
        let ids = f.config();
        w.pool.try_new_auction(&0, &f.address, &vec![env, ids.debt], &vec![env, ids.collateral], &50).is_err()
    };
    for (f, long) in funds {
        let keeper = Address::generate(env);
        let s = f.snapshot();
        // 1,000 bought 2,997 of stock after the 0.1% fee, with 2,000 owed: 2,697.3 less 2,000 is 697.3.
        // Short: 2,998 held and 2,000 of QQQ owed, now 2,200: 798.
        let (nav, held) = if long { (6_973 * U / 10, 26_973 * U / 10) } else { (798 * U, 2_200 * U) };
        assert!(near(s.nav, nav, U / 100), "nav {}", s.nav);
        assert!(near(s.leverage.abs(), held * U / nav, 1_000), "leverage {}", s.leverage);
        assert!(safe(f), "Blend could liquidate it before it was levelled");
        assert_eq!(f.crank().due, symbol_short!("ripcord"));
        let paid = f.ripcord(&keeper);
        let t = f.snapshot();
        assert!(near(t.leverage.abs(), if long { 30_000_000 } else { 20_000_000 }, 60_000), "leverage {}", t.leverage);
        assert!(safe(f), "Blend could liquidate it after it was levelled");
        assert!(near(paid, s.nav / 1_000, 2), "paid {paid}");
        assert_eq!(soroban_sdk::token::TokenClient::new(env, &w.c.usdc).balance(&keeper), paid);
        let exposure = |x: &Snapshot| if long { x.collateral_value } else { x.debt_value };
        let fee = (exposure(&s) - exposure(&t)) / 1_000;
        assert!(near(s.nav - t.nav, fee + paid, U / 20), "it cost {}, the fee is {fee} and the pay {paid}", s.nav - t.nav);
        assert_eq!(f.crank().due, symbol_short!("none"));
    }
}

/// Somebody buys after a quiet day in which the fund drifted and nobody levelled it. Their money goes in at the target, so
/// they pay the swap fee on their own purchase, exactly as in a fund that has just been levelled, and the older holder
/// pays nothing for them. The levelling that follows is shared by size: at the edge of the band under 5 cents per $100.
#[test]
fn a_buyer_after_a_quiet_day_pays_for_their_own_purchase() {
    let worth = |f: &FundClient, who: &Address| f.balance(who) * f.snapshot().nav_per_share / U;
    let price = 10_246; // +2.46%: 3,070.7 held on 1,070.7 is 2.868x, just inside the band
    let day = |level: bool| {
        let w = stocks();
        let (old, new, keeper) = (w.user(1_000 * U), w.user(1_000 * U), Address::generate(&w.c.env));
        w.spy.mint(&old, &(1_000 * U), &0);
        w.after(86_400, 100, 100, 100);
        w.stocks.set(&symbol_short!("SPY"), &(SPY_P * price / 10_000));
        assert!(near(w.spy.snapshot().leverage, 28_679_000, 2_000), "leverage {}", w.spy.snapshot().leverage);
        if level {
            w.spy.rebalance(&keeper);
        }
        let before = worth(&w.spy, &old);
        w.spy.mint(&new, &(1_000 * U), &0);
        let (had, has) = (before, worth(&w.spy, &old));
        assert!(near(had, has, U / 1_000), "the older holder had {had} and has {has}");
        let bought = worth(&w.spy, &new);
        if !level {
            w.spy.rebalance(&keeper);
        }
        (bought, worth(&w.spy, &new))
    };
    let (drifted, after_levelling) = day(false);
    let (levelled, _) = day(true);
    assert!(near(levelled, 997 * U, U / 10), "a buy costs its own swap fee, 0.1% of 3x: {levelled}");
    assert!(near(drifted, levelled, U / 1_000), "after a quiet day {drifted}, right after a levelling {levelled}");
    let share = drifted - after_levelling;
    assert!(share > 0 && share < U / 2, "its share of the next levelling: {share}");
}

/// The market is closed and the price stands still: nothing to level, and buying and redeeming go on.
#[test]
fn a_price_that_stands_still_costs_nothing() {
    let w = stocks();
    let me = w.user(1_000 * U);
    let shares = w.spy.mint(&me, &(1_000 * U), &0);
    let nav = w.spy.snapshot().nav;
    for _ in 0..12 {
        w.later(100, 100, 100);
        assert_eq!(w.spy.crank().due, symbol_short!("none"));
    }
    assert!(near(w.spy.snapshot().nav, nav, U / 100));
    let out = w.spy.redeem(&me, &shares, &0);
    assert!(out > 990 * U, "out {out}");
    assert_eq!(w.pool.get_positions(&w.spy.address).liabilities.len(), 0);
}

/// The feed gives no new price: its sources are too far apart, or the reporters stopped. The last price serves until it is ten
/// minutes old, so until the second one is missing. Then nothing moves: no buy, no redeem, no levelling, no emergency.
#[test]
fn without_a_price_the_funds_do_nothing() {
    let w = stocks();
    let env = &w.c.env;
    let me = w.user(2_000 * U);
    let keeper = Address::generate(env);
    let shares = w.spy.mint(&me, &(1_000 * U), &0);
    // the last price asks for an emergency levelling, and nobody comes before the feed goes silent
    w.after(300, 90, 100, 100);
    use soroban_sdk::testutils::Ledger;
    env.ledger().set_timestamp(env.ledger().timestamp() + 601);
    w.dollar.set(&symbol_short!("USDC"), &USD_P);
    let held = w.pool.get_positions(&w.spy.address);
    let stale = |r: bool| assert!(r, "it acted on an old price");
    assert!(!w.spy.snapshot().fresh && !w.spy.crank().fresh);
    let no = Err(Ok(err(Error::StaleOracle)));
    stale(w.spy.try_mint(&me, &(1_000 * U), &0).map(|_| ()) == no);
    stale(w.spy.try_redeem(&me, &shares, &0).map(|_| ()) == no);
    stale(w.spy.try_rebalance(&keeper).map(|_| ()) == no);
    stale(w.spy.try_ripcord(&keeper).map(|_| ()) == no);
    let now = w.pool.get_positions(&w.spy.address);
    assert_eq!((held.collateral, held.liabilities), (now.collateral, now.liabilities));
    assert_eq!((w.spy.balance(&me), w.spy.total_supply()), (shares, shares));
    w.later(90, 100, 100);
    assert!(w.spy.ripcord(&keeper) > 0);
}

/// Buying and redeeming work again with the next price.
#[test]
fn a_silent_stock_feed_stops_the_funds() {
    let w = stocks();
    let me = w.user(2_000 * U);
    let shares = w.spy.mint(&me, &(1_000 * U), &0);
    use soroban_sdk::testutils::Ledger;
    w.c.env.ledger().set_timestamp(w.c.env.ledger().timestamp() + 1_201);
    w.dollar.set(&symbol_short!("USDC"), &USD_P);
    let stale = Err(Ok(err(Error::StaleOracle)));
    assert!(!w.spy.snapshot().fresh);
    assert_eq!(w.spy.try_mint(&me, &(1_000 * U), &0).map(|_| ()), stale.clone().map(|_: i128| ()));
    assert_eq!(w.spy.try_redeem(&me, &shares, &0).map(|_| ()), stale.map(|_: i128| ()));
    w.later(100, 100, 100);
    w.spy.redeem(&me, &shares, &0);
}
