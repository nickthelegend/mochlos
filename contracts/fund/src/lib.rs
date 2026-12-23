//! Mochlos leverage fund: a SEP-41 token that stays near a fixed leverage.
//!
//! Each fund is one position in a Blend v2 pool:
//! * a long fund (3x XLM, 2x gold) posts the risk asset as collateral and
//!   borrows USDC;
//! * an inverse fund (-2x XLM) posts USDC and borrows the risk asset.
//!
//! Shares mint and redeem at NAV = collateral value - debt value, priced by
//! Reflector through the same adapter the pool uses. The swap leg is the
//! Mochlos desk, reached through Blend's flash loan so that borrowing,
//! swapping and posting collateral happen in one pool call.
//!
//! Leverage is kept inside a band (3x fund: 2.85-3.15). Anyone may call
//! `rebalance` once leverage leaves the band, or once `period` has passed and
//! it drifted by at least `min_drift_bps`; the caller earns `crank_bps` of the
//! value the crank trades. Past the ripcord (3.6x) anyone may pull `ripcord`,
//! which pays a cut of NAV. In wind-down no new shares mint, anyone may
//! `unwind` the debt, and holders redeem pro rata.
#![no_std]

use mochlos_common::{
    amount_for, fresh_price,
    lever::{self, Due, Rules},
    mul_div_ceil, mul_div_floor, value_of, Asset, BPS, SCALAR_7,
};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, symbol_short,
    token::TokenClient, vec, Address, Env, String, Symbol, Vec,
};

pub mod blend {
    soroban_sdk::contractimport!(file = "../vendor/blend/lendingPoolV2.wasm");
}
pub mod desk {
    use soroban_sdk::{contractclient, Address, Env};
    #[contractclient(name = "Client")]
    pub trait Desk {
        fn quote(env: Env, token_in: Address, token_out: Address, amount_in: i128) -> i128;
        fn prime(env: Env, caller: Address, token_out: Address, min_out: i128);
        fn fee_bps(env: Env) -> u32;
    }
}

use blend::{FlashLoan, Request};

const SCALAR_12: i128 = 1_000_000_000_000;
const SUPPLY_COLLATERAL: u32 = 2;
const WITHDRAW_COLLATERAL: u32 = 3;
const BORROW: u32 = 4;
const REPAY: u32 = 5;
const DUST: i128 = 10;
const TTL: u32 = 535_680;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    pub pool: Address,
    pub desk: Address,
    /// SEP-40 oracle keyed by token address (the Reflector adapter the pool uses).
    pub oracle: Address,
    pub usdc: Address,
    pub collateral: Address,
    pub debt: Address,
    /// true: exposure is the collateral (long). false: exposure is the debt (inverse).
    pub long: bool,
    /// Target |leverage|, 7 decimals (3x = 30_000_000).
    pub target: i128,
    pub band_lo: i128,
    pub band_hi: i128,
    pub ripcord: i128,
    /// Ripcord bounty in bps of NAV, paid in USDC to the caller.
    pub bounty_bps: u32,
    /// Crank bounty in bps of the USD value a `rebalance` trades, paid in USDC.
    pub crank_bps: u32,
    /// Seconds after the last crank when a drift inside the band may be re-centred.
    pub period: u64,
    /// Smallest drift from target (bps of target) a scheduled crank may trade.
    pub min_drift_bps: u32,
    /// Oldest Reflector price (seconds) the fund acts on.
    pub max_age: u64,
    pub name: String,
    pub symbol: String,
}

/// A priced snapshot of the fund. Values are USD with 7 decimals;
/// `leverage` is signed (inverse funds are negative), 7 decimals.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Snapshot {
    pub collateral: i128,
    pub debt: i128,
    pub idle_collateral: i128,
    pub idle_debt: i128,
    pub collateral_price: i128,
    pub debt_price: i128,
    pub collateral_value: i128,
    pub debt_value: i128,
    pub nav: i128,
    pub supply: i128,
    /// USD per share, 7 decimals.
    pub nav_per_share: i128,
    pub leverage: i128,
    pub price_time: u64,
    pub fresh: bool,
    pub wind_down: bool,
}

