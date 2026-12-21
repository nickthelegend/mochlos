//! The replay is only worth showing if it does what the fund does. These tests
//! drive the real fund contract (on Blend's real wasm) through a price path,
//! crank it whenever it opens, and compare it with the replay of the same path.
extern crate std;
use super::*;
use soroban_sdk::{testutils::Address as _, vec};
use std::vec::Vec as StdVec;

mod fund_api {
    pub use mochlos_fund::*;
}
#[path = "../../fund/src/testworld.rs"]
#[allow(dead_code)]
mod testworld;
use testworld::*;

fn stress(w: &World) -> StressClient<'static> {
    StressClient::new(&w.env, &w.env.register(Stress, ()))
}

/// Publishes `moves` (bps per 5 minutes) on the feed, cranking `fund` whenever
/// it opens. Returns the final NAV per dollar at the start (7 decimals), the
/// number of cranks and what they paid.
fn drive(w: &World, fund: &fund_api::FundClient, moves: &[i128]) -> (i128, u32, i128) {
    w.price(XLM_P);
    let alice = w.user(1_000 * U);
    fund.mint(&alice, &(1_000 * U), &0);
    let keeper = Address::generate(&w.env);
    // the mint itself leaves the fund a hair off target; the replay starts on it
    let n0 = fund.snapshot().nav;
    let (mut p, mut cranks) = (XLM_P, 0);
    for m in moves {
        w.later(300);
        p = p * (10_000 + m) / 10_000;
        w.price(p);
        match std::format!("{:?}", fund.crank().due).as_str() {
            "Symbol(none)" => continue,
            "Symbol(ripcord)" => {
                fund.ripcord(&keeper);
            }
            _ => {
                fund.rebalance(&keeper);
            }
        }
        cranks += 1;
    }
    (fund.snapshot().nav * SCALAR_7 / n0, cranks, w.usdc_of(&keeper))
}

fn check(long: bool, moves: &[i128], min_cranks: u32) {
    let w = world();
    let fund = if long { &w.long } else { &w.short };
    let (real, cranks, paid) = drive(&w, fund, moves);
    let r = stress(&w).replay(&fund.address, &0, &300, &(moves.len() as u32 + 1), &100);
    let last = r.fund.last().unwrap() * SCALAR_7 / START;
    std::println!("real {real} replay {last} cranks {cranks}/{} paid {paid}/{}", r.cranks.len(), r.bounties);
    assert_eq!(r.cranks.len(), cranks);
    assert!(cranks >= min_cranks);
    // within 5 bps of NAV after the whole path (pool rounding, mint drift, interest)
    assert!((last - real).abs() < real * 5 / 10_000, "real {real} replay {last}");
    assert!((r.bounties - paid).abs() * 100 <= paid.max(1) * 2, "paid {paid} replay {}", r.bounties);
}

const CRASH: [i128; 12] = [-120, -250, -300, 40, -350, -280, 120, -400, -310, 200, 330, 410];

#[test]
fn replay_matches_the_real_3x_fund_through_a_crash() {
    check(true, &CRASH, 5);
}

#[test]
fn replay_matches_the_real_inverse_fund_through_a_squeeze() {
    let squeeze: StdVec<i128> = CRASH.iter().map(|m| -m).collect();
    check(false, &squeeze, 5);
}

#[test]
fn the_loan_dies_where_blend_would_liquidate_it_and_the_fund_does_not() {
    let w = world();
    let s = stress(&w);
    let setup = s.setup(&w.long.address);
    assert_eq!(setup.liquidation, 50_000_000); // 0.80 x 1.00 -> 5x
    assert_eq!(setup.fee_bps, 10);
    drive(&w, &w.long, &CRASH);
    let r = s.replay(&w.long.address, &0, &300, &13, &100);
    let dead = r.loan_liquidated.unwrap();
    // 3x becomes 5x once the price is down 16.7%
    assert!(r.path.get(dead).unwrap() <= 83_333_33);
    assert!(r.path.get(dead - 1).unwrap() > 83_333_33);
    assert_eq!(r.loan.get(dead), r.loan.last());
    assert_eq!(r.fund_liquidated, None);
    assert!(r.fund.last().unwrap() > 0);
    // no miracle: a 3x fund still loses a lot in a crash
    assert!(r.fund.last().unwrap() < START * 3 / 4);
}

#[test]
fn one_step_past_the_line_kills_the_fund_too() {
    let w = world();
    drive(&w, &w.long, &[-150, 20]);
    // -1.5% x 12 = -18% in a single five minute step: no crank can land in between
    let r = stress(&w).replay(&w.long.address, &0, &300, &3, &1_200);
    assert_eq!(r.fund_liquidated, Some(1));
    assert_eq!(r.loan_liquidated, Some(1));
    assert_eq!(r.leverage.last().unwrap(), 0);
}

#[test]
fn amp_scales_every_return() {
    let w = world();
    drive(&w, &w.long, &[-100, 50]);
    let s = stress(&w);
    let one = s.replay(&w.long.address, &0, &300, &3, &100);
    let ten = s.replay(&w.long.address, &0, &300, &3, &1_000);
    assert_eq!(one.path, vec![&w.env, 10_000_000, 9_900_000, 9_949_500]);
    assert_eq!(ten.path, vec![&w.env, 10_000_000, 9_000_000, 9_450_000]);
}

#[test]
fn bad_input_and_missing_history_fail_loudly() {
    let w = world();
    let s = stress(&w);
    let f = &w.long.address;
    let e = |e: Error| Err(Ok(soroban_sdk::Error::from_contract_error(e as u32)));
    assert_eq!(s.try_replay(f, &0, &300, &1, &100), e(Error::BadInput));
    assert_eq!(s.try_replay(f, &0, &301, &3, &100), e(Error::BadInput));
    assert_eq!(s.try_replay(f, &0, &300, &3, &99), e(Error::BadInput));
    assert_eq!(s.try_replay(f, &0, &300, &301, &100), e(Error::BadInput));
    // the test feed has one price so far
    assert_eq!(s.try_replay(f, &0, &300, &3, &100), e(Error::NoHistory));
    assert!(s.try_setup(&w.usdc).is_err());
}
