//! Mochlos stress replay: runs Reflector's own price history through the
//! fund's rebalance math (`mochlos_common::lever`, the module the fund trades
//! on) and shows it next to a plain loan that starts at the same leverage and
//! is never touched.
//!
//! Read only: no storage, no admin, no funds. Everything it needs is read from
//! the fund (target, band, bounties), its desk (swap fee), its Blend pool
//! (liquidation factors) and its oracle (prices).
//!
//! What it assumes, on purpose and in the open:
//! - somebody cranks at every price point where the fund's rules allow it;
//! - each return is multiplied by `amp` (1x is the real tape);
//! - interest is ignored, and USDC is worth one dollar;
//! - the liquidated loan keeps all its remaining equity. A real Blend auction
//!   would take a cut, so this flatters the loan.
#![no_std]

use mochlos_common::{
    lever::{self, Due, Rules},
    mul_div_ceil, mul_div_floor, Asset, PriceData, PriceFeedClient, BPS, SCALAR_7,
};
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, vec, Address, Env, Map, Symbol, TryFromVal,
    Val, Vec,
};

mod blend {
    soroban_sdk::contractimport!(file = "../vendor/blend/lendingPoolV2.wasm");
}

/// Dollars both sides start with (7 decimals).
pub const START: i128 = 1_000 * SCALAR_7;
pub const MAX_POINTS: u32 = 300;
/// 100 = the real tape.
pub const MAX_AMP: u32 = 5_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// points must be 2..=300, step a multiple of 300 s, amp 100..=5000.
    BadInput = 1,
    /// Reflector served fewer than two prices for this window.
    NoHistory = 2,
    /// The address does not answer like a Mochlos fund.
    NotAFund = 3,
}

/// The rules a replay runs on, as read from the fund, desk and pool.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Setup {
    pub long: bool,
    pub target: i128,
    pub band_lo: i128,
    pub band_hi: i128,
    pub ripcord: i128,
    pub bounty_bps: u32,
    pub crank_bps: u32,
    pub period: u64,
    pub min_drift_bps: u32,
    pub fee_bps: u32,
    /// Collateral factor x liability factor, 7 decimals.
    pub health_factor: i128,
    /// Leverage at which Blend liquidates, 7 decimals.
    pub liquidation: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Replay {
    /// Points replayed (one per price Reflector served).
    pub times: Vec<u64>,
    /// Price path after amplification, 1.0 = the first point, 7 decimals.
    pub path: Vec<i128>,
    /// Fund NAV in dollars, 7 decimals, starting from $1,000.
    pub fund: Vec<i128>,
    /// Fund leverage magnitude after any crank, 7 decimals.
    pub leverage: Vec<i128>,
    /// Untouched loan equity in dollars; flat after liquidation.
    pub loan: Vec<i128>,
    /// Indexes where the fund was cranked.
    pub cranks: Vec<u32>,
    /// Paid to whoever cranked, in dollars, 7 decimals.
    pub bounties: i128,
    pub loan_liquidated: Option<u32>,
    pub fund_liquidated: Option<u32>,
}

/// One levered position: the leg that carries the exposure and the dollar leg.
#[derive(Clone, Copy)]
struct Pos {
    exposure: i128,
    cash: i128,
}

#[contract]
pub struct Stress;

#[contractimpl]
impl Stress {
    /// The rules a replay of `fund` uses.
    pub fn setup(env: Env, fund: Address) -> Setup {
        load(&env, &fund).0
    }

    /// Reflector prices behind `fund`: `points` samples, `step` seconds apart,
    /// ending at `end` (0 = the latest). Prices Reflector no longer serves are left out.
    pub fn tape(env: Env, fund: Address, end: u64, step: u64, points: u32) -> Vec<PriceData> {
        let (_, oracle, asset) = load(&env, &fund);
        tape(&env, &oracle, &asset, end, step, points)
    }

    /// Replays the tape of `fund` with every return multiplied by `amp`/100.
    pub fn replay(env: Env, fund: Address, end: u64, step: u64, points: u32, amp: u32) -> Replay {
        let (s, oracle, asset) = load(&env, &fund);
        let t = tape(&env, &oracle, &asset, end, step, points);
        run(&env, &s, &t, amp)
    }

