//! Swap desk: the swap leg of every Mochlos fund.
//!
//! A leverage fund has to turn borrowed USDC into XLM (or gold) and back.
//! Testnet has no deep XLM/USDC market a Soroban contract can call at the
//! oracle price, so this desk quotes every swap at the Reflector price (through
//! the same adapter the Blend pool uses) plus a fixed fee, from inventory its
//! owner deposits. On testnet that owner, the only liquidity provider, is the
//! Mochlos team; on mainnet this leg would route through a DEX aggregator.
//!
//! Swaps are "pay first, then call" (Uniswap v2 style): the desk keeps
//! booked reserves and treats any balance above them as the input. It also
//! receives Blend v2 flash loans (`exec_op`), so a fund can borrow, swap and
//! post collateral in one Blend call.
#![no_std]

use mochlos_common::{fresh_price, mul_div_floor, Asset, BPS};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token::TokenClient, Address,
    Env, Vec,
};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub owner: Address,
    /// SEP-40 oracle keyed by token address (the Reflector adapter).
    pub oracle: Address,
    pub fee_bps: u32,
    /// Oldest oracle price (seconds) the desk will trade on.
    pub max_age: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Route {
    pub token_out: Address,
    pub min_out: i128,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Config,
    Tokens,
    Reserve(Address),
    Route(Address),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Error {
    UnknownToken = 1,
    StaleOracle = 2,
    NothingIn = 3,
    Slippage = 4,
    Inventory = 5,
    NoRoute = 6,
    BadAmount = 7,
    SameToken = 8,
}

#[contractevent(topics = ["mochlos", "swap"])]
pub struct Swapped {
    #[topic]
    pub to: Address,
    pub token_in: Address,
    pub token_out: Address,
    pub amount_in: i128,
    pub amount_out: i128,
}

#[contractevent(topics = ["mochlos", "inventory"])]
pub struct Inventory {
    #[topic]
    pub token: Address,
    pub delta: i128,
    pub reserve: i128,
}

const TTL: u32 = 535_680;

#[contract]
pub struct Desk;

#[contractimpl]
impl Desk {
    pub fn __constructor(env: Env, owner: Address, oracle: Address, fee_bps: u32, max_age: u64) {
        assert!(fee_bps < 1_000, "fee too high");
        env.storage().instance().set(&Key::Config, &Config { owner, oracle, fee_bps, max_age });
        env.storage().instance().set(&Key::Tokens, &Vec::<Address>::new(&env));
        env.storage().instance().extend_ttl(TTL, TTL);
    }

    pub fn config(env: Env) -> Config {
        cfg(&env)
    }

    pub fn fee_bps(env: Env) -> u32 {
        cfg(&env).fee_bps
    }

    pub fn tokens(env: Env) -> Vec<Address> {
        env.storage().instance().get(&Key::Tokens).unwrap()
    }

    pub fn reserve(env: Env, token: Address) -> i128 {
        env.storage().instance().get(&Key::Reserve(token)).unwrap_or(0)
    }

    pub fn add_token(env: Env, token: Address) {
        cfg(&env).owner.require_auth();
        let mut t = Self::tokens(env.clone());
        if !t.contains(&token) {
            t.push_back(token.clone());
            env.storage().instance().set(&Key::Tokens, &t);
            env.storage().instance().set(&Key::Reserve(token), &0i128);
        }
        bump(&env);
    }

    /// Owner adds inventory.
    pub fn deposit(env: Env, token: Address, amount: i128) {
        let c = cfg(&env);
        c.owner.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        let r = known_reserve(&env, &token);
        TokenClient::new(&env, &token).transfer(&c.owner, &env.current_contract_address(), &amount);
        set_reserve(&env, &token, r + amount);
        Inventory { token, delta: amount, reserve: r + amount }.publish(&env);
    }

    /// Owner takes inventory back.
    pub fn withdraw(env: Env, token: Address, amount: i128, to: Address) {
        let c = cfg(&env);
        c.owner.require_auth();
        let r = known_reserve(&env, &token);
        if amount <= 0 || amount > r {
            panic_with_error!(&env, Error::BadAmount);
        }
        set_reserve(&env, &token, r - amount);
        TokenClient::new(&env, &token).transfer(&env.current_contract_address(), &to, &amount);
        Inventory { token, delta: -amount, reserve: r - amount }.publish(&env);
    }

    /// Output for `amount_in` at the oracle price minus the fee. Panics on a stale price.
    pub fn quote(env: Env, token_in: Address, token_out: Address, amount_in: i128) -> i128 {
        quote(&env, &cfg(&env), &token_in, &token_out, amount_in)
    }

    /// Swaps every unbooked unit of `token_in` the desk holds (sent just before
    /// this call) into `token_out`, paid to `to`.
    pub fn swap(env: Env, token_in: Address, token_out: Address, min_out: i128, to: Address) -> i128 {
        swap(&env, &token_in, &token_out, min_out, &to)
    }

    /// A fund names the token it wants back from its next flash loan.
    pub fn prime(env: Env, caller: Address, token_out: Address, min_out: i128) {
        caller.require_auth();
        let key = Key::Route(caller);
        env.storage().temporary().set(&key, &Route { token_out, min_out });
        env.storage().temporary().extend_ttl(&key, 100, 100);
    }

    /// Blend v2 flash-loan receiver. The pool has already sent `amount` of
    /// `token` here; the desk swaps it (plus anything the caller prepaid) into
    /// the token the caller primed and sends it to the caller.
    pub fn exec_op(env: Env, caller: Address, token: Address, _amount: i128, _fee: i128) {
        let key = Key::Route(caller.clone());
        let route: Route = match env.storage().temporary().get(&key) {
            Some(r) => r,
            None => panic_with_error!(&env, Error::NoRoute),
        };
        env.storage().temporary().remove(&key);
        swap(&env, &token, &route.token_out, route.min_out, &caller);
    }

    pub fn bump(env: Env) {
        bump(&env);
    }
}

fn cfg(env: &Env) -> Config {
    env.storage().instance().get(&Key::Config).unwrap()
}

fn bump(env: &Env) {
    env.storage().instance().extend_ttl(TTL, TTL);
}

fn known_reserve(env: &Env, token: &Address) -> i128 {
    match env.storage().instance().get(&Key::Reserve(token.clone())) {
        Some(r) => r,
        None => panic_with_error!(env, Error::UnknownToken),
    }
}

fn set_reserve(env: &Env, token: &Address, v: i128) {
    env.storage().instance().set(&Key::Reserve(token.clone()), &v);
    bump(env);
}

fn quote(env: &Env, c: &Config, token_in: &Address, token_out: &Address, amount_in: i128) -> i128 {
    if token_in == token_out {
        panic_with_error!(env, Error::SameToken);
    }
    known_reserve(env, token_in);
    known_reserve(env, token_out);
    let p_in = fresh_price(env, &c.oracle, &Asset::Stellar(token_in.clone()), c.max_age)
        .unwrap_or_else(|| panic_with_error!(env, Error::StaleOracle));
    let p_out = fresh_price(env, &c.oracle, &Asset::Stellar(token_out.clone()), c.max_age)
        .unwrap_or_else(|| panic_with_error!(env, Error::StaleOracle));
    let gross = mul_div_floor(amount_in, p_in, p_out);
    mul_div_floor(gross, BPS - c.fee_bps as i128, BPS)
}

fn swap(env: &Env, token_in: &Address, token_out: &Address, min_out: i128, to: &Address) -> i128 {
    let c = cfg(env);
    let r_in = known_reserve(env, token_in);
    let r_out = known_reserve(env, token_out);
    let bal = TokenClient::new(env, token_in).balance(&env.current_contract_address());
    let amount_in = bal - r_in;
    if amount_in <= 0 {
        panic_with_error!(env, Error::NothingIn);
    }
    let out = quote(env, &c, token_in, token_out, amount_in);
    if out < min_out || out <= 0 {
        panic_with_error!(env, Error::Slippage);
    }
    if out > r_out {
        panic_with_error!(env, Error::Inventory);
    }
    set_reserve(env, token_in, bal);
    set_reserve(env, token_out, r_out - out);
    TokenClient::new(env, token_out).transfer(&env.current_contract_address(), to, &out);
    Swapped { to: to.clone(), token_in: token_in.clone(), token_out: token_out.clone(), amount_in, amount_out: out }
        .publish(env);
    out
}

#[cfg(test)]
mod test;
