//! Fund tests run against Blend's real v2 wasm; see testworld.rs.
extern crate std;
use super::*;
use soroban_sdk::{symbol_short, testutils::Address as _};

mod fund_api {
    pub use crate::*;
}
#[path = "testworld.rs"]
pub mod testworld;
use testworld::*;

fn near(a: i128, b: i128, tol: i128) -> bool {
    (a - b).abs() <= tol
}

// ------------------------------------------------------------------ NAV math

#[test]
fn first_mint_targets_3x_and_prices_shares_at_nav() {
    let w = world();
    let alice = w.user(1_000 * U);
    let shares = w.long.mint(&alice, &(1_000 * U), &0);
    let s = w.long.snapshot();
    // 3x: $3,000 of XLM collateral, ~$2,000 USDC debt
    // the 10 bps swap fee comes out of equity, so leverage lands a hair above 3x
    assert!(near(s.leverage, 30_000_000, 100_000), "leverage {}", s.leverage);
    assert!(near(s.collateral_value, 3_000 * U, 5 * U), "collateral {}", s.collateral_value);
    assert!(near(s.debt_value, 2_000 * U, U), "debt {}", s.debt_value);
    // swap fee (10 bps on $3,000) is the only cost: NAV ~ $997
    assert!(near(s.nav, 997 * U, U), "nav {}", s.nav);
    assert_eq!(shares, s.nav);
    assert_eq!(s.nav_per_share, U);
    assert_eq!(w.long.balance(&alice), shares);
    assert_eq!(w.long.total_supply(), shares);
}

#[test]
fn nav_moves_three_times_the_price() {
    let w = world();
    let alice = w.user(1_000 * U);
    w.long.mint(&alice, &(1_000 * U), &0);
    let n0 = w.long.snapshot().nav;
    w.price(XLM_P * 101 / 100); // +1%
    let n1 = w.long.snapshot().nav;
    let gain_bps = (n1 - n0) * 10_000 / n0;
    assert!(near(gain_bps, 300, 3), "gain {} bps", gain_bps);
}

#[test]
fn second_mint_pays_current_nav_per_share() {
    let w = world();
    let alice = w.user(1_000 * U);
    let bob = w.user(1_000 * U);
    w.long.mint(&alice, &(1_000 * U), &0);
    w.price(XLM_P * 102 / 100);
    let nps = w.long.snapshot().nav_per_share;
    assert!(nps > U * 105 / 100, "nps {}", nps);
    let shares = w.long.mint(&bob, &(1_000 * U), &0);
    // bob's $1,000 (minus his own swap fee) buys at the higher NAV
    let expect = 997 * U * U / nps;
    assert!(near(shares, expect, U), "shares {} expect {}", shares, expect);
}

#[test]
fn redeem_pays_pro_rata_nav_and_keeps_leverage() {
    let w = world();
    let alice = w.user(1_000 * U);
    let shares = w.long.mint(&alice, &(1_000 * U), &0);
    let s0 = w.long.snapshot();
    let out = w.long.redeem(&alice, &(shares / 2), &0);
    // half of NAV minus the 10 bps fee on the $1,500 of XLM sold
    assert!(near(out, s0.nav / 2 - 15_000_000, U), "out {}", out);
    let s1 = w.long.snapshot();
    assert!(near(s1.leverage, s0.leverage, 50_000), "lev {} -> {}", s0.leverage, s1.leverage);
    assert_eq!(w.long.balance(&alice), shares - shares / 2);
}

#[test]
fn full_redeem_closes_the_blend_position() {
    let w = world();
    let alice = w.user(1_000 * U);
    let shares = w.long.mint(&alice, &(1_000 * U), &0);
    let out = w.long.redeem(&alice, &shares, &0);
    assert!(out > 990 * U && out < 1_000 * U, "out {}", out);
    let pos = w.pool.get_positions(&w.long.address);
    assert_eq!(pos.liabilities.len(), 0);
    assert_eq!(pos.collateral.len(), 0);
    assert_eq!(w.long.total_supply(), 0);
}

#[test]
fn redeem_respects_min_out() {
    let w = world();
    let alice = w.user(1_000 * U);
    let shares = w.long.mint(&alice, &(1_000 * U), &0);
    assert_eq!(w.long.try_redeem(&alice, &shares, &(1_000 * U)), Err(Ok(err(Error::Slippage))));
}

// ------------------------------------------------------------------ band + ripcord

#[test]
fn rebalance_is_refused_inside_the_band() {
    let w = world();
    let alice = w.user(1_000 * U);
    w.long.mint(&alice, &(1_000 * U), &0);
    w.price(XLM_P * 101 / 100); // 3x -> ~2.94x, still inside 2.85-3.15
    let keeper = Address::generate(&w.env);
    assert_eq!(w.long.try_rebalance(&keeper), Err(Ok(err(Error::InBand))));
}