    /// The same replay over a tape the caller passes in.
    pub fn replay_tape(env: Env, fund: Address, tape: Vec<PriceData>, amp: u32) -> Replay {
        let (s, _, _) = load(&env, &fund);
        run(&env, &s, &tape, amp)
    }
}

fn load(env: &Env, fund: &Address) -> (Setup, Address, Address) {
    let raw: Map<Symbol, Val> = env.invoke_contract(fund, &Symbol::new(env, "config"), vec![env]);
    let pool: Address = need(env, &raw, "pool");
    let desk: Address = need(env, &raw, "desk");
    let oracle: Address = need(env, &raw, "oracle");
    let collateral: Address = need(env, &raw, "collateral");
    let debt: Address = need(env, &raw, "debt");
    let long: bool = need(env, &raw, "long");
    let fee_bps: u32 = env.invoke_contract(&desk, &Symbol::new(env, "fee_bps"), vec![env]);
    let blend = blend::Client::new(env, &pool);
    let cf = blend.get_reserve(&collateral).config.c_factor as i128;
    let lf = blend.get_reserve(&debt).config.l_factor as i128;
    let health_factor = mul_div_floor(cf, lf, SCALAR_7);
    // long: E*h = E - N  ->  E/N = 1/(1-h).  inverse: (N+E)*h = E  ->  E/N = h/(1-h)
    let top = if long { SCALAR_7 } else { health_factor };
    let setup = Setup {
        long,
        target: need(env, &raw, "target"),
        band_lo: need(env, &raw, "band_lo"),
        band_hi: need(env, &raw, "band_hi"),
        ripcord: need(env, &raw, "ripcord"),
        bounty_bps: need(env, &raw, "bounty_bps"),
        // the first funds have no crank bounty and no schedule
        crank_bps: get(env, &raw, "crank_bps").unwrap_or(0),
        period: get(env, &raw, "period").unwrap_or(u64::MAX),
        min_drift_bps: get(env, &raw, "min_drift_bps").unwrap_or(0),
        fee_bps,
        health_factor,
        liquidation: mul_div_floor(top, SCALAR_7, SCALAR_7 - health_factor),
    };
    (setup, oracle, if long { collateral } else { debt })
}

fn get<T: TryFromVal<Env, Val>>(env: &Env, m: &Map<Symbol, Val>, k: &str) -> Option<T> {
    m.get(Symbol::new(env, k)).and_then(|v| T::try_from_val(env, &v).ok())
}

fn need<T: TryFromVal<Env, Val>>(env: &Env, m: &Map<Symbol, Val>, k: &str) -> T {
    match get(env, m, k) {
        Some(v) => v,
        None => panic_with_error!(env, Error::NotAFund),
    }
}

fn tape(env: &Env, oracle: &Address, asset: &Address, end: u64, step: u64, points: u32) -> Vec<PriceData> {
    if !(2..=MAX_POINTS).contains(&points) || step == 0 || step % 300 != 0 {
        panic_with_error!(env, Error::BadInput);
    }
    let feed = PriceFeedClient::new(env, oracle);
    let key = Asset::Stellar(asset.clone());
    let last = if end > 0 {
        end / 300 * 300
    } else {
        match feed.lastprice(&key) {
            Some(p) => p.timestamp,
            None => panic_with_error!(env, Error::NoHistory),
        }
    };
    let mut out = Vec::new(env);
    for i in (0..points as u64).rev() {
        if let Some(p) = feed.price(&key, &last.saturating_sub(i * step)) {
            if p.price > 0 {
                out.push_back(p);
            }
        }
    }
    out
}

fn nav(s: &Setup, p: Pos) -> i128 {
    if s.long {
        p.exposure - p.cash
    } else {
        p.cash - p.exposure
    }
}

/// Blend's rule: weighted collateral has to cover the debt.
fn healthy(s: &Setup, p: Pos) -> bool {
    let (coll, debt) = if s.long { (p.exposure, p.cash) } else { (p.cash, p.exposure) };
    nav(s, p) > 0 && mul_div_floor(coll, s.health_factor, SCALAR_7) >= debt
}