/// What a crank would do right now (read only).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CrankView {
    /// "ripcord", "band", "schedule" or "none".
    pub due: Symbol,
    /// true: the crank buys exposure. false: it sells.
    pub grow: bool,
    /// USD value it would trade, 7 decimals.
    pub trade: i128,
    /// USDC the caller would earn, 7 decimals.
    pub bounty: i128,
    /// Distance from target, bps of target.
    pub drift_bps: u32,
    pub last: u64,
    /// When a scheduled crank can next open.
    pub next: u64,
    pub fresh: bool,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Config,
    LastCrank,
    WindDown,
    Supply,
    Balance(Address),
    Allowance(Address, Address),
}

#[contracttype]
#[derive(Clone)]
pub struct AllowanceValue {
    pub amount: i128,
    pub live_until_ledger: u32,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Error {
    StaleOracle = 1,
    WindDown = 2,
    BadAmount = 3,
    Slippage = 4,
    InBand = 5,
    BelowRipcord = 6,
    NotWindDown = 7,
    Insolvent = 8,
    Balance = 9,
    Allowance = 10,
    NoPosition = 11,
    BadConfig = 12,
}

#[contractevent(topics = ["mochlos", "mint"])]
pub struct Minted {
    #[topic]
    pub to: Address,
    pub usdc_in: i128,
    pub shares: i128,
    pub nav_per_share: i128,
    pub leverage: i128,
}

#[contractevent(topics = ["mochlos", "redeem"])]
pub struct Redeemed {
    #[topic]
    pub from: Address,
    pub shares: i128,
    pub usdc_out: i128,
    pub nav_per_share: i128,
    pub leverage: i128,
}

#[contractevent(topics = ["mochlos", "rebalance"])]
pub struct Rebalanced {
    #[topic]
    pub kind: Symbol,
    pub caller: Address,
    pub leverage_before: i128,
    pub leverage_after: i128,
    pub bounty: i128,
}

#[contractevent(topics = ["mochlos", "winddown"])]
pub struct WindDownSet {
    pub on: bool,
}

// SEP-41 events
#[contractevent(topics = ["transfer"], data_format = "single-value")]
pub struct Transfer {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
}
#[contractevent(topics = ["mint"], data_format = "single-value")]
pub struct MintEv {
    #[topic]
    pub to: Address,
    pub amount: i128,
}
#[contractevent(topics = ["burn"], data_format = "single-value")]
pub struct Burn {
    #[topic]
    pub from: Address,
    pub amount: i128,
}
#[contractevent(topics = ["approve"])]
pub struct Approve {
    #[topic]
    pub from: Address,
    #[topic]
    pub spender: Address,
    pub amount: i128,
    pub live_until_ledger: u32,
}

#[contract]
pub struct Fund;

#[contractimpl]
impl Fund {
    pub fn __constructor(env: Env, config: Config) {
        let ok = config.target > SCALAR_7 / 2
            && config.band_lo < config.target
            && config.band_hi > config.target
            && config.ripcord > config.band_hi
            && config.bounty_bps <= 100
            && config.crank_bps <= 100
            && config.period >= 300
            && config.min_drift_bps >= 10
            && (config.collateral == config.usdc) != config.long
            && (config.debt == config.usdc) == config.long;
        if !ok {
            panic_with_error!(&env, Error::BadConfig);
        }
        env.storage().instance().set(&Key::Config, &config);
        env.storage().instance().set(&Key::WindDown, &false);
        env.storage().instance().set(&Key::Supply, &0i128);
        env.storage().instance().set(&Key::LastCrank, &env.ledger().timestamp());
        bump(&env);
    }

    pub fn config(env: Env) -> Config {
        cfg(&env)
    }

    /// Priced snapshot. Never panics on a stale price: `fresh` says whether
    /// the fund would act on it.
    pub fn snapshot(env: Env) -> Snapshot {
        snapshot(&env, &cfg(&env), false)
    }

    // ------------------------------------------------------------ mint/redeem

