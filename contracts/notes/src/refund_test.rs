//! A feed that stays silent can't hold a note, and nobody can pretend that it does.
extern crate std;
use super::owed_test::*;
use super::*;
use mochlos_common::testfeed::{TestFeed, TestFeedClient};
use soroban_sdk::{
    symbol_short,
    testutils::{Events as _, Ledger},
    Event as _,
};

const DAY: u64 = 86_400;
const XAU_: Symbol = symbol_short!("XAU");

#[test]
fn seven_days_without_a_price_give_the_premium_back() {
    let w = world();
    let owner = w.owner(1);
    let n = w.buy(&owner, 1_000);
    let had = w.usdc.balance(&owner);
    assert_eq!(w.notes.try_refund(&n.id), Err(Ok(err(Error::TooEarly))));
    w.env.ledger().set_timestamp(n.expiry + 7 * DAY - 1);
    assert_eq!(w.notes.try_refund(&n.id), Err(Ok(err(Error::TooEarly))));
    assert_eq!(w.notes.try_settle(&n.id), Err(Ok(err(Error::PriceUnavailable))));
    w.env.ledger().set_timestamp(n.expiry + 7 * DAY);
    assert_eq!(w.notes.try_settle(&n.id), Err(Ok(err(Error::PriceUnavailable))));
    // anybody can do it: no signature at all
    w.env.set_auths(&[]);
    assert_eq!(w.notes.refund(&n.id), n.premium);
    let id = &w.notes.address;
    assert_eq!(
        w.env.events().all().filter_by_contract(id),
        [NoteRefunded { owner: owner.clone(), id: n.id, usdc: n.premium }.to_xdr(&w.env, id)]
    );
    assert_eq!(w.usdc.balance(&owner) - had, n.premium);
    assert_eq!(w.notes.note(&n.id), Note { settled: true, refunded: true, settle_price: 0, payout: n.premium, ..n.clone() });
    let v = w.notes.vault();
    assert_eq!((v.locked, v.open_notes, v.premiums, v.payouts), (0, 0, 0, 0));
    assert_eq!((v.assets, v.share_price), (1_000 * U, U), "the writers are where they were before the sale");
    assert_eq!(w.notes.try_refund(&n.id), Err(Ok(err(Error::Settled))));
    assert_eq!(w.notes.try_settle(&n.id), Err(Ok(err(Error::Settled))));
}

#[test]
fn a_price_on_day_6_settles_the_note() {
    let w = world();
    let owner = w.owner(1);
    let (a, b) = (w.buy(&owner, 100), w.buy(&owner, 100));
    w.at(a.expiry + 6 * DAY, XAU * 120 / 100);
    assert_eq!(w.notes.settle(&a.id), a.max_payout);
    assert!(!w.notes.note(&a.id).refunded);
    w.env.ledger().set_timestamp(a.expiry + 30 * DAY);
    assert_eq!(w.notes.try_refund(&a.id), Err(Ok(err(Error::Settled))));
    // the other one was forgotten: it can still only be settled
    assert_eq!(w.notes.try_refund(&b.id), Err(Ok(err(Error::HasPrice))));
    assert_eq!(w.notes.settle(&b.id), b.max_payout);
}

/// The admin doesn't have to wait 7 days for a feed that is gone.
#[test]
fn another_feed_settles_it_sooner() {
    let w = world();
    let owner = w.owner(1);
    let n = w.buy(&owner, 100);
    w.env.ledger().set_timestamp(n.expiry + DAY);
    let id = w.env.register(TestFeed, ());
    TestFeedClient::new(&w.env, &id).set(&XAU_, &(XAU * 120 / 100));
    w.notes.set_market(&Market { id: G, feed: id, ticker: XAU_, vol_floor_bps: 1_500, enabled: false });
    assert_eq!(w.notes.settle(&n.id), n.max_payout);
}

#[test]
fn an_owner_without_a_trustline_is_owed_the_refund() {
    let w = world();
    let owner = w.owner(1);
    let n = w.buy(&owner, 1_000);
    w.env.ledger().set_timestamp(n.expiry + 7 * DAY);
    let (w, owner) = w.close_trustline(&owner);
    assert_eq!(w.notes.refund(&n.id), n.premium);
    let v = w.notes.vault();
    assert_eq!((v.locked, v.free, v.assets), (0, 1_000 * U, 1_000 * U));
    assert_eq!((w.notes.owed(&owner), w.in_contract()), (n.premium, 1_000 * U + n.premium));
    w.sac().trust(&owner);
    assert_eq!(w.notes.claim(&owner), n.premium);
    assert_eq!(w.usdc.balance(&owner), n.premium);
}