#[test]
fn relevers_after_a_rally_and_delevers_after_a_drop() {
    let w = world();
    let alice = w.user(1_000 * U);
    w.long.mint(&alice, &(1_000 * U), &0);
    let keeper = Address::generate(&w.env);

    w.price(XLM_P * 105 / 100); // 3x -> ~2.74x
    let lev = w.long.snapshot().leverage;
    assert!(lev < 28_500_000, "lev {}", lev);
    let after = w.long.rebalance(&keeper);
    assert!(near(after, 30_000_000, 30_000), "relevered to {}", after);

    w.price(XLM_P * 105 / 100 * 97 / 100); // -3% -> ~3.2x
    assert!(w.long.snapshot().leverage > 31_500_000);
    let after = w.long.rebalance(&keeper);
    assert!(near(after, 30_000_000, 30_000), "delevered to {}", after);
}

#[test]
fn ripcord_pays_the_keeper_a_bounty() {
    let w = world();
    let alice = w.user(1_000 * U);
    w.long.mint(&alice, &(1_000 * U), &0);
    let keeper = Address::generate(&w.env);
    w.price(XLM_P * 95 / 100); // ~3.4x: past the band, short of the ripcord
    assert_eq!(w.long.try_ripcord(&keeper), Err(Ok(err(Error::BelowRipcord))));
    w.price(XLM_P * 92 / 100); // ~3.63x
    let s = w.long.snapshot();
    assert!(s.leverage >= 36_000_000, "lev {}", s.leverage);
    let bounty = w.long.ripcord(&keeper);
    // 10 bps of NAV
    assert!(near(bounty, s.nav / 1_000, 2), "bounty {} nav {}", bounty, s.nav);
    assert_eq!(w.usdc_of(&keeper), bounty);
    let after = w.long.snapshot();
    assert!(near(after.leverage, 30_000_000, 50_000), "lev after {}", after.leverage);
}

// ------------------------------------------------------------------ crank bounty

#[test]
fn a_band_crank_pays_a_cut_of_what_it_trades() {
    let w = world();
    let alice = w.user(1_000 * U);
    w.long.mint(&alice, &(1_000 * U), &0);
    let keeper = Address::generate(&w.env);
    // relever: buys XLM, the bounty is borrowed on top
    w.price(XLM_P * 105 / 100);
    let v = w.long.crank();
    assert_eq!((v.due.clone(), v.grow), (symbol_short!("band"), true));
    assert!(near(v.bounty, v.trade * 20 / 10_000, 2), "bounty {} trade {}", v.bounty, v.trade);
    let after = w.long.rebalance(&keeper);
    assert!(near(w.usdc_of(&keeper), v.bounty, 2), "paid {} quoted {}", w.usdc_of(&keeper), v.bounty);
    assert!(near(after, 30_000_000, 30_000), "lev {}", after);
    // delever: sells XLM, the bounty is held back from the repayment
    w.price(XLM_P * 105 / 100 * 97 / 100);
    let v = w.long.crank();
    assert_eq!((v.due.clone(), v.grow), (symbol_short!("band"), false));
    let had = w.usdc_of(&keeper);
    w.long.rebalance(&keeper);
    assert!(near(w.usdc_of(&keeper) - had, v.bounty, 2), "quoted {}", v.bounty);
}

#[test]
fn the_inverse_fund_pays_both_ways_too() {
    let w = world();
    let alice = w.user(1_000 * U);
    w.short.mint(&alice, &(1_000 * U), &0);
    let keeper = Address::generate(&w.env);
    let mut had = 0;
    for p in [XLM_P * 105 / 100, XLM_P * 97 / 100] {
        w.price(p);
        let v = w.short.crank();
        assert_eq!(v.due, symbol_short!("band"));
        let after = w.short.rebalance(&keeper);
        assert!(near(after, -20_000_000, 30_000), "lev {}", after);
        let paid = w.usdc_of(&keeper) - had;
        assert!(v.bounty > 0 && near(paid, v.bounty, 2), "paid {} quoted {}", paid, v.bounty);
        had += paid;
    }
}

