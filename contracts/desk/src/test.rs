extern crate std;
use super::*;
use mochlos_common::testfeed::{TestFeed, TestFeedClient};
use mochlos_oracle_adapter::{OracleAdapter, Source};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger},
    token::StellarAssetClient,
    vec, Env,
};

fn err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

const XLM_P: i128 = 12_000_000_000_000; // $0.12
const USD_P: i128 = 100_000_000_000_000; // $1.00

struct T {
    env: Env,
    feed: TestFeedClient<'static>,
    desk: DeskClient<'static>,
    xlm: Address,
    usdc: Address,
    owner: Address,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_800_000_000);
    let feed_id = env.register(TestFeed, ());
    let feed = TestFeedClient::new(&env, &feed_id);
    feed.set(&symbol_short!("XLM"), &XLM_P);
    feed.set(&symbol_short!("USDC"), &USD_P);
    let admin = Address::generate(&env);
    let xlm = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let oracle = env.register(
        OracleAdapter,
        (vec![
            &env,
            Source { token: xlm.clone(), feed: feed_id.clone(), symbol: symbol_short!("XLM") },
            Source { token: usdc.clone(), feed: feed_id.clone(), symbol: symbol_short!("USDC") },
        ],),
    );
    let owner = Address::generate(&env);
    let desk_id = env.register(Desk, (owner.clone(), oracle, 10u32, 900u64));
    let desk = DeskClient::new(&env, &desk_id);
    desk.add_token(&xlm);
    desk.add_token(&usdc);
    StellarAssetClient::new(&env, &xlm).mint(&owner, &1_000_000_0000000);
    StellarAssetClient::new(&env, &usdc).mint(&owner, &100_000_0000000);
    desk.deposit(&xlm, &1_000_000_0000000);
    desk.deposit(&usdc, &100_000_0000000);
    T { env, feed, desk, xlm, usdc, owner }
}

#[test]
fn quotes_at_the_oracle_price_minus_ten_bps() {
    let t = setup();
    // 120 USDC -> 1000 XLM gross, 999 after 10 bps
    assert_eq!(t.desk.quote(&t.usdc, &t.xlm, &120_0000000), 999_0000000);
    assert_eq!(t.desk.quote(&t.xlm, &t.usdc, &1000_0000000), 119_8800000);
}

#[test]
fn swaps_the_unbooked_balance_and_books_reserves() {
    let t = setup();
    let user = Address::generate(&t.env);
    StellarAssetClient::new(&t.env, &t.usdc).mint(&user, &120_0000000);
    TokenClient::new(&t.env, &t.usdc).transfer(&user, &t.desk.address, &120_0000000);
    let out = t.desk.swap(&t.usdc, &t.xlm, &999_0000000, &user);
    assert_eq!(out, 999_0000000);
    assert_eq!(TokenClient::new(&t.env, &t.xlm).balance(&user), 999_0000000);
    assert_eq!(t.desk.reserve(&t.usdc), 100_120_0000000);
    assert_eq!(t.desk.reserve(&t.xlm), 1_000_000_0000000 - 999_0000000);
    // nothing new sent: a second swap has no input
    assert_eq!(t.desk.try_swap(&t.usdc, &t.xlm, &0, &user), Err(Ok(err(Error::NothingIn))));
}

#[test]
fn enforces_min_out_and_inventory() {
    let t = setup();
    let user = Address::generate(&t.env);
    StellarAssetClient::new(&t.env, &t.usdc).mint(&user, &1_000_000_0000000);
    TokenClient::new(&t.env, &t.usdc).transfer(&user, &t.desk.address, &120_0000000);
    assert_eq!(t.desk.try_swap(&t.usdc, &t.xlm, &1000_0000000, &user), Err(Ok(err(Error::Slippage))));
    // 200k USDC would need 1.66M XLM; the desk holds 1M
    TokenClient::new(&t.env, &t.usdc).transfer(&user, &t.desk.address, &200_000_0000000);
    assert_eq!(t.desk.try_swap(&t.usdc, &t.xlm, &0, &user), Err(Ok(err(Error::Inventory))));
}

#[test]
fn refuses_to_trade_on_a_stale_price() {
    let t = setup();
    t.env.ledger().set_timestamp(1_800_000_000 + 901);
    assert_eq!(t.desk.try_quote(&t.usdc, &t.xlm, &1_0000000), Err(Ok(err(Error::StaleOracle))));
    t.feed.set(&symbol_short!("XLM"), &XLM_P);
    t.feed.set(&symbol_short!("USDC"), &USD_P);
    assert!(t.desk.try_quote(&t.usdc, &t.xlm, &1_0000000).is_ok());
}

#[test]
fn flash_loan_receiver_needs_a_primed_route() {
    let t = setup();
    let fund = Address::generate(&t.env);
    assert_eq!(t.desk.try_exec_op(&fund, &t.usdc, &1, &0), Err(Ok(err(Error::NoRoute))));
    StellarAssetClient::new(&t.env, &t.usdc).mint(&t.desk.address, &12_0000000); // the "pool" pays in
    t.desk.prime(&fund, &t.xlm, &0);
    t.desk.exec_op(&fund, &t.usdc, &12_0000000, &0);
    assert_eq!(TokenClient::new(&t.env, &t.xlm).balance(&fund), 99_9000000);
    // the route is single use
    assert_eq!(t.desk.try_exec_op(&fund, &t.usdc, &1, &0), Err(Ok(err(Error::NoRoute))));
}

#[test]
fn only_the_owner_moves_inventory() {
    let t = setup();
    t.env.set_auths(&[]);
    assert!(t.desk.try_withdraw(&t.xlm, &1, &t.owner).is_err());
}