    /// Deposits `usdc_in` USDC and mints shares at NAV. The new equity is put
    /// to work at the target leverage in the same call.
    pub fn mint(env: Env, to: Address, usdc_in: i128, min_shares: i128) -> i128 {
        to.require_auth();
        let c = cfg(&env);
        if wind_down(&env) {
            panic_with_error!(&env, Error::WindDown);
        }
        if usdc_in <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        let before = snapshot(&env, &c, true);
        TokenClient::new(&env, &c.usdc).transfer(&to, &env.current_contract_address(), &usdc_in);

        let p_usdc = if c.long { before.debt_price } else { before.collateral_price };
        let equity = value_of(usdc_in, p_usdc);
        if c.long {
            // pay the deposit to the desk first; the flash loan adds the rest
            TokenClient::new(&env, &c.usdc).transfer(&env.current_contract_address(), &c.desk, &usdc_in);
            let borrow = amount_for(mul_div_floor(equity, c.target - SCALAR_7, SCALAR_7), before.debt_price);
            increase(&env, &c, usdc_in, borrow, 0, 0);
        } else {
            let borrow = amount_for(mul_div_floor(equity, c.target, SCALAR_7), before.debt_price);
            increase(&env, &c, 0, borrow, usdc_in, 0);
        }

        let after = snapshot(&env, &c, true);
        let added = after.nav - before.nav;
        let shares = if before.supply == 0 { added } else { mul_div_floor(added, before.supply, before.nav) };
        if shares <= 0 || shares < min_shares {
            panic_with_error!(&env, Error::Slippage);
        }
        mint_shares(&env, &to, shares);
        let s = snapshot(&env, &c, false);
        Minted { to, usdc_in, shares, nav_per_share: s.nav_per_share, leverage: s.leverage }.publish(&env);
        shares
    }

    /// Burns `shares` and pays the holder their share of NAV in USDC. Works
    /// in wind-down too.
    pub fn redeem(env: Env, from: Address, shares: i128, min_usdc: i128) -> i128 {
        from.require_auth();
        let c = cfg(&env);
        let s = snapshot(&env, &c, true);
        if shares <= 0 || shares > balance(&env, &from) {
            panic_with_error!(&env, Error::BadAmount);
        }
        let all = shares == s.supply;
        let coll_part = if all { s.collateral } else { mul_div_floor(s.collateral, shares, s.supply) };
        let debt_part = if all { s.debt } else { mul_div_ceil(s.debt, shares, s.supply) };
        let usdc = TokenClient::new(&env, &c.usdc);
        let before = usdc.balance(&env.current_contract_address());
        decrease(&env, &c, &s, coll_part, debt_part, 0, all);
        let mut out = usdc.balance(&env.current_contract_address()) - before;
        if all {
            // last holder also takes the idle dust
            out = usdc.balance(&env.current_contract_address());
            sweep_other_idle(&env, &c, &from);
        }
        if out < min_usdc || out <= 0 {
            panic_with_error!(&env, Error::Slippage);
        }
        burn_shares(&env, &from, shares);
        usdc.transfer(&env.current_contract_address(), &from, &out);
        let after = snapshot(&env, &c, false);
        Redeemed { from, shares, usdc_out: out, nav_per_share: after.nav_per_share, leverage: after.leverage }
            .publish(&env);
        out
    }

    // ------------------------------------------------------------ keeper paths

    /// Brings leverage back to target once it has left the band, or once the
    /// period has passed and it drifted. Anyone may call; the caller earns
    /// `crank_bps` of the value traded, in USDC. Returns the new leverage.
    pub fn rebalance(env: Env, caller: Address) -> i128 {
        caller.require_auth();
        let c = cfg(&env);
        let s = snapshot(&env, &c, true);
        if s.supply == 0 || open_crank(&env, &c, &s).is_none() {
            panic_with_error!(&env, Error::InBand);
        }
        if wind_down(&env) {
            panic_with_error!(&env, Error::WindDown);
        }
        let (_, trade) = lever::gap(exposure(&c, &s), s.nav, c.target);
        let bounty = amount_for(lever::cut(trade, c.crank_bps), usdc_price(&c, &s));
        let (kind, paid) = crank(&env, &c, &s, bounty, &caller);
        let after = snapshot(&env, &c, false);
        Rebalanced { kind, caller, leverage_before: s.leverage, leverage_after: after.leverage, bounty: paid }
            .publish(&env);
        after.leverage
    }

