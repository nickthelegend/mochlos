//! The reporters sign outside this repo's Rust: packages/reporter/test/unit/ticks.test.ts compares its bytes with the same file.
extern crate std;
use super::*;
use soroban_sdk::{testutils::Ledger, Bytes, Map, String};

#[test]
fn a_reporter_signs_the_very_bytes_the_contract_checks() {
    let w = super::test::world();
    let env = w.env.clone();
    let testnet = env.crypto().sha256(&Bytes::from_slice(&env, b"Test SDF Network ; September 2015")).to_array();
    env.ledger().with_mut(|l| l.network_id = testnet);
    let at = Address::from_string(&String::from_str(&env, "CCK4ZISNVQWY66RZDG7PBHBWIHHNXGV7O4JGFLPK4AOVNL2PNJRHSRH7"));
    let prices = Map::from_array(
        &env,
        [(Symbol::new(&env, "SPY"), 73_200_000_000_000_000i128), (Symbol::new(&env, "QQQ"), 67_429_000_000_000_000i128)],
    );
    let bytes = env.as_contract(&env.register_at(&at, Trade, (&w.admin, &w.usdc.address, &w.feed.address)), || ticks::message(&env, 1_798_117_040, &prices));
    let hex: std::string::String = bytes.iter().map(|b| std::format!("{b:02x}")).collect();
    assert_eq!(hex, include_str!("message.hex").trim());
}
