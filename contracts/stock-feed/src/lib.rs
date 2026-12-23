//! Prices of tokenized stocks and ETFs (xStocks), signed by three reporters.
//!
//! Each reporter has its own key and reads one exchange. Every five minutes
//! somebody brings their signed reports here in one transaction. A price is
//! stored only when at least two reports are fresh and lie within 1% of each
//! other; what is stored is their median. Who sends the transaction doesn't
//! matter: a report that wasn't signed by a reporter is refused.
//!
//! It speaks SEP-40 like Reflector's feeds (USD, 14 decimals, one record per
//! 300 s), so the notes, the funds' adapter and Blend read it unchanged.
//!
//! The admin can add a ticker and replace a reporter. There is no call that
//! sets a price, changes a stored one or swaps this code.
#![no_std]

pub mod rule;

use mochlos_common::{Asset, PriceData, PRICE_DECIMALS};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, symbol_short, xdr::ToXdr,
    Address, Bytes, BytesN, Env, Map, Symbol, Vec,
};

/// One record per slot of this many seconds.
pub const SLOT: u64 = 300;
/// A report older than this doesn't count.
pub const FRESH: u64 = 300;
/// Newest records kept per ticker. The notes read 20 for the volatility.
pub const RECENT: u32 = 24;
/// Ledgers a slot stays readable by its time: two days.
const SLOT_TTL: u32 = 2 * DAY;
const DAY: u32 = 17_280;
const REPORTERS: u32 = 3;
const MAX_ASSETS: u32 = 24;
/// $1,000,000. Keeps every sum here and in the notes far from an overflow.
const MAX_PRICE: i128 = 100_000_000_000_000_000_000;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reporter {
    /// The exchange it reads.
    pub name: Symbol,
    /// Its ed25519 public key.
    pub key: BytesN<32>,
    /// Time of its last report that was used.
    pub last: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Report {
    /// Name of the reporter.
    pub by: Symbol,
    /// When its exchange showed these prices.
    pub at: u64,
    /// USD, 14 decimals. A ticker the exchange had no good price for is left out.
    pub prices: Map<Symbol, i128>,
    /// Over `message(at, prices)`.
    pub sig: BytesN<64>,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Reporters,
    Assets,
    /// First slot ever stored for a ticker.
    Since(Symbol),
    /// The newest records of a ticker, newest first.
    Recent(Symbol),
    /// Every price of one slot (temporary).
    Slot(u64),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Error {
    /// There are always exactly three reporters.
    ThreeReporters = 1,
    /// Two reporters would share a name or a key.
    SameReporter = 2,
    UnknownReporter = 3,
    /// The same reporter twice in one call.
    Repeat = 4,
    /// Not newer than this reporter's last report.
    NotNewer = 5,
    /// Later than the ledger's time.
    Future = 6,
    /// Zero, below zero, or above a million dollars.
    BadPrice = 7,
    UnknownTicker = 8,
    /// The reports belong to different slots.
    MixedSlots = 9,
    /// Fewer than two fresh reports.
    TooFew = 10,
    /// No ticker has a new price that enough reporters agree on.
    NothingAgreed = 11,
    /// The ticker is listed already, or the list is full.
    BadTicker = 12,
}

/// What one slot stored. Who reported what is in the transaction itself.
#[contractevent(topics = ["mochlos", "stock_prices"])]
pub struct Stored {
    #[topic]
    pub slot: u64,
    pub prices: Map<Symbol, i128>,
}

#[contract]
pub struct StockFeed;

#[contractimpl]
impl StockFeed {
    /// `reporters` are three (name, public key) pairs.
    pub fn __constructor(env: Env, admin: Address, reporters: Vec<(Symbol, BytesN<32>)>, tickers: Vec<Symbol>) {
        if reporters.len() != REPORTERS {
            panic_with_error!(&env, Error::ThreeReporters);
        }
        let mut all = Vec::new(&env);
        for (name, key) in reporters.iter() {
            no_twin(&env, &all, &name, &key);
            all.push_back(Reporter { name, key, last: 0 });
        }
        let s = env.storage().instance();
        s.set(&Key::Admin, &admin);
        s.set(&Key::Reporters, &all);
        s.set(&Key::Assets, &Vec::<Symbol>::new(&env));
        for t in tickers.iter() {
            list(&env, t);
        }
    }

    // ------------------------------------------------------------ reporting

    /// The bytes a reporter signs: this feed on this network, the time and the prices.
    pub fn message(env: Env, at: u64, prices: Map<Symbol, i128>) -> Bytes {
        (Symbol::new(&env, "mochlos_stock_feed"), env.ledger().network_id(), env.current_contract_address(), at, prices)
            .to_xdr(&env)
    }

    /// Stores one slot from the reporters' signed reports and returns what was stored. A ticker without two reports that
    /// agree is left out. Anyone may send it.
    pub fn submit(env: Env, reports: Vec<Report>) -> Map<Symbol, i128> {
        let now = env.ledger().timestamp();
        let tickers = tickers(&env);
        let mut reporters = Self::reporters(env.clone());
        let mut used = [false; REPORTERS as usize];
        let mut slot = 0;
        let mut fresh: Vec<Map<Symbol, i128>> = Vec::new(&env);
        for r in reports.iter() {
            let Some(i) = reporters.iter().position(|x| x.name == r.by) else {
                panic_with_error!(&env, Error::UnknownReporter);
            };
            let mut who = reporters.get_unchecked(i as u32);
            if used[i] {
                panic_with_error!(&env, Error::Repeat);
            }
            if r.at > now {
                panic_with_error!(&env, Error::Future);
            }
            if r.at <= who.last {
                panic_with_error!(&env, Error::NotNewer);
            }
            env.crypto().ed25519_verify(&who.key, &Self::message(env.clone(), r.at, r.prices.clone()), &r.sig);
            for (ticker, price) in r.prices.iter() {
                if !tickers.contains(&ticker) {
                    panic_with_error!(&env, Error::UnknownTicker);
                }
                if price <= 0 || price > MAX_PRICE {
                    panic_with_error!(&env, Error::BadPrice);
                }
            }
            used[i] = true;
            who.last = r.at;
            reporters.set(i as u32, who);
            if now - r.at >= FRESH {
                continue;
            }
            let of = r.at / SLOT * SLOT;
            if !fresh.is_empty() && of != slot {
                panic_with_error!(&env, Error::MixedSlots);
            }
            slot = of;
            fresh.push_back(r.prices);
        }
        if fresh.len() < 2 {
            panic_with_error!(&env, Error::TooFew);
        }

        let mut stored = Map::new(&env);
        for ticker in tickers.iter() {
            if let Some(price) = settle(&env, &ticker, slot, &fresh) {
                stored.set(ticker, price);
            }
        }
        if stored.is_empty() {
            panic_with_error!(&env, Error::NothingAgreed);
        }
        let key = Key::Slot(slot);
        let mut all: Map<Symbol, i128> = env.storage().temporary().get(&key).unwrap_or(Map::new(&env));
        for (ticker, price) in stored.iter() {
            all.set(ticker, price);
        }
        env.storage().temporary().set(&key, &all);
        env.storage().temporary().extend_ttl(&key, SLOT_TTL, SLOT_TTL);
        env.storage().instance().set(&Key::Reporters, &reporters);
        env.storage().instance().extend_ttl(DAY, 31 * DAY);
        Stored { slot, prices: stored.clone() }.publish(&env);
        stored
    }

    // ------------------------------------------------------------ SEP-40

    pub fn base(_env: Env) -> Asset {
        Asset::Other(symbol_short!("USD"))
    }

    pub fn decimals(_env: Env) -> u32 {
        PRICE_DECIMALS
    }

    pub fn resolution(_env: Env) -> u32 {
        SLOT as u32
    }

    pub fn assets(env: Env) -> Vec<Asset> {
        let mut out = Vec::new(&env);
        for t in tickers(&env).iter() {
            out.push_back(Asset::Other(t));
        }
        out
    }

    /// The newest stored price, however old it is. Its time says how old: the caller decides.
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        recent(&env, &asset)?.first()
    }

    /// The price of exactly this slot, for two days.
    pub fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let Asset::Other(ticker) = asset else { return None };
        let price = Self::slot(env, timestamp)?.get(ticker)?;
        Some(PriceData { price, timestamp })
    }

    /// Up to `records` of the newest records, newest first.
    pub fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        let all = recent(&env, &asset)?;
        Some(all.slice(0..records.min(all.len())))
    }

    // ------------------------------------------------------------ more reads

    /// Every price of one slot, for two days.
    pub fn slot(env: Env, timestamp: u64) -> Option<Map<Symbol, i128>> {
        env.storage().temporary().get(&Key::Slot(timestamp))
    }

    /// The first slot this feed ever stored for a ticker.
    pub fn since(env: Env, ticker: Symbol) -> Option<u64> {
        env.storage().instance().get(&Key::Since(ticker))
    }

    pub fn reporters(env: Env) -> Vec<Reporter> {
        env.storage().instance().get(&Key::Reporters).unwrap()
    }

    pub fn admin(env: Env) -> Address {
        env.storage().instance().get(&Key::Admin).unwrap()
    }

    // ------------------------------------------------------------ admin

    pub fn add_ticker(env: Env, ticker: Symbol) {
        Self::admin(env.clone()).require_auth();
        list(&env, ticker);
    }

    /// Puts a new exchange or a new key in the place of `old`.
    pub fn replace_reporter(env: Env, old: Symbol, name: Symbol, key: BytesN<32>) {
        Self::admin(env.clone()).require_auth();
        let mut all = Self::reporters(env.clone());
        let Some(i) = all.iter().position(|x| x.name == old) else {
            panic_with_error!(&env, Error::UnknownReporter);
        };
        all.remove(i as u32);
        no_twin(&env, &all, &name, &key);
        all.insert(i as u32, Reporter { name, key, last: 0 });
        env.storage().instance().set(&Key::Reporters, &all);
    }
}

