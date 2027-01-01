//! Checks the reporters' signatures on a tick and reads a price out of it.
use crate::math::{agree, AHEAD, ALL_THREE, TICK};
use crate::{panic_with_error, Error, Signer, Tick};
use soroban_sdk::{contractclient, contracttype, xdr::ToXdr, Address, Bytes, BytesN, Env, Map, Symbol, Vec};

/// $0.01 and $1,000,000. Anything else is a reporter's mistake and counts as no price.
pub const MIN_PRICE: i128 = 1_000_000_000_000;
pub const MAX_PRICE: i128 = 100_000_000_000_000_000_000;

/// As the list of reporters keeps them (contracts/reporters). The stock feed's look the same.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reporter {
    pub name: Symbol,
    pub key: BytesN<32>,
    pub last: u64,
}

#[contractclient(name = "FeedClient")]
pub trait Feed {
    fn reporters(env: Env) -> Vec<Reporter>;
}

/// The bytes a reporter signs for a tick. The first word and the contract's address keep it apart from the stock feed's
/// five-minute reports, and from every other copy of this contract, the first version among them.
pub fn message(env: &Env, at: u64, prices: &Map<Symbol, i128>) -> Bytes {
    (Symbol::new(env, "mochlos_tick"), env.ledger().network_id(), env.current_contract_address(), at, prices.clone())
        .to_xdr(env)
}

/// A tick whose signatures are checked.
pub struct Heard {
    said: Vec<Map<Symbol, i128>>,
}

/// What the exchanges agree on: the middle one of three, or both of two.
#[derive(Clone, Copy)]
pub struct Price {
    low: i128,
    high: i128,
}

impl Price {
    /// Two prices count as the one that is worse for whoever asked. So pushing one thin book gains nothing, and nobody gets a
    /// better price than the middle of all three by leaving a report out.
    pub fn to_open(self, long: bool) -> i128 {
        if long { self.high } else { self.low }
    }
    pub fn to_close(self, long: bool) -> i128 {
        if long { self.low } else { self.high }
    }
}

/// The reporters as the list names them now.
pub fn signers(env: &Env, feed: &Address) -> Vec<Signer> {
    let mut out = Vec::new(env);
    for r in FeedClient::new(env, feed).reporters().iter() {
        out.push_back(Signer { name: r.name, key: r.key });
    }
    out
}

/// Refuses a tick that isn't one, is from the future, or carries a word that none of `known` signed.
pub fn hear(env: &Env, known: &Vec<Signer>, tick: &Tick) -> Heard {
    let now = env.ledger().timestamp();
    if tick.at % TICK != 0 {
        panic_with_error!(env, Error::WrongTick);
    }
    if tick.at > now + AHEAD {
        panic_with_error!(env, Error::NotFresh);
    }
    let mut said = Vec::new(env);
    let mut heard: Vec<Symbol> = Vec::new(env);
    for r in tick.reports.iter() {
        let Some(who) = known.iter().find(|x| x.name == r.by) else {
            panic_with_error!(env, Error::UnknownReporter);
        };
        if heard.contains(&r.by) {
            panic_with_error!(env, Error::Repeat);
        }
        env.crypto().ed25519_verify(&who.key, &message(env, tick.at, &r.prices), &r.sig);
        heard.push_back(r.by);
        said.push_back(r.prices);
    }
    if said.len() < known.len() && now < tick.at + ALL_THREE {
        panic_with_error!(env, Error::TwoTooEarly);
    }
    Heard { said }
}

impl Heard {
    /// Three exchanges are read for a ticker at the most. More prices than that are nobody's choice to pick from: then none counts.
    pub fn price(&self, ticker: &Symbol, tolerance_bps: u32) -> Option<Price> {
        let mut prices = [0i128; 3];
        let mut n = 0;
        for one in self.said.iter() {
            match one.get(ticker.clone()) {
                Some(p) if (MIN_PRICE..=MAX_PRICE).contains(&p) => {
                    if n == prices.len() {
                        return None;
                    }
                    prices[n] = p;
                    n += 1;
                }
                _ => {}
            }
        }
        let (low, high) = agree(&mut prices[..n], tolerance_bps)?;
        Some(Price { low, high })
    }
}