    /// What `rebalance` or `ripcord` would do and pay right now.
    pub fn crank(env: Env) -> CrankView {
        let c = cfg(&env);
        let s = snapshot(&env, &c, false);
        let last = last_crank(&env);
        let (grow, trade) = lever::gap(exposure(&c, &s), s.nav, c.target);
        let due = if s.supply == 0 || wind_down(&env) { None } else { open_crank(&env, &c, &s) };
        let usdc = usdc_price(&c, &s);
        let bounty = match due {
            _ if usdc == 0 => 0,
            Some(Due::Ripcord) => mul_div_floor(amount_for(s.nav, usdc), c.bounty_bps as i128, BPS),
            Some(_) => amount_for(lever::cut(trade, c.crank_bps), usdc),
            None => 0,
        };
        CrankView {
            due: match due {
                Some(Due::Ripcord) => symbol_short!("ripcord"),
                Some(Due::Band) => symbol_short!("band"),
                Some(Due::Schedule) => symbol_short!("schedule"),
                None => symbol_short!("none"),
            },
            grow,
            trade,
            bounty,
            drift_bps: if s.nav > 0 { lever::drift_bps(s.leverage.abs(), c.target) as u32 } else { 0 },
            last,
            next: last + c.period,
            fresh: s.fresh,
        }
    }

    /// Emergency delever once |leverage| >= ripcord. Pays the caller
    /// `bounty_bps` of NAV in USDC. Anyone may call, also in wind-down.
    pub fn ripcord(env: Env, caller: Address) -> i128 {
        caller.require_auth();
        let c = cfg(&env);
        let s = snapshot(&env, &c, true);
        if s.supply == 0 || s.leverage.abs() < c.ripcord {
            panic_with_error!(&env, Error::BelowRipcord);
        }
        let bounty = mul_div_floor(amount_for(s.nav, usdc_price(&c, &s)), c.bounty_bps as i128, BPS);
        let (_, paid) = crank(&env, &c, &s, bounty, &caller);
        let after = snapshot(&env, &c, false);
        Rebalanced {
            kind: symbol_short!("ripcord"),
            caller,
            leverage_before: s.leverage,
            leverage_after: after.leverage,
            bounty: paid,
        }
        .publish(&env);
        paid
    }

    /// Admin switch. In wind-down nothing mints and anyone may `unwind`.
    pub fn set_wind_down(env: Env, on: bool) {
        cfg(&env).admin.require_auth();
        env.storage().instance().set(&Key::WindDown, &on);
        bump(&env);
        WindDownSet { on }.publish(&env);
    }

    pub fn wind_down(env: Env) -> bool {
        wind_down(&env)
    }

    /// Wind-down only: repays all debt so the fund holds 1x exposure (long)
    /// or plain USDC (inverse). Anyone may call.
    pub fn unwind(env: Env, caller: Address) -> i128 {
        caller.require_auth();
        let c = cfg(&env);
        if !wind_down(&env) {
            panic_with_error!(&env, Error::NotWindDown);
        }
        let s = snapshot(&env, &c, true);
        if s.debt == 0 {
            panic_with_error!(&env, Error::NoPosition);
        }
        repay_all(&env, &c, &s);
        let after = snapshot(&env, &c, false);
        Rebalanced {
            kind: symbol_short!("unwind"),
            caller,
            leverage_before: s.leverage,
            leverage_after: after.leverage,
            bounty: 0,
        }
        .publish(&env);
        after.leverage
    }

    // ------------------------------------------------------------ SEP-41

    pub fn allowance(env: Env, from: Address, spender: Address) -> i128 {
        allowance(&env, &from, &spender)
    }