// ------------------------------------------------------------------ helpers

/// Stores the slot's price of one ticker if enough reports agree on it.
fn settle(env: &Env, ticker: &Symbol, slot: u64, fresh: &Vec<Map<Symbol, i128>>) -> Option<i128> {
    let mut said = [0i128; REPORTERS as usize];
    let mut n = 0;
    for prices in fresh.iter() {
        if let Some(p) = prices.get(ticker.clone()) {
            said[n] = p;
            n += 1;
        }
    }
    let agreed = rule::agree(&mut said[..n])?;
    let key = Key::Recent(ticker.clone());
    let store = env.storage().persistent();
    let mut all: Vec<PriceData> = store.get(&key).unwrap_or(Vec::new(env));
    match all.first() {
        // a stored slot is final, and time only runs forward
        Some(last) if last.timestamp >= slot => return None,
        Some(last) if rule::jumps(last.price, agreed.price) && !agreed.all => return None,
        Some(_) => {}
        None => env.storage().instance().set(&Key::Since(ticker.clone()), &slot),
    }
    all.push_front(PriceData { price: agreed.price, timestamp: slot });
    if all.len() > RECENT {
        all.pop_back();
    }
    store.set(&key, &all);
    store.extend_ttl(&key, DAY, 31 * DAY);
    Some(agreed.price)
}

fn recent(env: &Env, asset: &Asset) -> Option<Vec<PriceData>> {
    match asset {
        Asset::Other(ticker) => env.storage().persistent().get(&Key::Recent(ticker.clone())),
        Asset::Stellar(_) => None,
    }
}

fn tickers(env: &Env) -> Vec<Symbol> {
    env.storage().instance().get(&Key::Assets).unwrap()
}

fn list(env: &Env, ticker: Symbol) {
    let mut all = tickers(env);
    if all.contains(&ticker) || all.len() >= MAX_ASSETS {
        panic_with_error!(env, Error::BadTicker);
    }
    all.push_back(ticker);
    env.storage().instance().set(&Key::Assets, &all);
}

fn no_twin(env: &Env, others: &Vec<Reporter>, name: &Symbol, key: &BytesN<32>) {
    if others.iter().any(|r| r.name == *name || r.key == *key) {
        panic_with_error!(env, Error::SameReporter);
    }
}

#[cfg(test)]
mod test;