mod broken {
    use super::*;
    #[contract]
    pub struct Broken;
    #[contractimpl]
    impl Broken {
        /// Which function fails: 0 is `price`, 1 is `prices`. The others answer.
        pub fn __constructor(env: Env, fails: u32) {
            env.storage().instance().set(&0u32, &fails);
        }
        fn check(env: &Env, me: u32) {
            assert!(env.storage().instance().get(&0u32) != Some(me), "out of order");
        }
        pub fn resolution(_env: Env) -> u32 {
            300
        }
        pub fn price(env: Env, _asset: Asset, _timestamp: u64) -> Option<mochlos_common::PriceData> {
            Self::check(&env, 0);
            None
        }
        pub fn prices(env: Env, _asset: Asset, _records: u32) -> Option<Vec<mochlos_common::PriceData>> {
            Self::check(&env, 1);
            None
        }
        /// A later price. It must not be taken while the right one can't be asked for.
        pub fn lastprice(env: Env, _asset: Asset) -> Option<mochlos_common::PriceData> {
            Some(mochlos_common::PriceData { price: 2 * XAU, timestamp: env.ledger().timestamp() })
        }
    }
}

mod empty {
    use super::*;
    /// What is left when somebody takes a feed's functions away.
    #[contract]
    pub struct Empty;
    #[contractimpl]
    impl Empty {
        pub fn nothing(_env: Env) {}
    }
}

#[test]
fn a_feed_that_fails_is_no_price() {
    for fails in 0..3u32 {
        let w = world();
        let owner = w.owner(1);
        let n = w.buy(&owner, 100);
        if fails < 2 {
            w.env.register_at(&w.feed.address, broken::Broken, (fails,));
        } else {
            w.env.register_at(&w.feed.address, empty::Empty, ());
        }
        w.env.ledger().set_timestamp(n.expiry + 7 * DAY - 1);
        assert_eq!(w.notes.try_settle(&n.id), Err(Ok(err(Error::PriceUnavailable))));
        assert_eq!(w.notes.try_refund(&n.id), Err(Ok(err(Error::TooEarly))));
        w.env.ledger().set_timestamp(n.expiry + 7 * DAY);
        assert_eq!(w.notes.refund(&n.id), n.premium);
        assert_eq!(w.notes.vault().locked, 0);
    }
}

mod relay {
    use super::*;
    /// Calls the next contract, so that a call can start from as deep as one likes.
    #[contract]
    pub struct Relay;
    #[contractimpl]
    impl Relay {
        pub fn __constructor(env: Env, next: Address, last: bool) {
            env.storage().instance().set(&0u32, &(next, last));
        }
        pub fn go(env: Env, id: u64) -> i128 {
            let (next, last): (Address, bool) = env.storage().instance().get(&0u32).unwrap();
            if last {
                NotesClient::new(&env, &next).refund(&id)
            } else {
                RelayClient::new(&env, &next).go(&id)
            }
        }
    }
}

/// A feed that can't be called counts as silent. The host lets 100 calls be inside each other, so a writer could call refund
/// from the 99th, where the feed can't be reached any more, and give a winner the premium instead of the payout.
#[test]
fn nobody_can_make_the_feed_fail_by_calling_from_too_deep() {
    let test = || {
        let w = world();
        let owner = w.owner(1);
        let (winner, silent) = (w.buy(&owner, 100), w.buy(&owner, 100));
        w.at(winner.expiry + 8 * DAY, XAU * 120 / 100);
        let mut at = w.notes.address.clone();
        let mut deep = std::vec::Vec::new();
        for i in 0..104 {
            at = w.env.register(relay::Relay, (at, i == 0));
            deep.push(relay::RelayClient::new(&w.env, &at));
        }
        for r in deep.iter().skip(90) {
            assert!(r.try_go(&winner.id).is_err());
            assert!(!w.notes.note(&winner.id).settled);
        }
        // the way there does work: without a price the same call gives the premium back, until it gets too deep
        w.env.register_at(&w.feed.address, empty::Empty, ());
        assert!(deep[103].try_go(&silent.id).is_err());
        assert_eq!(deep[80].go(&silent.id), silent.premium);
    };
    std::thread::Builder::new().stack_size(256 << 20).spawn(test).unwrap().join().unwrap();
}