    pub fn approve(env: Env, from: Address, spender: Address, amount: i128, live_until_ledger: u32) {
        from.require_auth();
        if amount < 0 || (amount > 0 && live_until_ledger < env.ledger().sequence()) {
            panic_with_error!(&env, Error::BadAmount);
        }
        let key = Key::Allowance(from.clone(), spender.clone());
        env.storage().temporary().set(&key, &AllowanceValue { amount, live_until_ledger });
        if amount > 0 {
            let ttl = live_until_ledger - env.ledger().sequence();
            env.storage().temporary().extend_ttl(&key, ttl, ttl);
        }
        Approve { from, spender, amount, live_until_ledger }.publish(&env);
    }

    pub fn balance(env: Env, id: Address) -> i128 {
        balance(&env, &id)
    }

    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        move_shares(&env, &from, &to, amount);
    }

    pub fn transfer_from(env: Env, spender: Address, from: Address, to: Address, amount: i128) {
        spender.require_auth();
        spend_allowance(&env, &from, &spender, amount);
        move_shares(&env, &from, &to, amount);
    }

    pub fn burn(env: Env, from: Address, amount: i128) {
        from.require_auth();
        burn_shares(&env, &from, amount);
    }

    pub fn burn_from(env: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        spend_allowance(&env, &from, &spender, amount);
        burn_shares(&env, &from, amount);
    }

    pub fn decimals(_env: Env) -> u32 {
        7
    }

    pub fn name(env: Env) -> String {
        cfg(&env).name
    }

    pub fn symbol(env: Env) -> String {
        cfg(&env).symbol
    }

    pub fn total_supply(env: Env) -> i128 {
        supply(&env)
    }
}

// ------------------------------------------------------------------ position math

fn cfg(env: &Env) -> Config {
    env.storage().instance().get(&Key::Config).unwrap()
}

fn bump(env: &Env) {
    env.storage().instance().extend_ttl(TTL, TTL);
}

fn wind_down(env: &Env) -> bool {
    env.storage().instance().get(&Key::WindDown).unwrap_or(false)
}

fn last_crank(env: &Env) -> u64 {
    env.storage().instance().get(&Key::LastCrank).unwrap_or(0)
}

fn rules(c: &Config) -> Rules {
    Rules {
        target: c.target,
        band_lo: c.band_lo,
        band_hi: c.band_hi,
        ripcord: c.ripcord,
        period: c.period,
        min_drift_bps: c.min_drift_bps,
    }
}

fn open_crank(env: &Env, c: &Config, s: &Snapshot) -> Option<Due> {
    lever::due(s.leverage.abs(), env.ledger().timestamp().saturating_sub(last_crank(env)), &rules(c))
}

/// USD value of the leg that carries the fund's exposure.
fn exposure(c: &Config, s: &Snapshot) -> i128 {
    if c.long {
        s.collateral_value
    } else {
        s.debt_value
    }
}

fn usdc_price(c: &Config, s: &Snapshot) -> i128 {
    if c.long {
        s.debt_price
    } else {
        s.collateral_price
    }
}

/// Trades back to target and pays the caller up to `bounty` USDC out of the trade.
fn crank(env: &Env, c: &Config, s: &Snapshot, bounty: i128, caller: &Address) -> (Symbol, i128) {
    let usdc = TokenClient::new(env, &c.usdc);
    let me = env.current_contract_address();
    let before = usdc.balance(&me);
    let kind = to_target(env, c, s, bounty);
    let paid = (usdc.balance(&me) - before).clamp(0, bounty);
    if paid > 0 {
        usdc.transfer(&me, caller, &paid);
    }
    env.storage().instance().set(&Key::LastCrank, &env.ledger().timestamp());
    bump(env);
    (kind, paid)
}

fn supply(env: &Env) -> i128 {
    env.storage().instance().get(&Key::Supply).unwrap_or(0)
}