#[test]
fn a_scheduled_crank_waits_for_the_period_and_a_real_drift() {
    let w = world();
    let alice = w.user(1_000 * U);
    w.long.mint(&alice, &(1_000 * U), &0);
    let keeper = Address::generate(&w.env);
    w.price(XLM_P * 101 / 100); // ~2.94x: drifted, in band
    assert_eq!(w.long.crank().due, symbol_short!("none"));
    assert_eq!(w.long.try_rebalance(&keeper), Err(Ok(err(Error::InBand))));
    w.later(600);
    w.price(XLM_P * 101 / 100);
    let v = w.long.crank();
    assert_eq!(v.due, symbol_short!("schedule"));
    assert!(v.drift_bps >= 25 && v.bounty > 0);
    let after = w.long.rebalance(&keeper);
    assert!(near(after, 30_000_000, 30_000), "lev {}", after);
    assert!(near(w.usdc_of(&keeper), v.bounty, 2));
    // the clock restarted, and there is nothing left to earn
    assert_eq!(w.long.try_rebalance(&keeper), Err(Ok(err(Error::InBand))));
    w.later(600);
    w.price(XLM_P * 101 / 100);
    assert_eq!(w.long.crank().due, symbol_short!("none"));
    assert_eq!(w.long.try_rebalance(&keeper), Err(Ok(err(Error::InBand))));
}

/// Attack: mint to push the fund off target, crank for the bounty, redeem.
/// Mint and redeem trade at the fund's current leverage, so they do not move it.
#[test]
fn minting_and_redeeming_cannot_open_a_crank() {
    let w = world();
    let alice = w.user(1_000 * U);
    let mallory = w.user(50_000 * U);
    w.long.mint(&alice, &(1_000 * U), &0);
    w.later(600);
    w.price(XLM_P);
    let start = w.usdc_of(&mallory);
    let shares = w.long.mint(&mallory, &(50_000 * U), &0);
    assert_eq!(w.long.crank().due, symbol_short!("none"), "drift {}", w.long.crank().drift_bps);
    assert_eq!(w.long.try_rebalance(&mallory), Err(Ok(err(Error::InBand))));
    w.long.redeem(&mallory, &(shares / 2), &0);
    assert_eq!(w.long.try_rebalance(&mallory), Err(Ok(err(Error::InBand))));
    w.long.redeem(&mallory, &(shares - shares / 2), &0);
    assert_eq!(w.long.try_rebalance(&mallory), Err(Ok(err(Error::InBand))));
    assert!(w.usdc_of(&mallory) < start, "a round trip must cost, not earn");
}

/// Attack: a holder who owns the whole fund cranks it for the bounty. The
/// bounty comes out of the same NAV, so the crank never prints money.
#[test]
fn a_crank_costs_nav_what_it_pays_plus_the_swap_fee() {
    let w = world();
    let alice = w.user(1_000 * U);
    w.long.mint(&alice, &(1_000 * U), &0);
    w.price(XLM_P * 106 / 100);
    let s0 = w.long.snapshot();
    let v = w.long.crank();
    w.long.rebalance(&alice);
    let s1 = w.long.snapshot();
    let lost = s0.nav - s1.nav;
    let fee = v.trade * 10 / 10_000;
    assert!(near(lost, v.bounty + fee, 50), "lost {} bounty {} fee {}", lost, v.bounty, fee);
    assert!(w.usdc_of(&alice) < lost);
}

#[test]
fn no_crank_in_wind_down_or_on_an_empty_fund() {
    let w = world();
    assert_eq!(w.long.crank().due, symbol_short!("none"));
    let keeper = Address::generate(&w.env);
    assert_eq!(w.long.try_rebalance(&keeper), Err(Ok(err(Error::InBand))));
    let alice = w.user(1_000 * U);
    w.long.mint(&alice, &(1_000 * U), &0);
    w.price(XLM_P * 106 / 100);
    w.long.set_wind_down(&true);
    assert_eq!(w.long.crank().due, symbol_short!("none"));
    assert_eq!(w.long.try_rebalance(&keeper), Err(Ok(err(Error::WindDown))));
}

// ------------------------------------------------------------------ oracle

#[test]
fn stale_oracle_stops_mint_redeem_and_rebalance() {
    let w = world();
    let alice = w.user(2_000 * U);
    let shares = w.long.mint(&alice, &(1_000 * U), &0);
    w.later(901); // Reflector has not published for 15 min
    let s = w.long.snapshot();
    assert!(!s.fresh);
    assert_eq!(w.long.try_mint(&alice, &(100 * U), &0), Err(Ok(err(Error::StaleOracle))));
    assert_eq!(w.long.try_redeem(&alice, &shares, &0), Err(Ok(err(Error::StaleOracle))));
    assert_eq!(w.long.try_rebalance(&alice), Err(Ok(err(Error::StaleOracle))));
    w.price(XLM_P);
    assert!(w.long.snapshot().fresh);
    assert!(w.long.try_redeem(&alice, &shares, &0).is_ok());
}

