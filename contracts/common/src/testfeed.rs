//! Unit-test stand-in for a Reflector feed, used only inside the Soroban test
//! host (`cargo test`). It speaks the same SEP-40 interface and lets a test
//! move the price and the clock. Testnet runs use the real Reflector feeds.
use crate::{Asset, PriceData};
use soroban_sdk::{contract, contractimpl, contracttype, symbol_short, Env, Map, Symbol, Vec};

#[contracttype]
enum K {
    P(Symbol),
    H(Symbol),
}

#[contract]
pub struct TestFeed;

#[contractimpl]
impl TestFeed {
    /// Records `price` for `symbol` at the current ledger time (rounded down to 300 s).
    pub fn set(env: Env, symbol: Symbol, price: i128) {
        let ts = env.ledger().timestamp() / 300 * 300;
        Self::set_at(env, symbol, price, ts);
    }

    pub fn set_at(env: Env, symbol: Symbol, price: i128, timestamp: u64) {
        let p = PriceData { price, timestamp };
        env.storage().instance().set(&K::P(symbol.clone()), &p);
        let mut h: Map<u64, i128> = env.storage().instance().get(&K::H(symbol.clone())).unwrap_or(Map::new(&env));
        h.set(timestamp, price);
        env.storage().instance().set(&K::H(symbol), &h);
    }

    pub fn base(_env: Env) -> Asset {
        Asset::Other(symbol_short!("USD"))
    }
    pub fn decimals(_env: Env) -> u32 {
        14
    }
    pub fn resolution(_env: Env) -> u32 {
        300
    }
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        match asset {
            Asset::Other(s) => env.storage().instance().get(&K::P(s)),
            Asset::Stellar(_) => None,
        }
    }
    pub fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let Asset::Other(s) = asset else { return None };
        let h: Map<u64, i128> = env.storage().instance().get(&K::H(s))?;
        h.get(timestamp).map(|price| PriceData { price, timestamp })
    }
    pub fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        let Asset::Other(s) = asset else { return None };
        let h: Map<u64, i128> = env.storage().instance().get(&K::H(s))?;
        let mut out = Vec::new(&env);
        let keys = h.keys();
        let n = keys.len();
        let mut i = n;
        while i > 0 && out.len() < records {
            i -= 1;
            let ts = keys.get(i).unwrap();
            out.push_back(PriceData { price: h.get(ts).unwrap(), timestamp: ts });
        }
        Some(out)
    }
}