fn price(env: &Env, c: &Config, token: &Address, require: bool) -> (i128, u64, bool) {
    let max_age = c.max_age;
    let feed = mochlos_common::PriceFeedClient::new(env, &c.oracle);
    match feed.lastprice(&Asset::Stellar(token.clone())) {
        Some(p) => {
            let fresh = fresh_price(env, &c.oracle, &Asset::Stellar(token.clone()), max_age).is_some();
            if require && !fresh {
                panic_with_error!(env, Error::StaleOracle);
            }
            (p.price, p.timestamp, fresh)
        }
        None => {
            if require {
                panic_with_error!(env, Error::StaleOracle);
            }
            (0, 0, false)
        }
    }
}

/// Underlying amounts of the fund's Blend position: (collateral, debt).
fn position(env: &Env, c: &Config) -> (i128, i128) {
    let pool = blend::Client::new(env, &c.pool);
    let pos = pool.get_positions(&env.current_contract_address());
    let rc = pool.get_reserve(&c.collateral);
    let rd = pool.get_reserve(&c.debt);
    let b = pos.collateral.get(rc.config.index).unwrap_or(0);
    let d = pos.liabilities.get(rd.config.index).unwrap_or(0);
    (mul_div_floor(b, rc.data.b_rate, SCALAR_12), mul_div_ceil(d, rd.data.d_rate, SCALAR_12))
}

fn snapshot(env: &Env, c: &Config, require_fresh: bool) -> Snapshot {
    let (pc, tc, fc) = price(env, c, &c.collateral, require_fresh);
    let (pd, td, fd) = price(env, c, &c.debt, require_fresh);
    let (collateral, debt) = position(env, c);
    let me = env.current_contract_address();
    let idle_collateral = TokenClient::new(env, &c.collateral).balance(&me);
    let idle_debt = TokenClient::new(env, &c.debt).balance(&me);
    let collateral_value = value_of(collateral + idle_collateral, pc);
    let debt_value = value_of(debt, pd) - value_of(idle_debt, pd);
    let nav = collateral_value - debt_value;
    let s = supply(env);
    let leverage = lever::leverage(if c.long { collateral_value } else { -debt_value }, nav);
    let nav_per_share = if s > 0 { mul_div_floor(nav, SCALAR_7, s) } else { SCALAR_7 };
    if require_fresh && nav <= 0 && s > 0 {
        panic_with_error!(env, Error::Insolvent);
    }
    Snapshot {
        collateral,
        debt,
        idle_collateral,
        idle_debt,
        collateral_price: pc,
        debt_price: pd,
        collateral_value,
        debt_value,
        nav,
        supply: s,
        nav_per_share,
        leverage,
        price_time: tc.min(td),
        fresh: fc && fd,
        wind_down: wind_down(env),
    }
}

fn approve_pool(env: &Env, c: &Config, token: &Address, amount: i128) {
    let exp = env.ledger().sequence() + 20;
    TokenClient::new(env, token).approve(&env.current_contract_address(), &c.pool, &amount, &exp);
}

/// Borrows `borrow` of the debt token by flash loan, swaps it (plus any
/// `prepaid` already sent to the desk) into collateral and posts all of it,
/// plus `extra` collateral the fund already holds. `keep` USDC stays in the
/// fund (crank bounty): borrowed on top by a long fund, held back from the new
/// collateral by an inverse one.
fn increase(env: &Env, c: &Config, prepaid: i128, borrow: i128, extra: i128, keep: i128) {
    if borrow <= 0 {
        panic_with_error!(env, Error::BadAmount);
    }
    let d = desk::Client::new(env, &c.desk);
    let out = d.quote(&c.debt, &c.collateral, &(borrow + prepaid));
    let me = env.current_contract_address();
    d.prime(&me, &c.collateral, &out);
    let post = if c.long { out + extra } else { out + extra - keep };
    approve_pool(env, c, &c.collateral, post);
    let mut reqs = vec![env, Request { address: c.collateral.clone(), amount: post, request_type: SUPPLY_COLLATERAL }];
    if c.long && keep > 0 {
        reqs.push_back(Request { address: c.debt.clone(), amount: keep, request_type: BORROW });
    }
    blend::Client::new(env, &c.pool).flash_loan(
        &me,
        &FlashLoan { contract: c.desk.clone(), asset: c.debt.clone(), amount: borrow },
        &reqs,
    );
}