/// One crank, booked exactly as the fund does: same trade, same desk fee, the
/// bounty borrowed (long, growing), held back (selling) or taken from cash.
fn crank(s: &Setup, p: Pos, due: Due) -> (Pos, i128) {
    let n = nav(s, p);
    let (grow, trade) = lever::gap(p.exposure, n, s.target);
    let bounty = match due {
        Due::Ripcord => mul_div_floor(n, s.bounty_bps as i128, BPS),
        _ => lever::cut(trade, s.crank_bps),
    };
    let out = lever::swap_out(trade, 1, 1, s.fee_bps);
    let q = match (s.long, grow) {
        (true, true) => Pos { exposure: p.exposure + out, cash: p.cash + trade + bounty },
        (true, false) => Pos { exposure: p.exposure - trade, cash: p.cash - out + bounty },
        (false, true) => Pos { exposure: p.exposure + trade, cash: p.cash + out - bounty },
        (false, false) => {
            Pos { exposure: p.exposure - trade, cash: p.cash - mul_div_ceil(trade, BPS, BPS - s.fee_bps as i128) - bounty }
        }
    };
    (q, bounty)
}

fn run(env: &Env, s: &Setup, tape: &Vec<PriceData>, amp: u32) -> Replay {
    if !(100..=MAX_AMP).contains(&amp) || tape.len() > MAX_POINTS {
        panic_with_error!(env, Error::BadInput);
    }
    if tape.len() < 2 {
        panic_with_error!(env, Error::NoHistory);
    }
    let rules = Rules {
        target: s.target,
        band_lo: s.band_lo,
        band_hi: s.band_hi,
        ripcord: s.ripcord,
        period: s.period,
        min_drift_bps: s.min_drift_bps,
    };
    let exposure = mul_div_floor(START, s.target, SCALAR_7);
    let start = Pos { exposure, cash: if s.long { exposure - START } else { exposure + START } };
    let (mut fund, mut loan) = (start, start);
    let (mut fund_dead, mut loan_dead) = (None, None);
    let mut fund_nav = START;
    let mut loan_nav = START;
    let mut lev = s.target;
    let mut level = SCALAR_7;
    let mut bounties = 0;
    let first = tape.get_unchecked(0);
    let mut last_price = first.price;
    let mut last_crank = first.timestamp;

    let mut r = Replay {
        times: vec![env, first.timestamp],
        path: vec![env, level],
        fund: vec![env, fund_nav],
        leverage: vec![env, lev],
        loan: vec![env, loan_nav],
        cranks: Vec::new(env),
        bounties: 0,
        loan_liquidated: None,
        fund_liquidated: None,
    };
    for i in 1..tape.len() {
        let p = tape.get_unchecked(i);
        // growth factor of this step, amplified, never below 5%
        let ret = mul_div_floor(p.price - last_price, SCALAR_7 * amp as i128, last_price * 100);
        let growth = (SCALAR_7 + ret).max(SCALAR_7 / 20);
        last_price = p.price;
        level = mul_div_floor(level, growth, SCALAR_7);

        if loan_dead.is_none() {
            loan.exposure = mul_div_floor(loan.exposure, growth, SCALAR_7);
            loan_nav = nav(s, loan).max(0);
            if !healthy(s, loan) {
                loan_dead = Some(i);
            }
        }
        if fund_dead.is_none() {
            fund.exposure = mul_div_floor(fund.exposure, growth, SCALAR_7);
            if !healthy(s, fund) {
                fund_dead = Some(i);
                fund_nav = nav(s, fund).max(0);
                lev = 0;
            } else {
                lev = lever::leverage(fund.exposure, nav(s, fund));
                if let Some(due) = lever::due(lev, p.timestamp.saturating_sub(last_crank), &rules) {
                    let (q, bounty) = crank(s, fund, due);
                    fund = q;
                    bounties += bounty;
                    last_crank = p.timestamp;
                    lev = lever::leverage(fund.exposure, nav(s, fund));
                    r.cranks.push_back(i);
                }
                fund_nav = nav(s, fund);
            }
        }
        r.times.push_back(p.timestamp);
        r.path.push_back(level);
        r.fund.push_back(fund_nav);
        r.leverage.push_back(lev);
        r.loan.push_back(loan_nav);
    }
    r.bounties = bounties;
    r.loan_liquidated = loan_dead;
    r.fund_liquidated = fund_dead;
    r
}

#[cfg(test)]
mod test;
