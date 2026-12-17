extern crate std;
use super::*;
use mochlos_common::testfeed::{TestFeed, TestFeedClient};
use soroban_sdk::{testutils::Address as _, vec, Env};

fn setup() -> (Env, Address, Address, OracleAdapterClient<'static>) {
    let env = Env::default();
    let feed = env.register(TestFeed, ());
    let fc = TestFeedClient::new(&env, &feed);
    fc.set(&symbol_short!("XLM"), &11_850_394_213_058);
    let token = Address::generate(&env);
    let adapter = env.register(
        OracleAdapter,
        (vec![&env, Source { token: token.clone(), feed: feed.clone(), symbol: symbol_short!("XLM") }],),
    );
    let c = OracleAdapterClient::new(&env, &adapter);
    (env, feed, token, c)
}

#[test]
fn passes_reflector_price_through_for_the_mapped_token() {
    let (env, feed, token, c) = setup();
    let p = c.lastprice(&Asset::Stellar(token.clone())).unwrap();
    assert_eq!(p.price, 11_850_394_213_058);
    TestFeedClient::new(&env, &feed).set(&symbol_short!("XLM"), &12_000_000_000_000);
    assert_eq!(c.lastprice(&Asset::Stellar(token)).unwrap().price, 12_000_000_000_000);
    assert_eq!(c.decimals(), 14);
}

#[test]
fn unknown_token_or_ticker_key_has_no_price() {
    let (env, _feed, _token, c) = setup();
    assert!(c.lastprice(&Asset::Stellar(Address::generate(&env))).is_none());
    assert!(c.lastprice(&Asset::Other(symbol_short!("XLM"))).is_none());
}

#[test]
#[should_panic]
fn rejects_a_ticker_the_feed_never_published() {
    let env = Env::default();
    let feed = env.register(TestFeed, ());
    let token = Address::generate(&env);
    env.register(OracleAdapter, (vec![&env, Source { token, feed, symbol: symbol_short!("NDX") }],));
}