/// Flash-borrows `flash` of the collateral token, swaps it to the debt token,
/// repays `repay` of debt, withdraws `withdraw` collateral and repays the flash.
fn decrease_raw(env: &Env, c: &Config, flash: i128, repay: i128, withdraw: i128) {
    let me = env.current_contract_address();
    let pool = blend::Client::new(env, &c.pool);
    if flash <= 0 {
        // no debt to touch: plain withdrawal
        pool.submit(
            &me,
            &me,
            &me,
            &vec![env, Request { address: c.collateral.clone(), amount: withdraw, request_type: WITHDRAW_COLLATERAL }],
        );
        return;
    }
    let d = desk::Client::new(env, &c.desk);
    let out = d.quote(&c.collateral, &c.debt, &flash);
    d.prime(&me, &c.debt, &out);
    let mut reqs: Vec<Request> = Vec::new(env);
    if repay > 0 {
        reqs.push_back(Request { address: c.debt.clone(), amount: repay, request_type: REPAY });
        approve_pool(env, c, &c.debt, repay);
    }
    reqs.push_back(Request { address: c.collateral.clone(), amount: withdraw, request_type: WITHDRAW_COLLATERAL });
    reqs.push_back(Request { address: c.collateral.clone(), amount: flash + DUST, request_type: REPAY });
    approve_pool(env, c, &c.collateral, DUST);
    pool.flash_loan(&me, &FlashLoan { contract: c.desk.clone(), asset: c.collateral.clone(), amount: flash }, &reqs);
}

/// Collateral the desk needs to deliver `want` of the debt token.
fn collateral_for_debt(env: &Env, c: &Config, s: &Snapshot, want: i128) -> i128 {
    let fee = desk::Client::new(env, &c.desk).fee_bps() as i128;
    let v = mul_div_ceil(value_of(want, s.debt_price) + 1, BPS, BPS - fee);
    mul_div_ceil(v, mochlos_common::PRICE_SCALAR, s.collateral_price) + 2
}

/// Removes `coll_part` collateral and `debt_part` debt (pro rata), keeping
/// `keep` USDC in the fund. Long: sell collateral for USDC and repay.
/// Inverse: spend collateral (USDC) on the debt token and repay.
fn decrease(env: &Env, c: &Config, s: &Snapshot, coll_part: i128, debt_part: i128, keep: i128, all: bool) {
    if c.long {
        if coll_part <= 1 {
            panic_with_error!(env, Error::NoPosition);
        }
        let flash = coll_part - 1;
        let repay = if debt_part == 0 { 0 } else if all { debt_part + DUST } else { debt_part };
        let withdraw = coll_part + DUST;
        if repay > 0 {
            let out = desk::Client::new(env, &c.desk).quote(&c.collateral, &c.debt, &flash);
            if out < repay.min(s.debt) + keep {
                panic_with_error!(env, Error::Insolvent);
            }
        }
        decrease_raw(env, c, flash, repay, withdraw);
    } else {
        // need `debt_part` of the risk asset: buy it with USDC collateral
        let flash = if debt_part > 0 { collateral_for_debt(env, c, s, debt_part) } else { 0 };
        let withdraw = if all { coll_part + DUST } else { coll_part };
        if withdraw < flash + keep {
            panic_with_error!(env, Error::Insolvent);
        }
        let out = if flash > 0 { desk::Client::new(env, &c.desk).quote(&c.collateral, &c.debt, &flash) } else { 0 };
        decrease_raw(env, c, flash, out, withdraw);
    }
}

