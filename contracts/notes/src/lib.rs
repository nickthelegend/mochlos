//! Mochlos capped notes: leverage that can never be liquidated.
//!
//! A buyer pays a premium for a note such as "gold up to +10% in 30 days, at
//! 3x": at expiry the note pays notional x leverage x the move, clamped to
//! [0, cap]. The writer vault (USDC from LPs) locks the full maximum payout
//! the moment the note is sold, so the buyer can lose the premium and nothing
//! more, and no position is ever liquidated.
//!
//! The premium is written by the contract: a Black-Scholes call (or put)
//! spread, using realised volatility computed from the Reflector feed's own
//! price history, floored per market, plus the writers' margin.
//!
//! The writers earn a premium evenly from the sale to the note's end. Until
//! then the rest of it is in the vault, but in no writer's share price.
//!
//! Settlement reads the feed's recorded price for the first slot at or after
//! expiry. Anyone may settle. If there is no price 7 days later, anyone may
//! refund the note: its owner gets the premium back.
//!
//! An owner who can't receive USDC when their note settles (a closed, frozen
//! or full trustline) is owed the payout: it leaves the vault at once and
//! waits under their name until somebody calls `claim`.
#![no_std]

pub mod math;

use math::{capped_move_value, realised_vol, WAD};
use mochlos_common::{mul_div_ceil, mul_div_floor, Asset, PriceFeedClient, BPS, SCALAR_7};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token::TokenClient,
    Address, Env, Symbol, Vec,
};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    pub usdc: Address,
    /// Writers' margin over the fair premium, bps.
    pub margin_bps: u32,
    /// Oldest spot price (seconds) a note can be sold on.
    pub max_age: u64,
    pub min_tenor: u64,
    pub max_tenor: u64,
    /// Max leverage, 7 decimals.
    pub max_leverage: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Market {
    pub id: Symbol,
    /// Reflector feed and ticker.
    pub feed: Address,
    pub ticker: Symbol,
    /// Volatility floor, bps (5000 = 50%).
    pub vol_floor_bps: u32,
    pub enabled: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Quote {
    pub market: Symbol,
    pub up: bool,
    pub leverage: i128,
    pub cap_bps: u32,
    pub notional: i128,
    pub spot: i128,
    pub spot_time: u64,
    /// Realised vol from the oracle's history, bps (0 if too few points).
    pub realised_vol_bps: u32,
    /// Vol used for pricing (max of realised and floor), bps.
    pub vol_bps: u32,
    pub fair: i128,
    pub premium: i128,
    pub max_payout: i128,
    pub expiry: u64,
    pub history_points: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Note {
    pub id: u64,
    pub owner: Address,
    pub market: Symbol,
    pub up: bool,
    pub leverage: i128,
    pub cap_bps: u32,
    pub notional: i128,
    pub strike: i128,
    pub premium: i128,
    pub max_payout: i128,
    pub vol_bps: u32,
    pub opened: u64,
    pub expiry: u64,
    pub settled: bool,
    /// 0 for a refunded note: there was no price.
    pub settle_price: i128,
    /// What its owner got, or is owed: the payout, or the refunded premium.
    pub payout: i128,
    /// No price came, and the premium went back. Such a note is `settled` too.
    pub refunded: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultState {
    pub assets: i128,
    pub locked: i128,
    pub free: i128,
    pub shares: i128,
    /// USDC per share without the premiums that aren't earned yet, 7 decimals.
    pub share_price: i128,
    pub open_notes: u32,
    /// All premiums, without the refunded ones.
    pub premiums: i128,
    pub payouts: i128,
    /// The part of the open notes' premiums that the writers haven't earned.
    pub unearned: i128,
}

/// What an open note's premium needs to be earned over time:
/// (id, premium, opened, expiry).
type Running = (u64, i128, u64, u64);

#[contracttype]
#[derive(Clone)]
enum Key {
    Config,
    Markets,
    Market(Symbol),
    NextId,
    Note(u64),
    Open,
    Owner(Address),
    Locked,
    Shares,
    LpShares(Address),
    Premiums,
    Payouts,
    /// USDC of settled notes that this owner couldn't receive.
    Owed(Address),
    /// The sum of all `Owed`.
    OwedTotal,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Error {
    UnknownMarket = 1,
    StaleOracle = 2,
    BadTerms = 3,
    VaultFull = 4,
    PremiumTooHigh = 5,
    NotExpired = 6,
    Settled = 7,
    PriceUnavailable = 8,
    BadAmount = 9,
    Locked = 10,
    UnknownNote = 11,
    MarketOff = 12,
    NothingOwed = 13,
    CannotReceive = 14,
    NoShares = 15,
    TooEarly = 16,
    HasPrice = 17,
}

#[contractevent(topics = ["mochlos", "note_buy"])]
pub struct NoteBought {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub market: Symbol,
    pub premium: i128,
    pub max_payout: i128,
    pub strike: i128,
    pub expiry: u64,
}

#[contractevent(topics = ["mochlos", "note_settle"])]
pub struct NoteSettled {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub settle_price: i128,
    pub settle_time: u64,
    pub payout: i128,
}

/// There was no price for the note, and its premium went back to its owner.
#[contractevent(topics = ["mochlos", "note_refund"])]
pub struct NoteRefunded {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub usdc: i128,
}

/// The payout or refund of note `id` couldn't be sent and is owed to its owner.
#[contractevent(topics = ["mochlos", "note_owed"])]
pub struct NoteOwed {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub usdc: i128,
}

/// The owner received everything they were owed.
#[contractevent(topics = ["mochlos", "owed_paid"])]
pub struct OwedPaid {
    #[topic]
    pub owner: Address,
    pub usdc: i128,
}

#[contractevent(topics = ["mochlos", "vault"])]
pub struct VaultMoved {
    #[topic]
    pub lp: Address,
    pub usdc: i128,
    pub shares: i128,
}

const TTL: u32 = 535_680;
/// How long after its end a note waits for a price before it can be refunded.
const REFUND_AFTER: u64 = 7 * 86_400;
/// 120 days: whoever is owed money may not look for a while.
const OWED_TTL: u32 = 2_073_600;
const MAX_OPEN: u32 = 200;
const HISTORY: u32 = 20;

#[contract]
pub struct Notes;

#[contractimpl]
impl Notes {
    /// `first_id`: the number of the first note, so that a contract that
    /// follows another one doesn't use its numbers again.
    pub fn __constructor(env: Env, config: Config, first_id: u64) {
        env.storage().instance().set(&Key::Config, &config);
        env.storage().instance().set(&Key::Markets, &Vec::<Symbol>::new(&env));
        env.storage().instance().set(&Key::Open, &Vec::<Running>::new(&env));
        env.storage().instance().set(&Key::NextId, &first_id);
        bump(&env);
    }

    pub fn config(env: Env) -> Config {
        cfg(&env)
    }

    /// Admin lists a market, or gives it another feed. The feed speaks SEP-40
    /// with 14 decimals: Reflector, or Mochlos' stock feed for stocks and ETFs.
    /// It has to answer without calling other contracts (see `refund`).
    pub fn set_market(env: Env, market: Market) {
        cfg(&env).admin.require_auth();
        let feed = PriceFeedClient::new(&env, &market.feed);
        if feed.decimals() != 14 || feed.lastprice(&Asset::Other(market.ticker.clone())).is_none() {
            panic_with_error!(&env, Error::UnknownMarket);
        }
        let mut ids: Vec<Symbol> = env.storage().instance().get(&Key::Markets).unwrap();
        if !ids.contains(&market.id) {
            ids.push_back(market.id.clone());
            env.storage().instance().set(&Key::Markets, &ids);
        }
        env.storage().instance().set(&Key::Market(market.id.clone()), &market);
        bump(&env);
    }

    pub fn markets(env: Env) -> Vec<Market> {
        let ids: Vec<Symbol> = env.storage().instance().get(&Key::Markets).unwrap();
        let mut out = Vec::new(&env);
        for id in ids.iter() {
            out.push_back(env.storage().instance().get(&Key::Market(id)).unwrap());
        }
        out
    }

    // ------------------------------------------------------------ writer vault

    pub fn vault(env: Env) -> VaultState {
        vault(&env)
    }

    pub fn lp_shares(env: Env, lp: Address) -> i128 {
        env.storage().persistent().get(&Key::LpShares(lp)).unwrap_or(0)
    }

    /// LP deposits USDC and receives vault shares at the current share price.
    /// Too little for a single share is refused.
    pub fn deposit(env: Env, lp: Address, usdc: i128) -> i128 {
        lp.require_auth();
        if usdc <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        let v = vault(&env);
        // Shares that lost everything are worth nothing, and stay so: a new deposit buys at a price of at least a stroop for
        // all of them together.
        let shares = if v.shares == 0 { usdc } else { mul_div_floor(usdc, v.shares, (v.assets - v.unearned).max(1)) };
        if shares == 0 {
            panic_with_error!(&env, Error::NoShares);
        }
        TokenClient::new(&env, &cfg(&env).usdc).transfer(&lp, &env.current_contract_address(), &usdc);
        set_lp(&env, &lp, Self::lp_shares(env.clone(), lp.clone()) + shares);
        env.storage().instance().set(&Key::Shares, &(v.shares + shares));
        bump(&env);
        VaultMoved { lp, usdc, shares }.publish(&env);
        shares
    }

    /// LP burns shares for USDC. Only unlocked USDC can leave, and what isn't
    /// earned yet of the open notes' premiums stays with those who stay.
    pub fn withdraw(env: Env, lp: Address, shares: i128) -> i128 {
        lp.require_auth();
        let have = Self::lp_shares(env.clone(), lp.clone());
        if shares <= 0 || shares > have {
            panic_with_error!(&env, Error::BadAmount);
        }
        let v = vault(&env);
        let usdc = mul_div_floor(shares, v.assets - v.unearned, v.shares);
        if usdc > v.free {
            panic_with_error!(&env, Error::Locked);
        }
        set_lp(&env, &lp, have - shares);
        env.storage().instance().set(&Key::Shares, &(v.shares - shares));
        TokenClient::new(&env, &cfg(&env).usdc).transfer(&env.current_contract_address(), &lp, &usdc);
        bump(&env);
        VaultMoved { lp, usdc: -usdc, shares: -shares }.publish(&env);
        usdc
    }

    // ------------------------------------------------------------ notes

    /// Prices a note from the oracle. Panics on a stale spot price.
    pub fn quote(env: Env, market: Symbol, up: bool, leverage: i128, cap_bps: u32, notional: i128, tenor: u64) -> Quote {
        quote(&env, &market, up, leverage, cap_bps, notional, tenor)
    }

    /// Buys a note. The premium goes to the vault and the vault locks the
    /// full maximum payout.
    pub fn buy(
        env: Env,
        buyer: Address,
        market: Symbol,
        up: bool,
        leverage: i128,
        cap_bps: u32,
        notional: i128,
        tenor: u64,
        max_premium: i128,
    ) -> u64 {
        buyer.require_auth();
        let q = quote(&env, &market, up, leverage, cap_bps, notional, tenor);
        if q.premium > max_premium {
            panic_with_error!(&env, Error::PremiumTooHigh);
        }
        let v = vault(&env);
        // the premium arrives with the sale, so it can back the payout too
        if q.max_payout > v.free + q.premium {
            panic_with_error!(&env, Error::VaultFull);
        }
        let mut open = open(&env);
        if open.len() >= MAX_OPEN {
            panic_with_error!(&env, Error::VaultFull);
        }
        let c = cfg(&env);
        TokenClient::new(&env, &c.usdc).transfer(&buyer, &env.current_contract_address(), &q.premium);
        let id: u64 = env.storage().instance().get(&Key::NextId).unwrap();
        env.storage().instance().set(&Key::NextId, &(id + 1));
        let note = Note {
            id,
            owner: buyer.clone(),
            market: market.clone(),
            up,
            leverage,
            cap_bps,
            notional,
            strike: q.spot,
            premium: q.premium,
            max_payout: q.max_payout,
            vol_bps: q.vol_bps,
            opened: env.ledger().timestamp(),
            expiry: q.expiry,
            settled: false,
            settle_price: 0,
            payout: 0,
            refunded: false,
        };
        set_note(&env, &note);
        open.push_back((id, note.premium, note.opened, note.expiry));
        env.storage().instance().set(&Key::Open, &open);
        add(&env, &Key::Locked, q.max_payout);
        add(&env, &Key::Premiums, q.premium);
        let okey = Key::Owner(buyer.clone());
        let mut mine: Vec<u64> = env.storage().persistent().get(&okey).unwrap_or(Vec::new(&env));
        mine.push_back(id);
        env.storage().persistent().set(&okey, &mine);
        env.storage().persistent().extend_ttl(&okey, TTL, TTL);
        bump(&env);
        NoteBought { owner: buyer, id, market, premium: q.premium, max_payout: q.max_payout, strike: q.spot, expiry: q.expiry }
            .publish(&env);
        id
    }

    /// Settles an expired note from its feed's recorded price. Anyone may call.
    /// It goes through whether or not the owner can receive USDC: a payout
    /// that can't be sent is owed to them. Returns the payout.
    pub fn settle(env: Env, id: u64) -> i128 {
        let mut note = get_note(&env, id);
        if note.settled {
            panic_with_error!(&env, Error::Settled);
        }
        let now = env.ledger().timestamp();
        if now < note.expiry {
            panic_with_error!(&env, Error::NotExpired);
        }
        let Some((price, at)) = settlement_price(&env, &market(&env, &note.market), note.expiry) else {
            panic_with_error!(&env, Error::PriceUnavailable)
        };
        let payout = payout_of(&note, price);
        note.settle_price = price;
        add(&env, &Key::Payouts, payout);
        close(&env, &mut note, payout);
        NoteSettled { owner: note.owner, id, settle_price: price, settle_time: at, payout }.publish(&env);
        payout
    }

    /// Gives the premium back if a note's feed has recorded no price since its
    /// end, 7 days after it. Anyone may call. While there is a price, however
    /// late it came, the note can only be settled.
    pub fn refund(env: Env, id: u64) -> i128 {
        let mut note = get_note(&env, id);
        if note.settled {
            panic_with_error!(&env, Error::Settled);
        }
        if env.ledger().timestamp() < note.expiry + REFUND_AFTER {
            panic_with_error!(&env, Error::TooEarly);
        }
        // A feed that fails counts as no price, so a caller mustn't be able to
        // make it fail, by calling from so deep that no further call fits. In
        // that case this call fails first, and with it the refund. It reaches
        // one level deep, as the feeds do, which call nobody else.
        vault(&env);
        if settlement_price(&env, &market(&env, &note.market), note.expiry).is_some() {
            panic_with_error!(&env, Error::HasPrice);
        }
        let usdc = note.premium;
        note.refunded = true;
        add(&env, &Key::Premiums, -usdc);
        close(&env, &mut note, usdc);
        NoteRefunded { owner: note.owner, id, usdc }.publish(&env);
        usdc
    }

    /// Sends an owner all they are owed. Anyone may call; only the owner is
    /// paid. If they still can't receive USDC it fails and they stay owed.
    pub fn claim(env: Env, owner: Address) -> i128 {
        let usdc = owed(&env, &owner);
        if usdc == 0 {
            panic_with_error!(&env, Error::NothingOwed);
        }
        env.storage().persistent().remove(&Key::Owed(owner.clone()));
        add(&env, &Key::OwedTotal, -usdc);
        if !send(&env, &owner, usdc) {
            panic_with_error!(&env, Error::CannotReceive);
        }
        bump(&env);
        OwedPaid { owner, usdc }.publish(&env);
        usdc
    }

    /// USDC that waits for this owner.
    pub fn owed(env: Env, owner: Address) -> i128 {
        owed(&env, &owner)
    }

    /// USDC that waits for owners, all together. It is in the contract, but
    /// not in the vault's `assets`.
    pub fn owed_total(env: Env) -> i128 {
        get_i(&env, &Key::OwedTotal)
    }

    pub fn note(env: Env, id: u64) -> Note {
        get_note(&env, id)
    }

    pub fn notes_of(env: Env, owner: Address) -> Vec<u64> {
        env.storage().persistent().get(&Key::Owner(owner)).unwrap_or(Vec::new(&env))
    }

    pub fn open_notes(env: Env) -> Vec<u64> {
        let mut ids = Vec::new(&env);
        for (id, ..) in open(&env).iter() {
            ids.push_back(id);
        }
        ids
    }

    pub fn next_id(env: Env) -> u64 {
        env.storage().instance().get(&Key::NextId).unwrap()
    }
}

// ------------------------------------------------------------------ helpers

fn cfg(env: &Env) -> Config {
    env.storage().instance().get(&Key::Config).unwrap()
}

fn bump(env: &Env) {
    env.storage().instance().extend_ttl(TTL, TTL);
}

fn get_i(env: &Env, k: &Key) -> i128 {
    env.storage().instance().get(k).unwrap_or(0)
}

fn add(env: &Env, k: &Key, d: i128) {
    env.storage().instance().set(k, &(get_i(env, k) + d));
}

fn open(env: &Env) -> Vec<Running> {
    env.storage().instance().get(&Key::Open).unwrap()
}

/// Ends a note: frees what it locked, and sends its owner `usdc` or books it
/// as owed.
fn close(env: &Env, note: &mut Note, usdc: i128) {
    note.settled = true;
    note.payout = usdc;
    set_note(env, note);
    let mut open = open(env);
    if let Some(i) = open.iter().position(|(id, ..)| id == note.id) {
        open.remove(i as u32);
    }
    env.storage().instance().set(&Key::Open, &open);
    add(env, &Key::Locked, -note.max_payout);
    if usdc > 0 && !send(env, &note.owner, usdc) {
        let k = Key::Owed(note.owner.clone());
        env.storage().persistent().set(&k, &(owed(env, &note.owner) + usdc));
        env.storage().persistent().extend_ttl(&k, OWED_TTL, OWED_TTL);
        add(env, &Key::OwedTotal, usdc);
        NoteOwed { owner: note.owner.clone(), id: note.id, usdc }.publish(env);
    }
    bump(env);
}

fn owed(env: &Env, owner: &Address) -> i128 {
    env.storage().persistent().get(&Key::Owed(owner.clone())).unwrap_or(0)
}

/// Sends USDC and says whether it went out. A caller can't make this fail by
/// paying too little: the host ends the whole transaction when its budget or
/// its footprint runs out.
fn send(env: &Env, to: &Address, usdc: i128) -> bool {
    TokenClient::new(env, &cfg(env).usdc).try_transfer(&env.current_contract_address(), to, &usdc).is_ok()
}

fn set_lp(env: &Env, lp: &Address, v: i128) {
    let k = Key::LpShares(lp.clone());
    env.storage().persistent().set(&k, &v);
    env.storage().persistent().extend_ttl(&k, TTL, TTL);
}

fn set_note(env: &Env, n: &Note) {
    let k = Key::Note(n.id);
    env.storage().persistent().set(&k, n);
    env.storage().persistent().extend_ttl(&k, TTL, TTL);
}

fn get_note(env: &Env, id: u64) -> Note {
    match env.storage().persistent().get(&Key::Note(id)) {
        Some(n) => n,
        None => panic_with_error!(env, Error::UnknownNote),
    }
}

fn market(env: &Env, id: &Symbol) -> Market {
    match env.storage().instance().get(&Key::Market(id.clone())) {
        Some(m) => m,
        None => panic_with_error!(env, Error::UnknownMarket),
    }
}

fn vault(env: &Env) -> VaultState {
    // what is owed to owners is here too, but isn't the writers' any more
    let assets = TokenClient::new(env, &cfg(env).usdc).balance(&env.current_contract_address()) - get_i(env, &Key::OwedTotal);
    let locked = get_i(env, &Key::Locked);
    let shares = get_i(env, &Key::Shares);
    let open = open(env);
    let now = env.ledger().timestamp();
    let mut unearned = 0;
    for (_, premium, opened, expiry) in open.iter() {
        if now < expiry {
            unearned += mul_div_ceil(premium, (expiry - now) as i128, (expiry - opened) as i128);
        }
    }
    VaultState {
        assets,
        locked,
        free: (assets - locked).max(0),
        shares,
        share_price: if shares > 0 { mul_div_floor(assets - unearned, SCALAR_7, shares) } else { SCALAR_7 },
        open_notes: open.len(),
        premiums: get_i(env, &Key::Premiums),
        payouts: get_i(env, &Key::Payouts),
        unearned,
    }
}

fn quote(env: &Env, id: &Symbol, up: bool, leverage: i128, cap_bps: u32, notional: i128, tenor: u64) -> Quote {
    let c = cfg(env);
    let m = market(env, id);
    if !m.enabled {
        panic_with_error!(env, Error::MarketOff);
    }
    let max_cap = if up { 10_000 } else { 9_000 };
    if leverage < SCALAR_7
        || leverage > c.max_leverage
        || cap_bps < 100
        || cap_bps > max_cap
        || notional < SCALAR_7
        || tenor < c.min_tenor
        || tenor > c.max_tenor
    {
        panic_with_error!(env, Error::BadTerms);
    }
    let feed = PriceFeedClient::new(env, &m.feed);
    let asset = Asset::Other(m.ticker.clone());
    let spot = match feed.lastprice(&asset) {
        Some(p) if p.price > 0 && p.timestamp + c.max_age >= env.ledger().timestamp() => p,
        _ => panic_with_error!(env, Error::StaleOracle),
    };
    let hist = feed.prices(&asset, &HISTORY).unwrap_or(Vec::new(env));
    let mut pts: [(i128, u64); HISTORY as usize + 1] = [(0, 0); HISTORY as usize + 1];
    let mut n = 0usize;
    for p in hist.iter() {
        if n >= pts.len() {
            break;
        }
        pts[n] = (p.price, p.timestamp);
        n += 1;
    }
    let realised = realised_vol(&pts[..n]).unwrap_or(0);
    let floor = m.vol_floor_bps as i128 * WAD / BPS;
    let vol = realised.max(floor).min(5 * WAD);
    let t = tenor as i128 * WAD / math::SECONDS_PER_YEAR;
    let cap = cap_bps as i128 * WAD / BPS;
    let per_unit = capped_move_value(vol, t, cap, up);
    // notional (7 dp) x leverage (7 dp) x per_unit (WAD)
    let exposure = mul_div_floor(notional, leverage, SCALAR_7);
    let fair = mul_div_floor(exposure, per_unit, WAD);
    let max_payout = mul_div_floor(exposure, cap_bps as i128, BPS);
    let premium = mul_div_floor(fair, BPS + c.margin_bps as i128, BPS).max(SCALAR_7 / 100).min(max_payout);
    Quote {
        market: id.clone(),
        up,
        leverage,
        cap_bps,
        notional,
        spot: spot.price,
        spot_time: spot.timestamp,
        realised_vol_bps: (realised * BPS / WAD) as u32,
        vol_bps: (vol * BPS / WAD) as u32,
        fair,
        premium,
        max_payout,
        expiry: env.ledger().timestamp() + tenor,
        history_points: n as u32,
    }
}

/// The feed's price for the first 5-minute slot at or after expiry. If that
/// record is gone from the feed's history, the oldest record after expiry
/// that is still in the last 20 is used; failing that, the latest price if
/// it is from after expiry. `None`: there is no price yet, or the feed is
/// broken or gone. A feed that fails is asked nothing more, so that it can't
/// answer with a later price than the one it owes.
fn settlement_price(env: &Env, m: &Market, expiry: u64) -> Option<(i128, u64)> {
    let feed = PriceFeedClient::new(env, &m.feed);
    let asset = Asset::Other(m.ticker.clone());
    let Ok(Ok(res @ 1..)) = feed.try_resolution() else { return None };
    let slot = expiry.div_ceil(res as u64) * res as u64;
    let Ok(Ok(exact)) = feed.try_price(&asset, &slot) else { return None };
    if let Some(p) = exact {
        if p.price > 0 {
            return Some((p.price, p.timestamp));
        }
    }
    let mut best: Option<(i128, u64)> = None;
    let Ok(Ok(hist)) = feed.try_prices(&asset, &HISTORY) else { return None };
    if let Some(hist) = hist {
        for p in hist.iter() {
            if p.timestamp >= expiry && p.price > 0 {
                match best {
                    Some((_, t)) if t <= p.timestamp => {}
                    _ => best = Some((p.price, p.timestamp)),
                }
            }
        }
    }
    if best.is_some() {
        return best;
    }
    match feed.try_lastprice(&asset) {
        Ok(Ok(Some(p))) if p.timestamp >= expiry && p.price > 0 => Some((p.price, p.timestamp)),
        _ => None,
    }
}

pub fn payout_of(n: &Note, price: i128) -> i128 {
    // move in bps of strike, signed in the note's direction
    let mv = if n.up { price - n.strike } else { n.strike - price };
    if mv <= 0 {
        return 0;
    }
    // a move as big as the strike is past every cap; without this an absurd
    // price would overflow below, and the note could never settle
    let mv = mv.min(n.strike);
    // parts per billion keeps sub-bps moves
    let mv_ppb = mul_div_floor(mv, 1_000_000_000, n.strike).min(n.cap_bps as i128 * 100_000);
    let exposure = mul_div_floor(n.notional, n.leverage, SCALAR_7);
    mul_div_floor(exposure, mv_ppb, 1_000_000_000).min(n.max_payout)
}

#[cfg(test)]
mod test;
#[cfg(test)]
mod owed_test;
#[cfg(test)]
mod fair_test;
#[cfg(test)]
mod random_test;
#[cfg(test)]
mod refund_test;
#[cfg(test)]
mod full_test;
