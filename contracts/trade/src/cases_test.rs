//! 600 positions that the SDK worked out (packages/sdk/test/unit/trade.test.ts), done again by the contract's own arithmetic.
//! Both have to come to the same last digit, so what a page shows before an order is what the order gets.
extern crate std;
use crate::math::*;
use std::vec::Vec;

#[test]
fn the_sdk_and_the_contract_come_to_the_same_numbers() {
    let mut n = 0;
    for line in include_str!("cases.txt").lines().filter(|l| !l.starts_with('#')) {
        let v: Vec<i128> = line.split_whitespace().filter(|x| *x != "|").map(|x| x.parse().unwrap()).collect();
        let [long, stake, leverage, price, spread, exit, seconds, size, fee_, entry_, units, win, gain, fees, left, past, line_] = v[..] else {
            panic!("{line}");
        };
        let long = long == 1;
        assert_eq!(size_of(stake, leverage as u32), size, "{line}");
        assert_eq!(fee(size), fee_, "{line}");
        assert_eq!(entry(price, long, spread as u32), entry_, "{line}");
        assert_eq!(units_of(size, entry_, long), units, "{line}");
        assert_eq!(max_win(stake, size), win, "{line}");
        // as `gain` and `liquidate` in lib.rs
        let gained = |price: i128| profit(long, size, units, price.min(entry_ * 10)).unwrap().min(win);
        let owed = fee(size) + hold_fee(size, seconds as u64);
        let kept = |price: i128| stake - fee_ + gained(price) - owed;
        let gone = |price: i128| kept(price) * BPS <= size * LINE_BPS;
        assert_eq!((gained(exit), owed), (gain, fees), "{line}");
        assert_eq!((kept(exit).max(0), gone(exit) as i128), (left, past), "{line}");
        if line_ > 0 && line_ != entry_ {
            assert!(gone(line_) && !gone(line_ + if long { 1 } else { -1 }), "{line}");
        }
        n += 1;
    }
    assert_eq!(n, 600);
}