/// Moves leverage to target. `keep` USDC is left in the fund (the bounty).
fn to_target(env: &Env, c: &Config, s: &Snapshot, keep: i128) -> Symbol {
    let (grow, trade) = lever::gap(exposure(c, s), s.nav, c.target);
    if grow {
        increase(env, c, 0, amount_for(trade, s.debt_price), 0, keep);
        symbol_short!("relever")
    } else {
        if c.long {
            let flash = amount_for(trade, s.collateral_price);
            let out = desk::Client::new(env, &c.desk).quote(&c.collateral, &c.debt, &flash);
            decrease_raw(env, c, flash, out - keep, flash + DUST);
        } else {
            let debt_cut = amount_for(trade, s.debt_price);
            let flash = collateral_for_debt(env, c, s, debt_cut);
            let out = desk::Client::new(env, &c.desk).quote(&c.collateral, &c.debt, &flash);
            decrease_raw(env, c, flash, out, flash + DUST + keep);
        }
        symbol_short!("delever")
    }
}

fn repay_all(env: &Env, c: &Config, s: &Snapshot) {
    if c.long {
        let flash = collateral_for_debt(env, c, s, s.debt).min(s.collateral - 1);
        decrease_raw(env, c, flash, s.debt + DUST, flash + DUST);
    } else {
        let flash = collateral_for_debt(env, c, s, s.debt);
        let out = desk::Client::new(env, &c.desk).quote(&c.collateral, &c.debt, &flash);
        decrease_raw(env, c, flash, out, flash + DUST);
    }
}

/// On the last redemption, hand over any idle non-USDC dust too.
fn sweep_other_idle(env: &Env, c: &Config, to: &Address) {
    let other = if c.long { &c.collateral } else { &c.debt };
    let t = TokenClient::new(env, other);
    let b = t.balance(&env.current_contract_address());
    if b > 0 {
        t.transfer(&env.current_contract_address(), to, &b);
    }
}

// ------------------------------------------------------------------ share token

fn balance(env: &Env, id: &Address) -> i128 {
    let key = Key::Balance(id.clone());
    let b = env.storage().persistent().get(&key).unwrap_or(0);
    if b > 0 {
        env.storage().persistent().extend_ttl(&key, TTL, TTL);
    }
    b
}

fn set_balance(env: &Env, id: &Address, v: i128) {
    let key = Key::Balance(id.clone());
    env.storage().persistent().set(&key, &v);
    env.storage().persistent().extend_ttl(&key, TTL, TTL);
}

fn mint_shares(env: &Env, to: &Address, amount: i128) {
    set_balance(env, to, balance(env, to) + amount);
    env.storage().instance().set(&Key::Supply, &(supply(env) + amount));
    bump(env);
    MintEv { to: to.clone(), amount }.publish(env);
}

fn burn_shares(env: &Env, from: &Address, amount: i128) {
    let b = balance(env, from);
    if amount <= 0 || amount > b {
        panic_with_error!(env, Error::Balance);
    }
    set_balance(env, from, b - amount);
    env.storage().instance().set(&Key::Supply, &(supply(env) - amount));
    bump(env);
    Burn { from: from.clone(), amount }.publish(env);
}

fn move_shares(env: &Env, from: &Address, to: &Address, amount: i128) {
    let b = balance(env, from);
    if amount < 0 || amount > b {
        panic_with_error!(env, Error::Balance);
    }
    set_balance(env, from, b - amount);
    set_balance(env, to, balance(env, to) + amount);
    Transfer { from: from.clone(), to: to.clone(), amount }.publish(env);
}

fn allowance(env: &Env, from: &Address, spender: &Address) -> i128 {
    let v: Option<AllowanceValue> = env.storage().temporary().get(&Key::Allowance(from.clone(), spender.clone()));
    match v {
        Some(a) if a.live_until_ledger >= env.ledger().sequence() => a.amount,
        _ => 0,
    }
}

fn spend_allowance(env: &Env, from: &Address, spender: &Address, amount: i128) {
    let key = Key::Allowance(from.clone(), spender.clone());
    let v: Option<AllowanceValue> = env.storage().temporary().get(&key);
    match v {
        Some(a) if a.live_until_ledger >= env.ledger().sequence() && a.amount >= amount => {
            env.storage().temporary().set(&key, &AllowanceValue { amount: a.amount - amount, ..a });
        }
        _ => panic_with_error!(env, Error::Allowance),
    }
}

#[cfg(test)]
mod test;
#[cfg(test)]
mod stocks_test;
