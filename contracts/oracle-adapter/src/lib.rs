//! Reflector -> Blend oracle adapter.
//!
//! Blend's pool asks its oracle for `lastprice(Asset::Stellar(token))`.
//! Reflector's testnet feeds key prices by ticker (`Asset::Other("XLM")`,
//! `Asset::Other("XAU")`). This adapter maps each pool token to one Reflector
//! feed and ticker, fixed at deploy time, and passes the price through
//! untouched. There is no admin and no way to set a price: every number Blend
//! sees is Reflector's.
#![no_std]

use mochlos_common::{Asset, PriceData, PriceFeedClient, PRICE_DECIMALS};
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, symbol_short, Address, Env, Symbol, Vec,
};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Source {
    /// Token contract the pool lends (SAC address).
    pub token: Address,
    /// Reflector feed contract.
    pub feed: Address,
    /// Ticker on that feed.
    pub symbol: Symbol,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Sources,
    Src(Address),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Error {
    /// A feed does not publish USD prices with 14 decimals.
    FeedFormat = 1,
    /// The same token was mapped twice.
    Duplicate = 2,
    /// The feed has never published this ticker.
    UnknownTicker = 3,
}

const TTL: u32 = 535_680; // ~31 days

#[contract]
pub struct OracleAdapter;

#[contractimpl]
impl OracleAdapter {
    pub fn __constructor(env: Env, sources: Vec<Source>) {
        for s in sources.iter() {
            let feed = PriceFeedClient::new(&env, &s.feed);
            if feed.decimals() != PRICE_DECIMALS || feed.base() != Asset::Other(symbol_short!("USD")) {
                panic_with_error!(&env, Error::FeedFormat);
            }
            if feed.lastprice(&Asset::Other(s.symbol.clone())).is_none() {
                panic_with_error!(&env, Error::UnknownTicker);
            }
            let key = Key::Src(s.token.clone());
            if env.storage().instance().has(&key) {
                panic_with_error!(&env, Error::Duplicate);
            }
            env.storage().instance().set(&key, &s);
        }
        env.storage().instance().set(&Key::Sources, &sources);
        env.storage().instance().extend_ttl(TTL, TTL);
    }

    pub fn base(_env: Env) -> Asset {
        Asset::Other(symbol_short!("USD"))
    }

    pub fn decimals(_env: Env) -> u32 {
        PRICE_DECIMALS
    }

    pub fn resolution(_env: Env) -> u32 {
        300
    }

    pub fn sources(env: Env) -> Vec<Source> {
        env.storage().instance().get(&Key::Sources).unwrap()
    }

    pub fn assets(env: Env) -> Vec<Asset> {
        let mut out = Vec::new(&env);
        for s in Self::sources(env.clone()).iter() {
            out.push_back(Asset::Stellar(s.token));
        }
        out
    }

    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let s = source(&env, &asset)?;
        PriceFeedClient::new(&env, &s.feed).lastprice(&Asset::Other(s.symbol))
    }

    pub fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let s = source(&env, &asset)?;
        PriceFeedClient::new(&env, &s.feed).price(&Asset::Other(s.symbol), &timestamp)
    }

    pub fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        let s = source(&env, &asset)?;
        PriceFeedClient::new(&env, &s.feed).prices(&Asset::Other(s.symbol), &records)
    }

    /// Anyone may keep the adapter alive.
    pub fn bump(env: Env) {
        env.storage().instance().extend_ttl(TTL, TTL);
    }
}

fn source(env: &Env, asset: &Asset) -> Option<Source> {
    match asset {
        Asset::Stellar(token) => env.storage().instance().get(&Key::Src(token.clone())),
        Asset::Other(_) => None,
    }
}

#[cfg(test)]
mod test;
