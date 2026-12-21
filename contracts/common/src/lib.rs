//! Shared types for the Mochlos contracts: the SEP-40 price feed interface
//! (Reflector speaks it, Blend's pool calls it), fixed-point helpers and the
//! oracle freshness rule every contract applies.
#![no_std]

use soroban_sdk::{contractclient, contracttype, Address, Env, Symbol, Vec};

pub mod lever;

/// SEP-40 asset key. Reflector's external and FX feeds key prices by
/// `Other(symbol)`; Blend's pool asks for `Stellar(token address)`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contractclient(name = "PriceFeedClient")]
pub trait PriceFeed {
    fn base(env: Env) -> Asset;
    fn decimals(env: Env) -> u32;
    fn resolution(env: Env) -> u32;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData>;
    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>>;
}

/// Every Mochlos contract prices in USD with 14 decimals (Reflector's format).
pub const PRICE_DECIMALS: u32 = 14;
pub const PRICE_SCALAR: i128 = 100_000_000_000_000;
/// Token amounts (XLM, USDC and the stand-in assets) all use 7 decimals.
pub const SCALAR_7: i128 = 10_000_000;
pub const BPS: i128 = 10_000;

/// USD value with 7 decimals of `amount` (7 decimals) at `price` (14 decimals).
pub fn value_of(amount: i128, price: i128) -> i128 {
    mul_div_floor(amount, price, PRICE_SCALAR)
}

/// Token amount (7 decimals) worth `value` USD (7 decimals) at `price`.
pub fn amount_for(value: i128, price: i128) -> i128 {
    mul_div_floor(value, PRICE_SCALAR, price)
}

pub fn mul_div_floor(a: i128, b: i128, c: i128) -> i128 {
    let r = a.checked_mul(b).expect("mul overflow");
    let q = r / c;
    if (r % c != 0) && ((r < 0) != (c < 0)) {
        q - 1
    } else {
        q
    }
}

pub fn mul_div_ceil(a: i128, b: i128, c: i128) -> i128 {
    let r = a.checked_mul(b).expect("mul overflow");
    let q = r / c;
    if (r % c != 0) && ((r < 0) == (c < 0)) {
        q + 1
    } else {
        q
    }
}

/// Reads `lastprice(asset)` and returns the price only if it is positive and
/// no older than `max_age` seconds; `None` means "stale or missing".
pub fn fresh_price(env: &Env, feed: &Address, asset: &Asset, max_age: u64) -> Option<i128> {
    let p = PriceFeedClient::new(env, feed).lastprice(asset)?;
    let now = env.ledger().timestamp();
    if p.price <= 0 || p.timestamp.saturating_add(max_age) < now {
        return None;
    }
    Some(p.price)
}

#[cfg(feature = "testutils")]
pub mod testfeed;