// ------------------------------------------------------------------ wind-down

#[test]
fn wind_down_blocks_mints_and_still_redeems() {
    let w = world();
    let alice = w.user(2_000 * U);
    let shares = w.long.mint(&alice, &(1_000 * U), &0);
    w.long.set_wind_down(&true);
    assert!(w.long.wind_down());
    assert_eq!(w.long.try_mint(&alice, &(100 * U), &0), Err(Ok(err(Error::WindDown))));
    // still levered: redeem a third straight away
    let out = w.long.redeem(&alice, &(shares / 3), &0);
    assert!(out > 320 * U, "out {}", out);
    // anyone unwinds the debt; the fund is then 1x
    let keeper = Address::generate(&w.env);
    let lev = w.long.unwind(&keeper);
    assert!(near(lev, U, 5_000), "lev {}", lev);
    assert_eq!(w.long.snapshot().debt, 0);
    let rest = w.long.redeem(&alice, &(shares - shares / 3), &0);
    assert!(rest > 600 * U, "rest {}", rest);
    assert_eq!(w.long.total_supply(), 0);
}

#[test]
fn unwind_needs_wind_down_and_only_admin_switches_it() {
    let w = world();
    let alice = w.user(1_000 * U);
    w.long.mint(&alice, &(1_000 * U), &0);
    assert_eq!(w.long.try_unwind(&alice), Err(Ok(err(Error::NotWindDown))));
    w.env.set_auths(&[]);
    assert!(w.long.try_set_wind_down(&true).is_err());
    let _ = &w.admin;
}

// ------------------------------------------------------------------ inverse

#[test]
fn inverse_fund_runs_minus_2x() {
    let w = world();
    let alice = w.user(1_000 * U);
    let shares = w.short.mint(&alice, &(1_000 * U), &0);
    let s = w.short.snapshot();
    assert!(near(s.leverage, -20_000_000, 100_000), "lev {}", s.leverage);
    assert!(near(s.debt_value, 2_000 * U, 5 * U), "debt {}", s.debt_value);
    let n0 = s.nav;
    w.price(XLM_P * 101 / 100);
    let n1 = w.short.snapshot().nav;
    let bps = (n1 - n0) * 10_000 / n0;
    assert!(near(bps, -200, 3), "move {} bps", bps);
    // rally 5%: |lev| rises past 2.1, keeper delevers back to 2
    w.price(XLM_P * 105 / 100);
    assert!(w.short.snapshot().leverage < -21_000_000);
    let keeper = Address::generate(&w.env);
    let after = w.short.rebalance(&keeper);
    assert!(near(after, -20_000_000, 30_000), "lev {}", after);
    let out = w.short.redeem(&alice, &shares, &0);
    assert!(out > 880 * U && out < 920 * U, "out {}", out);
    assert_eq!(w.pool.get_positions(&w.short.address).liabilities.len(), 0);
}

#[test]
fn inverse_wind_down_unwinds_to_cash() {
    let w = world();
    let alice = w.user(1_000 * U);
    let shares = w.short.mint(&alice, &(1_000 * U), &0);
    w.short.set_wind_down(&true);
    let keeper = Address::generate(&w.env);
    let lev = w.short.unwind(&keeper);
    assert_eq!(lev, 0);
    w.price(XLM_P * 120 / 100); // no exposure left: NAV no longer moves
    let out = w.short.redeem(&alice, &shares, &0);
    assert!(out > 990 * U, "out {}", out);
}

// ------------------------------------------------------------------ SEP-41

#[test]
fn shares_are_a_sep41_token() {
    let w = world();
    let alice = w.user(1_000 * U);
    let bob = Address::generate(&w.env);
    let shares = w.long.mint(&alice, &(1_000 * U), &0);
    assert_eq!(w.long.decimals(), 7);
    assert_eq!(w.long.symbol(), String::from_str(&w.env, "XLM3L"));
    w.long.transfer(&alice, &bob, &(shares / 4));
    assert_eq!(w.long.balance(&bob), shares / 4);
    w.long.approve(&alice, &bob, &(shares / 4), &(w.env.ledger().sequence() + 100));
    assert_eq!(w.long.allowance(&alice, &bob), shares / 4);
    w.long.transfer_from(&bob, &alice, &bob, &(shares / 4));
    assert_eq!(w.long.balance(&bob), shares / 2);
    assert_eq!(w.long.try_transfer_from(&bob, &alice, &bob, &1), Err(Ok(err(Error::Allowance))));
    // bob redeems shares he received
    let out = w.long.redeem(&bob, &(shares / 2), &0);
    assert!(out > 490 * U, "out {}", out);
    let _ = (&w.desk, &w.xlm);
}

