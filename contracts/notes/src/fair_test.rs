//! What a writer gets is what they put in, plus the premiums earned while they were in, minus what the notes paid.
//!
//! Before, a premium was the writers' the moment a note was sold, and its risk stayed with whoever was still there: with a
//! large deposit for a second, a buyer took nearly the whole premium back.
extern crate std;
use super::owed_test::*;
use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};

/// 100,000 USDC for somebody who wants to get their premium back from a vault of 1,000.
fn rich(w: &W) -> Address {
    let a = Address::generate(&w.env);
    w.mint(&a, 100_000 * U + 100 * U);
    a
}

fn all_out(w: &W, lp: &Address) -> i128 {
    w.notes.withdraw(lp, &w.notes.lp_shares(lp))
}

fn worth(w: &W, lp: &Address) -> i128 {
    let v = w.notes.vault();
    w.notes.lp_shares(lp) * v.share_price / U
}

#[test]
fn a_large_deposit_for_a_second_does_not_buy_the_premium_back() {
    let w = world();
    let a = rich(&w);
    let had = w.usdc.balance(&a);
    let writer = worth(&w, &w.lp);
    w.notes.deposit(&a, &(100_000 * U));
    let n = w.buy(&a, 1_000);
    all_out(&w, &a);
    let cost = had - w.usdc.balance(&a);
    std::println!("a note with a premium of {} cost {cost}; the writer carries {}", n.premium, n.max_payout);
    assert!(cost >= n.premium, "the premium is {} and cost {cost}", n.premium);
    // the writer who was there first loses nothing by it, and has earned nothing yet
    assert!((worth(&w, &w.lp) - writer).abs() <= 1_000);
    // when the note ends worthless, the whole premium is theirs
    w.at(n.expiry, XAU);
    assert_eq!(w.notes.settle(&n.id), 0);
    let out = all_out(&w, &w.lp);
    assert!(out >= 1_000 * U + n.premium && out <= 1_000 * U + n.premium + 10, "{out}");
}

#[test]
fn nor_does_a_deposit_after_the_sale() {
    let w = world();
    let a = rich(&w);
    let had = w.usdc.balance(&a);
    let n = w.buy(&a, 1_000);
    w.notes.deposit(&a, &(100_000 * U));
    all_out(&w, &a);
    let cost = had - w.usdc.balance(&a);
    assert!(cost >= n.premium && cost <= n.premium + 10, "{cost}");
}

#[test]
fn a_deposit_just_before_a_worthless_note_settles_earns_nothing() {
    let w = world();
    let owner = w.owner(1);
    let n = w.buy(&owner, 1_000);
    let a = rich(&w);
    // a second before the end there is a second's worth of premium left, and after it nothing
    for t in [n.expiry - 1, n.expiry] {
        w.at(t, XAU);
        w.notes.deposit(&a, &(100_000 * U));
        w.env.ledger().set_timestamp(n.expiry);
        let out = all_out(&w, &a);
        assert!(out - 100_000 * U <= n.premium / 3_600 + 1, "{out}");
        assert!(out >= 100_000 * U - 10, "{out}");
    }
    w.notes.deposit(&a, &(100_000 * U));
    assert_eq!(w.notes.settle(&n.id), 0);
    assert!(all_out(&w, &a) <= 100_000 * U);
    assert!(all_out(&w, &w.lp) >= 1_000 * U + n.premium - n.premium / 3_600 - 10);
}

#[test]
fn in_and_out_at_once_gives_everything_back() {
    let w = world();
    let owner = w.owner(1);
    let n = w.buy(&owner, 1_000);
    w.buy(&owner, 50);
    let a = rich(&w);
    for (t, usdc) in [(T0, 1), (T0 + 7, 333_333_333), (T0 + 1_801, 100_000 * U), (n.expiry, 7 * U)] {
        w.at(t, XAU * 101 / 100);
        let price = w.notes.vault().share_price;
        if w.notes.try_deposit(&a, &usdc).is_err() {
            // a stroop may be worth less than one share: refused, and still theirs
            assert_eq!((usdc, w.notes.lp_shares(&a)), (1, 0));
            continue;
        }
        let out = all_out(&w, &a);
        assert!(out <= usdc && out >= usdc - 2, "{usdc} in, {out} out");
        assert!((w.notes.vault().share_price - price).abs() <= 1);
    }
}

/// A note can take the last stroop: the other writers left, up to what was free. The shares that are still there are worth
/// nothing then, but the vault has to stay usable, and whoever comes next mustn't pay for them.
#[test]
fn a_vault_that_lost_everything_can_be_filled_again() {
    let w = world();
    let owner = w.owner(1);
    let n = w.buy(&owner, 100);
    w.at(n.expiry, XAU * 120 / 100);
    // the writer takes all that is free, the last stroops one share at a time
    let v = w.notes.vault();
    w.notes.withdraw(&w.lp, &(v.free * v.shares / v.assets));
    while w.notes.vault().free > 0 {
        w.notes.withdraw(&w.lp, &1);
    }
    assert_eq!(w.notes.settle(&n.id), n.max_payout);
    let v = w.notes.vault();
    assert_eq!((v.assets, v.shares > 0), (0, true));
    let a = rich(&w);
    w.notes.deposit(&a, &(100 * U));
    assert_eq!(all_out(&w, &w.lp), 0, "worthless shares stay worthless");
    let out = all_out(&w, &a);
    assert!(out >= 100 * U - 1, "{out}");
}

#[test]
fn too_little_for_a_share_is_refused() {
    let w = world();
    let owner = w.owner(1);
    let n = w.buy(&owner, 1_000);
    let a = rich(&w);
    let had = w.usdc.balance(&a);
    w.at(n.expiry, XAU);
    assert!(w.notes.vault().share_price > U);
    for usdc in [1, 0] {
        assert!(w.notes.try_deposit(&a, &usdc).is_err());
    }
    assert_eq!(w.notes.try_deposit(&a, &1), Err(Ok(err(Error::NoShares))));
    assert_eq!((w.usdc.balance(&a), w.notes.lp_shares(&a)), (had, 0));
    assert_eq!(w.notes.deposit(&a, &2), 1);
}
