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
    let desk = DeskClient::new(&env, &env.register(Desk, (admin.clone(), oracle.clone(), 10u32, 900u64)));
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
            period: 600,
            min_drift_bps: 50,
            max_age: 900,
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
        let env = &self.c.env;
        use soroban_sdk::testutils::Ledger;
        env.ledger().set_timestamp(env.ledger().timestamp() + 600);
        env.ledger().set_sequence_number(env.ledger().sequence() + 120);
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

/// Our reporters stop: after 15 minutes the stock funds refuse to trade. They don't trade on an old price.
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
