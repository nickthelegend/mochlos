//! The rules one by one, with the real stock feed beside it, real signatures and the host's own Stellar asset contract as USDC.
extern crate std;
use super::*;
use ed25519_dalek::{Signer, SigningKey};
use mochlos_stock_feed::{StockFeed, StockFeedClient};
use core::cell::RefCell;
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Events as _, IssuerFlags, Ledger, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    vec, BytesN, Event as _,
};

/// A multiple of ten.
pub const T0: u64 = 1_800_000_000;
pub const U: i128 = USDC;
/// One dollar as a price.
pub const D: i128 = 100_000_000_000_000;
pub const SPY: Symbol = symbol_short!("SPY");
pub const NVDA: Symbol = symbol_short!("NVDA");
pub const NAMES: [Symbol; 3] = [symbol_short!("KRAKEN"), symbol_short!("GATE"), symbol_short!("RAYDIUM")];

pub struct W {
    pub env: Env,
    pub t: TradeClient<'static>,
    pub feed: StockFeedClient<'static>,
    pub usdc: TokenClient<'static>,
    pub keys: [SigningKey; 3],
    pub admin: Address,
    pub lp: Address,
    pub keeper: Address,
    /// Everybody who ever got USDC here. Only they can be owed any.
    pub people: RefCell<std::vec::Vec<Address>>,
}

pub fn market_of(ticker: Symbol) -> Market {
    Market { ticker, max_leverage: 2_000, tolerance_bps: 30, spread_bps: 0, largest_bps: 5_000, total_bps: 20_000, net_bps: 10_000, counted: i128::MAX / 50_000 }
}

/// SPY and NVDA up to 20x, no spread, and a pool with 10,000 USDC for each of them.
pub fn world() -> W {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().with_mut(|l| {
        l.timestamp = T0;
        l.max_entry_ttl = 3_110_400;
        l.min_persistent_entry_ttl = 2_000_000;
    });
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let keys = [1u8, 2, 3].map(|n| SigningKey::from_bytes(&[n; 32]));
    let mut three = Vec::new(&env);
    for (name, k) in NAMES.iter().zip(&keys) {
        three.push_back((name.clone(), BytesN::from_array(&env, &k.verifying_key().to_bytes())));
    }
    let feed = env.register(StockFeed, (admin.clone(), three, vec![&env, SPY, NVDA]));
    let id = env.register(Trade, (admin.clone(), sac.address(), feed.clone()));
    let w = W {
        t: TradeClient::new(&env, &id),
        feed: StockFeedClient::new(&env, &feed),
        usdc: TokenClient::new(&env, &sac.address()),
        keys,
        admin,
        lp: Address::generate(&env),
        keeper: Address::generate(&env),
        people: RefCell::default(),
        env,
    };
    w.mint(&w.lp, 20_000 * U);
    for ticker in [SPY, NVDA] {
        w.t.set_market(&market_of(ticker.clone()));
        w.t.ask_deposit(&w.lp, &ticker, &(10_000 * U), &0);
    }
    w
}

pub fn err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

/// `exact`, or a stroop less: units are rounded, and always for the pool.
pub fn about(exact: i128, got: i128) -> i128 {
    if got == exact - 1 { got } else { exact }
}

/// Refused with exactly this error, and nothing else.
macro_rules! refused {
    ($call:expr, $e:expr) => {
        assert_eq!($call.err().expect("this should be refused").unwrap(), err($e))
    };
}
pub(crate) use refused;

impl W {
    pub fn sac(&self) -> StellarAssetClient<'static> {
        StellarAssetClient::new(&self.env, &self.usdc.address)
    }
    pub fn mint(&self, to: &Address, usdc: i128) {
        self.sac().mint(to, &usdc);
        if !self.people.borrow().contains(to) {
            self.people.borrow_mut().push(to.clone());
        }
    }
    pub fn trader(&self, usdc: i128) -> Address {
        let a = Address::generate(&self.env);
        self.mint(&a, usdc);
        a
    }
    pub fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }
    pub fn at(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }
    pub fn map(&self, prices: &[(Symbol, i128)]) -> Map<Symbol, i128> {
        let mut m = Map::new(&self.env);
        for (s, p) in prices {
            m.set(s.clone(), *p);
        }
        m
    }
    pub fn sign(&self, k: usize, msg: Bytes) -> BytesN<64> {
        let msg: std::vec::Vec<u8> = msg.iter().collect();
        BytesN::from_array(&self.env, &self.keys[k].sign(&msg).to_bytes())
    }
    pub fn report(&self, i: usize, at: u64, prices: &[(Symbol, i128)]) -> Report {
        let prices = self.map(prices);
        Report { by: NAMES[i].clone(), sig: self.sign(i, self.t.message(&at, &prices)), prices }
    }
    /// One price of SPY for each reporter; 0 is a report without one.
    pub fn three(&self, at: u64, said: [i128; 3]) -> Tick {
        let mut reports = Vec::new(&self.env);
        for (i, p) in said.into_iter().enumerate() {
            reports.push_back(if p == 0 { self.report(i, at, &[]) } else { self.report(i, at, &[(SPY, p)]) });
        }
        Tick { at, reports }
    }
    /// All three say the same about SPY.
    pub fn tick(&self, at: u64, price: i128) -> Tick {
        self.three(at, [price; 3])
    }
    pub fn order(&self, who: &Address, long: bool, stake: i128, leverage: u32) -> u64 {
        self.t.open(who, &SPY, &long, &stake, &leverage, &0, &false, &0, &0)
    }
    /// Into SPY's pool while nothing is open, which is done at once.
    pub fn put(&self, lp: &Address, usdc: i128) -> i128 {
        self.t.ask_deposit(lp, &SPY, &usdc, &0)
    }
    /// Moves on to the tick of what this person asked of SPY's pool, and settles it at this price.
    pub fn settled(&self, lp: &Address, price: i128) -> i128 {
        let at = first_tick(self.t.ask(lp, &SPY).unwrap().asked);
        self.at(at + 4);
        let got = self.t.settle_ask(lp, &SPY, &Some(self.tick(at, price)));
        self.check();
        got
    }
    /// What this person asked of SPY's pool, after its tick can't come any more.
    pub fn settled_late(&self, lp: &Address) -> i128 {
        self.at(self.now().max(first_tick(self.t.ask(lp, &SPY).unwrap().asked) + WINDOW + 1));
        let got = self.t.settle_ask(lp, &SPY, &None);
        self.check();
        got
    }
    /// Moves on to the request's tick and fills it at this price.
    pub fn fill(&self, id: u64, price: i128) -> State {
        let at = first_tick(self.t.position(&id).asked);
        self.at(at + 4);
        let got = self.t.fill(&id, &self.tick(at, price), &self.keeper);
        self.check();
        got
    }
    pub fn opened(&self, who: &Address, long: bool, stake: i128, leverage: u32, price: i128) -> u64 {
        let id = self.order(who, long, stake, leverage);
        assert_eq!(self.fill(id, price), State::Open);
        id
    }
    /// Closes all of it at this price and returns what the trader got.
    pub fn closed(&self, id: u64, price: i128) -> i128 {
        let p = self.t.position(&id);
        let before = self.usdc.balance(&p.owner);
        self.t.close(&id, &10_000);
        self.fill(id, price);
        self.usdc.balance(&p.owner) - before
    }
    /// The next two ticks at these prices, and the ledger right after them.
    pub fn next_two(&self, a: i128, b: i128) -> (Tick, Tick) {
        let t = (self.now() / 10 + 1) * 10;
        self.at(t + 12);
        (self.tick(t, a), self.tick(t + 10, b))
    }
    /// Holds after every call: every USDC is in exactly one pool or owed to somebody, and what positions could win is in their own
    /// pool, whatever the others have.
    pub fn check(&self) {
        let mut held: i128 = self.people.borrow().iter().map(|a| self.t.owed(a)).sum();
        for (m, b, p) in self.t.markets().iter() {
            held += p.usdc + p.stakes + p.waiting;
            assert!(p.usdc >= p.locked && p.locked >= 0 && p.stakes >= 0 && p.waiting >= 0, "{:?} {p:?}", m.ticker);
            assert_eq!((p.locked, p.stakes), (b.long.max_win + b.short.max_win, b.long.stake + b.short.stake), "{:?}", m.ticker);
        }
        assert_eq!(self.usdc.balance(&self.t.address), held, "every USDC in one place");
    }
}

// ------------------------------------------------------------------ opening

#[test]
fn opens_at_the_first_tick_after_the_ledger_that_took_it_and_at_no_other() {
    let w = world();
    let a = w.trader(100 * U);
    w.at(T0 + 3);
    let id = w.order(&a, true, 100 * U, 2_000);
    assert_eq!((w.usdc.balance(&a), w.t.pool(&SPY).waiting), (0, 100 * U));
    // T0 was before it, T0 + 20 comes after the first
    w.at(T0 + 21);
    refused!(w.t.try_fill(&id, &w.tick(T0, 700 * D), &w.keeper), Error::WrongTick);
    refused!(w.t.try_fill(&id, &w.tick(T0 + 20, 700 * D), &w.keeper), Error::WrongTick);
    assert_eq!(w.t.fill(&id, &w.tick(T0 + 10, 700 * D), &w.keeper), State::Open);
    let p = w.t.position(&id);
    assert_eq!((p.entry, p.size, p.opened), (700 * D, 2_000 * U, T0 + 10));
    // 0.05% of 2,000 is 1 USDC; the caller gets 0.02 of it
    assert_eq!((p.stake, p.fees, p.max_win), (99 * U, U, 500 * U));
    let pool = w.t.pool(&SPY);
    assert_eq!((pool.waiting, pool.stakes, pool.locked), (0, 99 * U, 500 * U));
    assert_eq!((w.usdc.balance(&w.keeper), pool.usdc), (REWARD, 10_000 * U + U - REWARD));
    w.check();
    refused!(w.t.try_fill(&id, &w.tick(T0 + 20, 700 * D), &w.keeper), Error::WrongState);
}

#[test]
fn a_tick_within_two_seconds_of_the_ledger_doesnt_count_yet() {
    for (after, first) in [(0, 10), (7, 10), (8, 20), (9, 20), (10, 20), (17, 20), (18, 30)] {
        assert_eq!(first_tick(T0 + after), T0 + first, "asked {after} s after");
    }
}

#[test]
fn a_tick_that_never_came_gives_the_stake_back() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.order(&a, true, 100 * U, 2_000);
    // until 30 s after its tick anybody can still fill it, and nobody can take it back
    w.at(T0 + 10 + 30);
    refused!(w.t.try_cancel(&id), Error::TooEarly);
    w.at(T0 + 10 + 31);
    refused!(w.t.try_fill(&id, &w.tick(T0 + 10, 700 * D), &w.keeper), Error::TooLate);
    refused!(w.t.try_fill(&id, &w.tick(T0 + 40, 700 * D), &w.keeper), Error::TooLate);
    refused!(w.t.try_ask_again(&id), Error::WrongState);
    w.t.cancel(&id);
    let p = w.t.position(&id);
    assert_eq!((p.state, p.why, p.paid, w.usdc.balance(&a)), (State::Back, Why::NoTick, 100 * U, 100 * U));
    refused!(w.t.try_cancel(&id), Error::WrongState);
    assert_eq!((w.t.positions_of(&a).len(), w.t.past_of(&a).len()), (0, 1));
    w.check();
}

#[test]
fn a_price_worse_than_the_limit_gives_the_stake_back() {
    for (long, limit, bad, good) in [(true, 700, 701, 700), (false, 700, 699, 700)] {
        let w = world();
        let a = w.trader(100 * U);
        let open = || w.t.open(&a, &SPY, &long, &(50 * U), &1_000, &(limit * D), &false, &0, &0);
        let id = open();
        assert_eq!(w.fill(id, bad * D), State::Back);
        assert_eq!((w.t.position(&id).why, w.usdc.balance(&a)), (Why::Limit, 100 * U));
        let id = open();
        assert_eq!(w.fill(id, good * D), State::Open);
    }
}

#[test]
fn exits_that_are_passed_already_give_the_stake_back() {
    let w = world();
    let a = w.trader(100 * U);
    for (long, take, stop, back) in [
        (true, 700, 0, true),
        (true, 0, 700, true),
        (true, 701, 699, false),
        (false, 700, 0, true),
        (false, 0, 700, true),
        (false, 699, 701, false),
    ] {
        let id = w.t.open(&a, &SPY, &long, &(10 * U), &1_000, &0, &false, &(take * D), &(stop * D));
        assert_eq!(w.fill(id, 700 * D) == State::Back, back, "{long} {take} {stop}");
        assert_eq!(w.t.position(&id).why, if back { Why::Exits } else { Why::Running });
    }
}

#[test]
fn the_spread_makes_the_opening_worse_and_nothing_else() {
    let w = world();
    let a = w.trader(1_000 * U);
    w.t.set_market(&Market { spread_bps: 10, ..market_of(SPY) });
    let (long, short) = (w.opened(&a, true, 100 * U, 1_000, 700 * D), w.opened(&a, false, 100 * U, 1_000, 700 * D));
    assert_eq!(w.t.position(&long).entry, 7_007 * D / 10);
    assert_eq!(w.t.position(&short).entry, 6_993 * D / 10);
    // closing has none: only the 0.1% of the opening is lost, besides the fees
    let p = w.t.position(&long);
    w.closed(long, 700 * D);
    let end = w.t.position(&long);
    assert_eq!(end.exit, 700 * D);
    assert_eq!(end.paid, p.stake + profit(true, p.size, p.units, 700 * D).unwrap() - (end.fees - p.fees));
}

#[test]
fn refuses_orders_that_cant_be() {
    let w = world();
    let a = w.trader(1_000_000 * U);
    let open = |ticker: Symbol, long, stake, leverage, limit, rest, take, stop| {
        w.t.try_open(&a, &ticker, &long, &stake, &leverage, &limit, &rest, &take, &stop)
    };
    refused!(open(symbol_short!("GME"), true, 10 * U, 1_000, 0, false, 0, 0), Error::UnknownMarket);
    refused!(open(SPY, true, U - 1, 1_000, 0, false, 0, 0), Error::BadStake);
    refused!(open(SPY, true, 100_000 * U + 1, 1_000, 0, false, 0, 0), Error::BadStake);
    refused!(open(SPY, true, -U, 1_000, 0, false, 0, 0), Error::BadStake);
    refused!(open(SPY, true, 10 * U, 199, 0, false, 0, 0), Error::BadLeverage);
    refused!(open(SPY, true, 10 * U, 2_001, 0, false, 0, 0), Error::BadLeverage);
    refused!(open(SPY, true, 10 * U, 1_000, 0, true, 0, 0), Error::BadPrices);
    refused!(open(SPY, true, 10 * U, 1_000, -D, false, 0, 0), Error::BadPrices);
    refused!(open(SPY, true, 10 * U, 1_000, 0, false, 690 * D, 710 * D), Error::BadPrices);
    refused!(open(SPY, false, 10 * U, 1_000, 0, false, 710 * D, 690 * D), Error::BadPrices);
    refused!(open(SPY, true, 10 * U, 1_000, 0, false, 1, 0), Error::BadPrices);
    // 5,001 USD is more than half the pool
    refused!(open(SPY, true, 2_5005 * U / 100, 2_000, 0, false, 0, 0), Error::Full);
    for _ in 0..10 {
        w.order(&a, true, U, 200);
    }
    refused!(open(SPY, true, U, 200, 0, false, 0, 0), Error::TooMany);
    w.check();
}

#[test]
fn every_win_is_locked_before_it_opens() {
    let w = world();
    let a = w.trader(10_000 * U);
    w.t.set_market(&Market { largest_bps: 50_000, total_bps: 50_000, net_bps: 50_000, ..market_of(SPY) });
    // each could win 3,750: two fit into three quarters of a pool of 10,000, asked for at the same time or not
    let ids = [0, 1, 2].map(|_| w.order(&a, true, 750 * U, 2_000));
    let t = w.tick(T0 + 10, 700 * D);
    w.at(T0 + 12);
    assert_eq!(ids.map(|id| w.t.fill(&id, &t, &w.keeper)), [State::Open, State::Open, State::Back]);
    assert_eq!(w.t.position(&ids[2]).why, Why::Full);
    assert_eq!(w.t.pool(&SPY).locked, 7_500 * U);
    refused!(w.t.try_open(&a, &SPY, &true, &(10 * U), &2_000, &0, &false, &0, &0), Error::Full);
    w.check();
    // both win all they can, and are paid in full
    for id in &ids[..2] {
        let p = w.t.position(id);
        let got = w.closed(*id, 1_400 * D);
        assert_eq!(got, p.stake + 3_750 * U - 75 * U / 10 - hold_fee(p.size, w.t.position(id).ended - p.opened));
    }
    w.check();
}

#[test]
fn limits_of_a_ticker_hold_for_one_for_all_and_for_one_side() {
    let w = world();
    let a = w.trader(10_000 * U);
    w.t.set_market(&Market { largest_bps: 2_000, total_bps: 5_000, net_bps: 2_500, ..market_of(SPY) });
    refused!(w.t.try_open(&a, &SPY, &true, &(201 * U), &1_000, &0, &false, &0, &0), Error::Full);
    w.opened(&a, true, 200 * U, 1_000, 700 * D);
    // 2,000 long: another 600 would be more than 2,500 on one side
    refused!(w.t.try_open(&a, &SPY, &true, &(60 * U), &1_000, &0, &false, &0, &0), Error::Full);
    // shorts bring it back, 2,000 of them make 4,000 together
    w.opened(&a, false, 200 * U, 1_000, 700 * D);
    // and 1,100 more on either side would be over 5,000 of both
    refused!(w.t.try_open(&a, &SPY, &false, &(110 * U), &1_000, &0, &false, &0, &0), Error::Full);
    w.opened(&a, false, 90 * U, 1_000, 700 * D);
    // the other ticker has limits of its own
    w.t.open(&a, &NVDA, &true, &(200 * U), &1_000, &0, &false, &0, &0);
}

/// Longs minus shorts may be over the limit, after others closed or the admin narrowed it. Then only what brings it down fits,
/// and nothing that turns it around.
#[test]
fn a_net_over_its_limit_only_comes_down() {
    let w = world();
    let a = w.trader(5_000 * U);
    w.opened(&a, true, 250 * U, 2_000, 700 * D);
    w.t.set_market(&Market { largest_bps: 10_000, net_bps: 1_000, ..market_of(SPY) });
    let short = |usd: i128| w.t.try_open(&a, &SPY, &false, &(usd * U / 20), &2_000, &0, &false, &0, &0);
    // from 5,000 long to 1,001 short, and further
    refused!(short(6_001), Error::Full);
    refused!(short(9_999), Error::Full);
    refused!(w.t.try_open(&a, &SPY, &true, &U, &200, &0, &false, &0, &0), Error::Full);
    // 4,999 long is still over the limit, but closer
    assert!(short(100).is_ok());
    // within the limit it may turn around
    assert!(short(6_000).is_ok());
}

// ------------------------------------------------------------------ closing

#[test]
fn a_long_and_a_short_get_what_the_move_is_worth() {
    for (long, price, moved) in [(true, 714, 2), (true, 686, -2), (false, 686, 2), (false, 714, -2)] {
        let w = world();
        let a = w.trader(100 * U);
        let id = w.opened(&a, long, 100 * U, 2_000, 700 * D);
        let got = w.closed(id, price * D);
        let p = w.t.position(&id);
        // 2% of 2,000 is 40; 1 USDC each to open and to close, and holding for `ended - opened` seconds
        let held = hold_fee(2_000 * U, p.ended - p.opened);
        assert_eq!(got, about(98 * U + moved * 20 * U - held, got), "{long} {price}");
        assert_eq!((p.state, p.why, p.exit, p.paid, p.size, p.stake), (State::Closed, Why::Asked, price * D, got, 0, 0));
        assert_eq!(p.fees, 2 * U + held);
        assert_eq!((w.t.pool(&SPY).locked, w.t.pool(&SPY).stakes), (0, 0));
        assert_eq!(w.t.pool(&SPY).usdc, 10_100 * U - got - 2 * REWARD);
    }
}

#[test]
fn holding_costs_by_the_hour() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    let opened = w.t.position(&id).opened;
    w.at(opened + 24 * 3_600 - 8);
    // 24 hours at 0.1 USDC, besides 2 for opening and closing
    let got = w.closed(id, 700 * D);
    assert_eq!(got, about(98 * U - 24 * U / 10, got));
}

#[test]
fn closes_at_the_first_tick_after_it_was_asked_and_cant_choose_another() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    w.at(T0 + 100);
    w.t.close(&id, &10_000);
    refused!(w.t.try_close(&id, &10_000), Error::Closing);
    refused!(w.t.try_ask_again(&id), Error::TooEarly);
    refused!(w.t.try_cancel(&id), Error::WrongState);
    w.at(T0 + 125);
    refused!(w.t.try_fill(&id, &w.tick(T0 + 100, 700 * D), &w.keeper), Error::WrongTick);
    refused!(w.t.try_fill(&id, &w.tick(T0 + 120, 700 * D), &w.keeper), Error::WrongTick);
    w.t.fill(&id, &w.tick(T0 + 110, 700 * D), &w.keeper);
    assert_eq!(w.t.position(&id).ended, T0 + 110);
}

#[test]
fn never_closes_at_the_tick_it_opened_at() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.order(&a, true, 100 * U, 2_000);
    // the ledger is some seconds behind the tick
    w.at(T0 + 5);
    w.t.fill(&id, &w.tick(T0 + 10, 700 * D), &w.keeper);
    w.t.close(&id, &10_000);
    refused!(w.t.try_fill(&id, &w.tick(T0 + 10, 700 * D), &w.keeper), Error::WrongTick);
    w.at(T0 + 15);
    w.t.fill(&id, &w.tick(T0 + 20, 700 * D), &w.keeper);
}

/// 1% closes at a tick that shows a good price, and then the other 99% are asked for while the ledger is still behind it.
#[test]
fn a_rest_never_closes_at_the_tick_of_the_first_part() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    w.at(T0 + 53);
    w.t.close(&id, &100);
    let t = w.tick(T0 + 60, 714 * D);
    w.at(T0 + 54);
    w.t.fill(&id, &t, &w.keeper);
    w.at(T0 + 55);
    w.t.close(&id, &10_000);
    refused!(w.t.try_fill(&id, &t, &w.keeper), Error::WrongTick);
    assert_eq!(first_tick(w.t.position(&id).asked), T0 + 70);
}

#[test]
fn a_close_never_expires() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    w.t.close(&id, &10_000);
    // a week without a single tick
    w.at(T0 + 7 * 86_400);
    refused!(w.t.try_fill(&id, &w.tick(T0 + 7 * 86_400, 700 * D), &w.keeper), Error::TooLate);
    // anybody asks again, and it fills at the first tick after that
    w.t.ask_again(&id);
    assert_eq!(w.t.position(&id).closing_bps, 10_000);
    assert_eq!(w.fill(id, 700 * D), State::Closed);
}

#[test]
fn a_close_that_waited_ten_minutes_takes_prices_up_to_one_percent_apart() {
    let w = world();
    let a = w.trader(1_000 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    let far = |at: u64| w.three(at, [700 * D, 706 * D, 0]);
    w.t.close(&id, &10_000);
    let since = w.now();
    assert_eq!(w.t.position(&id).close_since, since);
    // the owner asking again, for another share, and anybody asking again: the time of the first request stays
    w.at(first_tick(since) + WINDOW + 1);
    w.t.close(&id, &5_000);
    w.at(since + WIDE_AFTER - 15);
    w.t.ask_again(&id);
    let p = w.t.position(&id);
    assert_eq!((p.close_since, p.closing_bps), (since, 5_000));
    // the last tick before the ten minutes are over
    let at = first_tick(p.asked);
    assert!(at < since + WIDE_AFTER && at + 10 >= since + WIDE_AFTER, "{at}");
    w.at(at + 1);
    refused!(w.t.try_fill(&id, &far(at), &w.keeper), Error::NoPrice);
    w.at(at + WINDOW + 1);
    w.t.ask_again(&id);
    let at = first_tick(w.now());
    w.at(at + 1);
    refused!(w.t.try_fill(&id, &w.three(at, [700 * D, 708 * D, 0]), &w.keeper), Error::NoPrice);
    assert_eq!(w.t.fill(&id, &far(at), &w.keeper), State::Open);
    let p = w.t.position(&id);
    // the worse one of the two for a long
    assert_eq!((p.exit, p.closing_bps, p.close_since), (700 * D, 0, 0));
    // the next close starts from the beginning
    w.t.close(&id, &10_000);
    let at = first_tick(w.now());
    w.at(at + 1);
    refused!(w.t.try_fill(&id, &far(at), &w.keeper), Error::NoPrice);
    w.check();
}

#[test]
fn only_a_close_ever_takes_a_price_that_far_apart() {
    let w = world();
    let a = w.trader(1_000 * U);
    let id = w.t.open(&a, &SPY, &true, &(100 * U), &2_000, &0, &false, &(710 * D), &(690 * D));
    w.fill(id, 700 * D);
    // half of it is waiting for longer than ten minutes: the rest can end, but not on such prices
    w.t.close(&id, &5_000);
    w.at(w.now() + WIDE_AFTER);
    w.t.ask_again(&id);
    let t = (w.now() / 10 + 1) * 10;
    w.at(t + 12);
    let (x, y) = (w.three(t, [660 * D, 665 * D, 0]), w.three(t + 10, [660 * D, 665 * D, 0]));
    refused!(w.t.try_liquidate(&id, &x, &y, &w.keeper), Error::NoPrice);
    refused!(w.t.try_trigger(&id, &y, &w.keeper), Error::NoPrice);
    let order = w.order(&a, true, 100 * U, 2_000);
    let at = first_tick(w.now());
    w.at(at + 1);
    refused!(w.t.try_fill(&order, &w.three(at, [700 * D, 705 * D, 0]), &w.keeper), Error::NoPrice);
}

/// Written out, because the other tests go by the same names as the contract.
#[test]
fn the_times_and_shares_people_are_told() {
    assert_eq!((TICK, LEAD, WINDOW, FRESH, AHEAD, ALL_THREE), (10, 2, 30, 30, 10, 15));
    assert_eq!((WIDE_AFTER, REFUND_AFTER, NOTICE, REST, LP_WAIT), (600, 604_800, 86_400, 604_800, 3_600));
    assert_eq!((FEE_BPS, HOUR_PPM, LINE_BPS, MAX_WIN, LEAVING_BPS, TAKE_BPS, WIDE_BPS), (5, 50, 50, 5, 10, 25, 100));
    assert_eq!((MIN_LEVERAGE, MAX_LEVERAGE, LOCK_BPS, MAX_TICKERS), (200, 5_000, 7_500, 48));
}

#[test]
fn seven_days_without_a_price_give_the_stake_back_as_it_is() {
    let w = world();
    let a = w.trader(1_000 * U);
    let (id, half) = (w.opened(&a, true, 100 * U, 2_000, 700 * D), w.opened(&a, false, 100 * U, 1_000, 700 * D));
    let (before, pool) = (w.usdc.balance(&a), w.t.pool(&SPY));
    refused!(w.t.try_refund(&id), Error::WrongState);
    w.t.close(&id, &10_000);
    w.t.close(&half, &5_000);
    let since = w.now();
    // a request from before the seven days were over doesn't count, however long ago
    w.at(since + REFUND_AFTER - 1);
    w.t.ask_again(&half);
    w.at(since + 2 * REFUND_AFTER);
    refused!(w.t.try_refund(&id), Error::TooEarly);
    refused!(w.t.try_refund(&half), Error::TooEarly);
    // one more, and its tick has to be waited for
    w.t.ask_again(&id);
    w.t.ask_again(&half);
    w.at(first_tick(w.now()) + WINDOW);
    refused!(w.t.try_refund(&id), Error::TooEarly);
    w.at(first_tick(w.t.position(&id).asked) + WINDOW + 1);
    let p = w.t.position(&half);
    assert_eq!((w.t.refund(&id), w.t.refund(&half)), (99 * U, floor(p.stake, 1, 2)));
    let q = w.t.position(&id);
    assert_eq!((q.state, q.why, q.exit, q.paid, q.fees), (State::Closed, Why::Refund, 0, 99 * U, U));
    let q = w.t.position(&half);
    assert_eq!((q.state, q.closing_bps, q.close_since, q.size), (State::Open, 0, 0, 500 * U));
    assert_eq!(w.usdc.balance(&a) - before, 99 * U + p.stake / 2);
    // the pool neither won nor lost anything
    assert_eq!(w.t.pool(&SPY).usdc, pool.usdc);
    assert_eq!(w.t.pool(&SPY).locked, q.max_win);
    w.check();
    refused!(w.t.try_refund(&id), Error::WrongState);
    refused!(w.t.try_refund(&half), Error::WrongState);
}

/// Prices are there all the time, and only nobody brought one for a week. Then the close gets that price, and no refund: a loser
/// would get the stake back, and a winner lose the profit.
#[test]
fn there_is_no_refund_while_there_is_a_price() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    w.t.close(&id, &10_000);
    w.at(w.now() + REFUND_AFTER + 60);
    refused!(w.t.try_refund(&id), Error::TooEarly);
    w.t.ask_again(&id);
    refused!(w.t.try_refund(&id), Error::TooEarly);
    assert_eq!(w.fill(id, 690 * D), State::Closed);
    assert_eq!((w.t.position(&id).why, w.t.position(&id).exit), (Why::Asked, 690 * D));
}

#[test]
fn closes_in_parts() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    for share in [0, 10_001, 9_999] {
        refused!(w.t.try_close(&id, &share), Error::BadShare);
    }
    let p = w.t.position(&id);
    w.t.close(&id, &2_500);
    assert_eq!(w.fill(id, 714 * D), State::Open);
    let q = w.t.position(&id);
    assert_eq!((q.size, q.stake, q.max_win), (1_500 * U, p.stake * 3 / 4, 375 * U));
    assert_eq!((q.state, q.closing_bps, q.entry, q.leverage), (State::Open, 0, 700 * D, 2_000));
    assert_eq!(q.paid, w.usdc.balance(&a));
    assert_eq!(q.paid, about(p.stake / 4 + 10 * U - U / 4 - hold_fee(500 * U, q.ended - q.opened), q.paid));
    w.closed(id, 714 * D);
    // the parts come to what closing all of it at once would have, less a stroop or two of rounding and the longer hold
    let end = w.t.position(&id);
    let once = p.stake + 40 * U - U - hold_fee(500 * U, q.ended - q.opened) - hold_fee(1_500 * U, end.ended - end.opened);
    assert!((once - 3..=once).contains(&end.paid), "{} {once}", end.paid);
    let b = w.t.markets().get(0).unwrap().1;
    assert_eq!(b, Book::default());
}

#[test]
fn more_stake_moves_the_line_away() {
    let w = world();
    let a = w.trader(200 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    w.t.add(&id, &(50 * U));
    w.check();
    let p = w.t.position(&id);
    assert_eq!((p.put, p.stake, p.size, p.max_win), (150 * U, 149 * U, 2_000 * U, 500 * U));
    // 6% down would have been the end with 100
    let (x, y) = w.next_two(658 * D, 658 * D);
    refused!(w.t.try_liquidate(&id, &x, &y, &w.keeper), Error::NotReached);
    refused!(w.t.try_add(&id, &(U / 10 - 1)), Error::BadStake);
}

// ------------------------------------------------------------------ take profit, stop loss, the most it can win

#[test]
fn take_profit_pays_its_price_and_stop_loss_the_ticks() {
    for (long, take, stop, at, why, exit) in [
        (true, 710, 690, 711, Why::Take, 710),
        (true, 710, 690, 710, Why::Take, 710),
        (true, 710, 690, 688, Why::Stop, 688),
        (false, 690, 710, 689, Why::Take, 690),
        (false, 690, 710, 712, Why::Stop, 712),
    ] {
        let w = world();
        let a = w.trader(100 * U);
        let id = w.t.open(&a, &SPY, &long, &(100 * U), &1_000, &0, &false, &(take * D), &(stop * D));
        w.fill(id, 700 * D);
        w.at(T0 + 41);
        refused!(w.t.try_trigger(&id, &w.tick(T0 + 40, 700 * D), &w.keeper), Error::NotReached);
        assert_eq!(w.t.trigger(&id, &w.tick(T0 + 40, at * D), &w.keeper), why);
        let p = w.t.position(&id);
        assert_eq!((p.state, p.why, p.exit), (State::Closed, why, exit * D));
        assert_eq!(p.paid, w.usdc.balance(&a));
        w.check();
    }
}

/// A take profit below the market for a long, by mistake: it is reached at once, and pays 0.25% less than the tick at the worst.
#[test]
fn a_take_profit_on_the_wrong_side_gives_nothing_away() {
    for (long, take, at, exit) in [(true, 665, 720, 7_182), (true, 719, 720, 7_190), (false, 735, 680, 6_817), (false, 681, 680, 6_810)] {
        let w = world();
        let a = w.trader(100 * U);
        let id = w.opened(&a, long, 100 * U, 1_000, 700 * D);
        w.at(T0 + 35);
        w.t.exits(&id, &(take * D), &0);
        w.at(T0 + 41);
        assert_eq!(w.t.trigger(&id, &w.tick(T0 + 40, at * D), &w.keeper), Why::Take);
        assert_eq!(w.t.position(&id).exit, exit * D / 10, "{long} {take}");
        w.check();
    }
}

#[test]
fn new_exits_dont_count_for_a_price_that_is_known_already() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    // the market falls; the last tick still says 700, and a stop at 705 would get out at it
    w.at(T0 + 35);
    w.t.exits(&id, &0, &(705 * D));
    refused!(w.t.try_trigger(&id, &w.tick(T0 + 30, 700 * D), &w.keeper), Error::NotFresh);
    w.at(T0 + 41);
    assert_eq!(w.t.trigger(&id, &w.tick(T0 + 40, 680 * D), &w.keeper), Why::Stop);
    assert_eq!(w.t.position(&id).exit, 680 * D);
}

#[test]
fn an_exit_needs_a_fresh_tick_from_after_the_opening() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.t.open(&a, &SPY, &true, &(100 * U), &1_000, &0, &false, &(710 * D), &0);
    w.at(T0 + 14);
    w.t.fill(&id, &w.tick(T0 + 10, 700 * D), &w.keeper);
    refused!(w.t.try_trigger(&id, &w.tick(T0 + 10, 711 * D), &w.keeper), Error::NotFresh);
    w.at(T0 + 51);
    refused!(w.t.try_trigger(&id, &w.tick(T0 + 20, 711 * D), &w.keeper), Error::NotFresh);
    w.at(T0 + 50);
    assert_eq!(w.t.trigger(&id, &w.tick(T0 + 20, 711 * D), &w.keeper), Why::Take);
}

#[test]
fn a_position_that_won_the_most_it_can_is_closed() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    w.at(T0 + 41);
    refused!(w.t.try_trigger(&id, &w.tick(T0 + 40, 8_749 * D / 10), &w.keeper), Error::NotReached);
    assert_eq!(w.t.trigger(&id, &w.tick(T0 + 40, 900 * D), &w.keeper), Why::MaxWin);
    let p = w.t.position(&id);
    assert_eq!(p.paid, 98 * U + 500 * U - hold_fee(2_000 * U, 30));
    w.check();
}

// ------------------------------------------------------------------ liquidation

#[test]
fn liquidation_takes_two_ticks_and_gives_back_what_is_left() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    // 99 behind 2,000: the line is where 10 are left, 4.4% down, a little earlier for the hours
    let (x, y) = w.next_two(6_691 * D / 10, 6_693 * D / 10);
    refused!(w.t.try_liquidate(&id, &x, &y, &w.keeper), Error::NotReached);
    let (x, y) = w.next_two(668 * D, 6_691 * D / 10);
    let tip = w.usdc.balance(&w.keeper);
    let got = w.t.liquidate(&id, &x, &y, &w.keeper);
    let p = w.t.position(&id);
    // the better one for the trader counts
    assert_eq!((p.state, p.why, p.exit), (State::Liquidated, Why::Line, 6_691 * D / 10));
    let at = 99 * U + profit(true, 2_000 * U, units_of(2_000 * U, 700 * D, true), 6_691 * D / 10).unwrap();
    assert_eq!(got, at - U - hold_fee(2_000 * U, y.at - (T0 + 10)));
    assert!(got > 9 * U && got <= 10 * U);
    assert_eq!((w.usdc.balance(&a), p.paid), (got, got));
    assert_eq!(w.usdc.balance(&w.keeper) - tip, REWARD);
    w.check();
}

#[test]
fn one_spike_liquidates_nobody() {
    let w = world();
    let a = w.trader(200 * U);
    for (long, bad) in [(true, 600), (false, 800)] {
        let id = w.opened(&a, long, 100 * U, 2_000, 700 * D);
        for (first, second) in [(bad, 700), (700, bad)] {
            let (x, y) = w.next_two(first * D, second * D);
            refused!(w.t.try_liquidate(&id, &x, &y, &w.keeper), Error::NotReached);
            // the same tick twice, or in the wrong order
            refused!(w.t.try_liquidate(&id, &x, &x, &w.keeper), Error::NotApart);
            refused!(w.t.try_liquidate(&id, &y, &x, &w.keeper), Error::NotApart);
        }
    }
}

#[test]
fn the_two_ticks_lie_close_together_and_are_new() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    let low = |at| w.tick(at, 600 * D);
    w.at(T0 + 100);
    refused!(w.t.try_liquidate(&id, &low(T0 + 30), &low(T0 + 100), &w.keeper), Error::NotApart);
    // from before the opening, or the opening's own
    refused!(w.t.try_liquidate(&id, &low(T0 + 10), &low(T0 + 70), &w.keeper), Error::NotApart);
    refused!(w.t.try_liquidate(&id, &low(T0 + 50), &low(T0 + 60), &w.keeper), Error::NotFresh);
    w.t.liquidate(&id, &low(T0 + 40), &low(T0 + 100), &w.keeper);
    w.check();
}

#[test]
fn a_close_that_was_asked_for_comes_before_a_liquidation() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    w.at(T0 + 41);
    w.t.close(&id, &10_000);
    w.at(T0 + 71);
    let (x, y) = (w.tick(T0 + 60, 600 * D), w.tick(T0 + 70, 600 * D));
    refused!(w.t.try_liquidate(&id, &x, &y, &w.keeper), Error::Closing);
    refused!(w.t.try_trigger(&id, &y, &w.keeper), Error::Closing);
    // its own tick was still good
    w.t.fill(&id, &w.tick(T0 + 50, 690 * D), &w.keeper);
    assert_eq!(w.t.position(&id).exit, 690 * D);

    // if that never came, the line counts again
    let b = w.trader(100 * U);
    let id = w.opened(&b, true, 100 * U, 2_000, 700 * D);
    let t = w.now() / 10 * 10;
    w.t.close(&id, &10_000);
    w.at(t + 61);
    w.t.liquidate(&id, &w.tick(t + 50, 600 * D), &w.tick(t + 60, 600 * D), &w.keeper);
    // a close of a part doesn't hold it up
    let c = w.trader(100 * U);
    let id = w.opened(&c, true, 100 * U, 2_000, 700 * D);
    let t = w.now() / 10 * 10;
    w.t.close(&id, &100);
    w.at(t + 31);
    w.t.liquidate(&id, &w.tick(t + 20, 600 * D), &w.tick(t + 30, 600 * D), &w.keeper);
    w.check();
}

// ------------------------------------------------------------------ gaps

/// The market jumps 8% past two 20x longs between two ticks. They lose their stakes and not a cent more, the pool takes the
/// rest, and the short on the other side is paid in full.
#[test]
fn a_gap_past_the_line_is_the_pools_loss_and_no_winners() {
    let w = world();
    let (a, b, c) = (w.trader(100 * U), w.trader(100 * U), w.trader(100 * U));
    let longs = [w.opened(&a, true, 100 * U, 2_000, 700 * D), w.opened(&b, true, 100 * U, 2_000, 700 * D)];
    let short = w.opened(&c, false, 100 * U, 1_000, 700 * D);
    let before = w.t.pool(&SPY).usdc;
    let (x, y) = w.next_two(644 * D, 644 * D);
    for id in longs {
        assert_eq!(w.t.liquidate(&id, &x, &y, &w.keeper), 0);
        let p = w.t.position(&id);
        assert_eq!((p.state, p.paid, w.usdc.balance(&p.owner)), (State::Liquidated, 0, 0));
    }
    // the pool got two stakes of 99, and no debt from anybody
    assert_eq!(w.t.pool(&SPY).usdc - before, 198 * U - 2 * REWARD);
    let got = w.closed(short, 644 * D);
    let p = w.t.position(&short);
    assert_eq!(got, about(995 * U / 10 + 80 * U - U / 2 - hold_fee(1_000 * U, p.ended - p.opened), got));
    w.check();
}

/// The same person long and short at 20x, and the market jumps 8%: one side loses its stake of 5%, the other wins 8%. This is
/// the worst that a gap can do to the pool, so the limits per ticker have to keep it small.
#[test]
fn both_sides_at_once_over_a_gap_cost_the_pool_what_the_limits_allow() {
    let w = world();
    let a = w.trader(1_000 * U);
    // 40% of the pool together, 10% more on one side than on the other
    w.t.set_market(&Market { largest_bps: 1_000, total_bps: 4_000, net_bps: 1_000, ..market_of(SPY) });
    let mut shorts = std::vec::Vec::new();
    let mut longs = std::vec::Vec::new();
    for _ in 0..2 {
        shorts.push(w.opened(&a, false, 50 * U, 2_000, 700 * D));
        longs.push(w.opened(&a, true, 50 * U, 2_000, 700 * D));
    }
    refused!(w.t.try_open(&a, &SPY, &true, &(2 * U), &2_000, &0, &false, &0, &0), Error::Full);
    let b = w.t.markets().get(0).unwrap().1;
    let before = w.t.pool(&SPY).usdc;
    let (x, y) = w.next_two(644 * D, 644 * D);
    for id in longs {
        assert_eq!(w.t.liquidate(&id, &x, &y, &w.keeper), 0);
        // nothing left, so it paid nothing but the fee for opening
        assert_eq!((w.t.position(&id).paid, w.t.position(&id).fees), (0, fee(1_000 * U)));
    }
    for id in shorts {
        let p = w.t.position(&id);
        assert!(w.closed(id, 644 * D) > p.stake + p.size * 79 / 1_000);
    }
    let lost = before - w.t.pool(&SPY).usdc;
    // 8% of 2,000 won, two stakes of 49.50 lost: 61 of 10,000
    assert_eq!((b.short.size * 8 / 100, b.long.stake), (160 * U, 99 * U));
    assert!(lost > 58 * U && lost < 61 * U, "{lost}");
    w.check();
}

// ------------------------------------------------------------------ ticks

#[test]
fn takes_the_median_and_leaves_out_who_is_far_off() {
    let w = world();
    let a = w.trader(1_000 * U);
    for (said, entry) in [
        ([7_001, 6_999, 7_000], 7_000),
        // only two that count: a long opens at the higher one
        ([7_001, 6_500, 6_999], 7_001),
        ([0, 6_999, 7_001], 7_001),
        ([9_000, 6_990, 7_000], 7_000),
    ] {
        let id = w.order(&a, true, 10 * U, 500);
        let at = first_tick(w.now());
        w.at(at + 2);
        w.t.fill(&id, &w.three(at, said.map(|p| p * D / 10)), &w.keeper);
        assert_eq!(w.t.position(&id).entry, entry * D / 10, "{said:?}");
    }
}

/// One exchange has no price, and somebody pushes the thin book of another: 0.29% down when they open, 0.29% up when they close.
/// It costs them more than leaving it alone.
#[test]
fn pushing_one_thin_book_gains_nothing() {
    let paid = |long: bool, first: i128, then: i128| {
        let w = world();
        let a = w.trader(100 * U);
        let gate = |bps: i128| 412 * D * (10_000 + bps) / 10_000;
        let id = w.order(&a, long, 100 * U, 2_000);
        w.at(T0 + 12);
        w.t.fill(&id, &w.three(T0 + 10, [412 * D, gate(first), 0]), &w.keeper);
        w.t.close(&id, &10_000);
        w.at(T0 + 22);
        w.t.fill(&id, &w.three(T0 + 20, [412 * D, gate(then), 0]), &w.keeper);
        w.check();
        w.usdc.balance(&a)
    };
    for long in [true, false] {
        let alone = paid(long, 0, 0);
        assert!(alone < 98 * U);
        for (first, then) in [(-29, 29), (29, -29), (-29, 0), (0, 29), (29, 29), (-29, -29), (29, 0), (0, -29)] {
            assert!(paid(long, first, then) <= alone, "{long} {first} {then}");
        }
    }
}

#[test]
fn no_two_that_agree_is_no_price() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.order(&a, true, 100 * U, 2_000);
    w.at(T0 + 12);
    // 0.3% is the most they may lie apart
    for said in [[700, 710, 720], [700, 0, 0], [0, 0, 0], [700, 0, 703], [700, -700, 0], [700, 2_000_000, 0]] {
        refused!(w.t.try_fill(&id, &w.three(T0 + 10, said.map(|p| p * D)), &w.keeper), Error::NoPrice);
    }
    w.t.fill(&id, &w.three(T0 + 10, [700 * D, 0, 7_021 * D / 10]), &w.keeper);
}

/// Whoever brings two of the three reports could have chosen which. Too early they are refused; later they never get the trader
/// more than all three would.
#[test]
fn leaving_a_report_out_never_helps_the_trader() {
    let said = [6_995, 7_000, 7_008];
    for long in [true, false] {
        for skip in 0..3u32 {
            let w = world();
            let a = w.trader(100 * U);
            let id = w.order(&a, long, 100 * U, 1_000);
            let mut t = w.three(T0 + 10, said.map(|p| p * D / 10));
            t.reports.remove(skip);
            w.at(T0 + 24);
            refused!(w.t.try_fill(&id, &t, &w.keeper), Error::TwoTooEarly);
            w.at(T0 + 25);
            w.t.fill(&id, &t, &w.keeper);
            let p = w.t.position(&id);
            assert!(if long { p.entry >= 700 * D } else { p.entry <= 700 * D }, "{long} without {skip}");
            // the same when it closes
            w.at(T0 + 50);
            w.t.close(&id, &10_000);
            let mut t = w.three(T0 + 60, said.map(|p| p * D / 10));
            t.reports.remove(skip);
            w.at(T0 + 75);
            w.t.fill(&id, &t, &w.keeper);
            let p = w.t.position(&id);
            assert!(if long { p.exit <= 700 * D } else { p.exit >= 700 * D }, "{long} without {skip}");
        }
    }
}

/// And nobody can push a trader over the line, or out at a stop, by leaving one out.
#[test]
fn leaving_a_report_out_pushes_nobody_over() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.t.open(&a, &SPY, &true, &(100 * U), &2_000, &0, &false, &0, &(690 * D));
    w.fill(id, 700 * D);
    let two = |at, x: i128, y: i128| Tick { at, reports: vec![&w.env, w.report(0, at, &[(SPY, x)]), w.report(1, at, &[(SPY, y)])] };
    w.at(T0 + 60);
    refused!(w.t.try_trigger(&id, &two(T0 + 40, 6_895 * D / 10, 6_905 * D / 10), &w.keeper), Error::NotReached);
    let (x, y) = (two(T0 + 30, 668 * D, 6_693 * D / 10), two(T0 + 40, 668 * D, 6_693 * D / 10));
    refused!(w.t.try_liquidate(&id, &x, &y, &w.keeper), Error::NotReached);
    let y = two(T0 + 40, 688 * D, 689 * D);
    w.t.trigger(&id, &y, &w.keeper);
    assert_eq!(w.t.position(&id).exit, 688 * D);
}

#[test]
fn refuses_words_that_no_reporter_signed() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.order(&a, true, 100 * U, 2_000);
    w.at(T0 + 25);
    let good = w.tick(T0 + 10, 700 * D);
    let with = |i: u32, r: Report| {
        let mut t = good.clone();
        t.reports.set(i, r);
        t
    };
    let broken = |t: &Tick| {
        let e = w.t.try_fill(&id, t, &w.keeper).err().expect("this should be refused").unwrap();
        assert!(e.is_type(soroban_sdk::xdr::ScErrorType::Context), "{e:?}");
    };
    // somebody else's price under a reporter's name, a changed price, another time
    let r = w.report(1, T0 + 10, &[(SPY, 700 * D)]);
    broken(&with(0, Report { by: NAMES[0].clone(), ..r.clone() }));
    broken(&with(1, Report { prices: w.map(&[(SPY, 600 * D)]), ..r.clone() }));
    broken(&with(1, w.report(1, T0 + 20, &[(SPY, 700 * D)])));
    // a name nobody knows, one twice
    refused!(w.t.try_fill(&id, &with(0, Report { by: symbol_short!("ME"), ..r.clone() }), &w.keeper), Error::UnknownReporter);
    refused!(w.t.try_fill(&id, &with(0, r), &w.keeper), Error::Repeat);
    // too few, and none
    let one = Tick { at: T0 + 10, reports: good.reports.slice(0..1) };
    refused!(w.t.try_fill(&id, &one, &w.keeper), Error::NoPrice);
    refused!(w.t.try_fill(&id, &Tick { at: T0 + 10, reports: vec![&w.env] }, &w.keeper), Error::NoPrice);
    w.t.fill(&id, &good, &w.keeper);
}

#[test]
fn a_five_minute_report_is_no_tick_and_a_tick_no_five_minute_report() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.order(&a, true, 100 * U, 2_000);
    w.at(T0 + 12);
    let prices = w.map(&[(SPY, 700 * D)]);
    let mut slow = w.tick(T0 + 10, 700 * D);
    for i in 0..3 {
        let sig = w.sign(i, w.feed.message(&(T0 + 10), &prices));
        slow.reports.set(i as u32, Report { by: NAMES[i].clone(), prices: prices.clone(), sig });
    }
    let trapped = soroban_sdk::xdr::ScErrorType::Context;
    assert!(w.t.try_fill(&id, &slow, &w.keeper).err().unwrap().unwrap().is_type(trapped));
    let fast = w.tick(T0 + 10, 700 * D);
    let mut reports = Vec::new(&w.env);
    for r in fast.reports.iter() {
        reports.push_back(mochlos_stock_feed::Report { by: r.by, at: T0 + 10, prices: r.prices, sig: r.sig });
    }
    assert!(w.feed.try_submit(&reports).err().unwrap().unwrap().is_type(trapped));
}

#[test]
fn a_tick_for_another_copy_of_the_contract_is_refused() {
    let w = world();
    let c = w.t.config();
    let copy = TradeClient::new(&w.env, &w.env.register(Trade, (w.admin.clone(), c.usdc, c.feed)));
    copy.set_market(&market_of(SPY));
    w.mint(&w.lp, 1_000 * U);
    copy.ask_deposit(&w.lp, &SPY, &(1_000 * U), &0);
    let a = w.trader(100 * U);
    let id = copy.open(&a, &SPY, &true, &(10 * U), &2_000, &0, &false, &0, &0);
    w.at(T0 + 12);
    let e = copy.try_fill(&id, &w.tick(T0 + 10, 700 * D), &w.keeper).err().unwrap().unwrap();
    assert!(e.is_type(soroban_sdk::xdr::ScErrorType::Context), "{e:?}");
    let mut own = w.tick(T0 + 10, 700 * D);
    for i in 0..3 {
        let r = own.reports.get(i).unwrap();
        own.reports.set(i, Report { sig: w.sign(i as usize, copy.message(&own.at, &r.prices)), ..r });
    }
    assert_eq!(copy.fill(&id, &own, &w.keeper), State::Open);
}

#[test]
fn a_tick_is_a_multiple_of_ten_and_at_most_ten_seconds_ahead_of_the_ledger() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.order(&a, true, 100 * U, 2_000);
    // the ledger before the tick: whoever was fast enough needn't wait for the next one
    w.at(T0 + 1);
    assert_eq!(w.t.fill(&id, &w.tick(T0 + 10, 700 * D), &w.keeper), State::Open);
    refused!(w.t.try_trigger(&id, &w.tick(T0 + 20, 900 * D), &w.keeper), Error::NotFresh);
    w.at(T0 + 10);
    refused!(w.t.try_trigger(&id, &w.tick(T0 + 15, 900 * D), &w.keeper), Error::WrongTick);
    assert_eq!(w.t.trigger(&id, &w.tick(T0 + 20, 900 * D), &w.keeper), Why::MaxWin);
}

/// Puts a new key in the place of reporter `i` in the stock feed, and returns it.
fn replace(w: &W, i: usize, seed: u8) -> SigningKey {
    let new = SigningKey::from_bytes(&[seed; 32]);
    w.feed.replace_reporter(&NAMES[i], &NAMES[i], &BytesN::from_array(&w.env, &new.verifying_key().to_bytes()));
    new
}

#[test]
fn new_keys_count_a_day_after_they_were_announced() {
    let mut w = world();
    let a = w.trader(1_000 * U);
    let id = w.opened(&a, true, 100 * U, 1_000, 700 * D);
    let old = w.t.keys();
    assert_eq!((old.now.len(), old.next.len(), old.from), (3, 0, 0));
    // nothing is new yet
    w.t.announce();
    assert_eq!(w.t.keys(), old);
    refused!(w.t.try_change_keys(), Error::NothingNew);

    // two of three: whoever has them decides the price
    let new = [w.keys[0].clone(), replace(&w, 1, 8), replace(&w, 2, 9)];
    let before = w.keys.clone();
    let t = w.now();
    assert_eq!(w.t.keys(), old, "the feed alone changes nothing here");
    w.t.announce();
    let k = w.t.keys();
    assert_eq!((&k.now, k.from), (&old.now, t + NOTICE));
    assert_eq!(k.next.get(1).unwrap().key.to_array(), new[1].verifying_key().to_bytes());

    // the same again doesn't move the day
    w.at(t + NOTICE - 40);
    w.t.announce();
    assert_eq!(w.t.keys(), k);

    // the old ones count until the change, the new ones and a mix of both don't
    let context = soroban_sdk::xdr::ScErrorType::Context;
    w.t.close(&id, &2_000);
    let at = first_tick(w.now());
    w.at(at + 1);
    for signs in [new.clone(), [before[0].clone(), before[1].clone(), new[2].clone()]] {
        w.keys = signs;
        assert!(w.t.try_fill(&id, &w.tick(at, 700 * D), &w.keeper).err().unwrap().unwrap().is_type(context));
    }
    w.keys = before.clone();
    w.t.fill(&id, &w.tick(at, 700 * D), &w.keeper);

    w.at(t + NOTICE - 1);
    refused!(w.t.try_change_keys(), Error::TooEarly);
    w.t.close(&id, &2_000);
    let at = first_tick(w.now());
    w.at(t + NOTICE);
    w.t.change_keys();
    let k = w.t.keys();
    assert_eq!((k.now.get(2).unwrap().key.to_array(), k.next.len(), k.from), (new[2].verifying_key().to_bytes(), 0, 0));
    refused!(w.t.try_change_keys(), Error::NothingNew);

    // from then on the old ones count for nothing
    w.at(at + 1);
    for signs in [before.clone(), [before[0].clone(), before[1].clone(), new[2].clone()]] {
        w.keys = signs;
        assert!(w.t.try_fill(&id, &w.tick(at, 700 * D), &w.keeper).err().unwrap().unwrap().is_type(context));
    }
    w.keys = new;
    w.t.fill(&id, &w.tick(at, 700 * D), &w.keeper);
    w.check();
}

#[test]
fn what_was_announced_takes_over_and_nothing_else() {
    let w = world();
    let t = w.now();
    replace(&w, 1, 8);
    w.t.announce();
    let first = w.t.keys();
    // others start a new day
    w.at(t + NOTICE - 1);
    let second = replace(&w, 1, 9);
    w.t.announce();
    let k = w.t.keys();
    assert_ne!(k.next, first.next);
    assert_eq!(k.from, t + NOTICE - 1 + NOTICE);
    w.at(t + NOTICE);
    refused!(w.t.try_change_keys(), Error::TooEarly);
    // the feed changes once more, unannounced: neither what was announced nor what is there now can take over
    replace(&w, 0, 7);
    w.at(k.from);
    refused!(w.t.try_change_keys(), Error::NothingNew);
    replace(&w, 0, 1);
    w.t.change_keys();
    let now = w.t.keys().now;
    assert_eq!(now, k.next);
    assert_eq!(now.get(1).unwrap().key.to_array(), second.verifying_key().to_bytes());
}

/// Announced once and taken back in the feed, without a word here: it can't take over later, however long somebody waits.
#[test]
fn an_outdated_announcement_never_takes_over() {
    let w = world();
    let old = w.t.keys().now;
    replace(&w, 1, 8);
    replace(&w, 2, 9);
    w.t.announce();
    replace(&w, 1, 2);
    replace(&w, 2, 3);
    for days in [1, 90] {
        w.at(T0 + days * 86_400);
        refused!(w.t.try_change_keys(), Error::NothingNew);
    }
    assert_eq!(w.t.keys().now, old);
}

#[test]
fn an_announcement_is_dropped_when_the_feed_is_back_to_the_present_keys() {
    let w = world();
    let old = w.t.keys();
    replace(&w, 1, 8);
    w.t.announce();
    // the same key as in the beginning
    replace(&w, 1, 2);
    w.at(w.now() + NOTICE);
    w.t.announce();
    assert_eq!(w.t.keys(), old);
    refused!(w.t.try_change_keys(), Error::NothingNew);
}

// ------------------------------------------------------------------ limit orders

#[test]
fn a_limit_order_waits_for_its_price_and_opens_at_the_tick_after() {
    let w = world();
    let a = w.trader(100 * U);
    let id = w.t.open(&a, &SPY, &true, &(100 * U), &1_000, &(690 * D), &true, &0, &0);
    assert_eq!(w.t.position(&id).state, State::Resting);
    w.at(T0 + 41);
    refused!(w.t.try_fill(&id, &w.tick(T0 + 40, 691 * D), &w.keeper), Error::NotReached);
    refused!(w.t.try_fill(&id, &w.tick(T0, 690 * D), &w.keeper), Error::NotFresh);
    refused!(w.t.try_ask_again(&id), Error::WrongState);
    // reached: it doesn't open at this price, which everybody knows, but asks for the next one
    assert_eq!(w.t.fill(&id, &w.tick(T0 + 40, 689 * D), &w.keeper), State::Waiting);
    assert_eq!(w.t.position(&id).asked, T0 + 41);
    refused!(w.t.try_cancel(&id), Error::TooEarly);
    // which is worse again: it goes on waiting
    w.at(T0 + 52);
    assert_eq!(w.t.fill(&id, &w.tick(T0 + 50, 692 * D), &w.keeper), State::Resting);
    w.at(T0 + 72);
    assert_eq!(w.t.fill(&id, &w.tick(T0 + 70, 690 * D), &w.keeper), State::Waiting);
    // its tick never comes
    w.at(T0 + 120);
    w.t.ask_again(&id);
    assert_eq!(w.t.position(&id).state, State::Resting);
    w.at(T0 + 132);
    w.t.fill(&id, &w.tick(T0 + 130, 690 * D), &w.keeper);
    assert_eq!(w.fill(id, 680 * D), State::Open);
    assert_eq!(w.t.position(&id).entry, 680 * D);
}

#[test]
fn a_limit_order_can_be_taken_back_and_runs_out() {
    let w = world();
    let a = w.trader(100 * U);
    let rest = || w.t.open(&a, &SPY, &true, &(100 * U), &1_000, &(690 * D), &true, &0, &0);
    let id = rest();
    w.t.cancel(&id);
    assert_eq!(w.env.auths()[0].0, a);
    assert_eq!((w.t.position(&id).why, w.usdc.balance(&a)), (Why::Cancelled, 100 * U));
    let id = rest();
    w.at(T0 + REST + 1);
    refused!(w.t.try_fill(&id, &w.tick(T0 + REST, 690 * D), &w.keeper), Error::TooLate);
    // anybody clears it up after a week
    w.env.set_auths(&[]);
    w.t.cancel(&id);
    assert_eq!((w.t.position(&id).why, w.usdc.balance(&a)), (Why::NoTick, 100 * U));
    w.check();
}

// ------------------------------------------------------------------ who may do what

#[test]
fn only_the_owner_touches_a_position_and_only_the_admin_the_limits() {
    let w = world();
    let a = w.trader(1_000 * U);
    let open = w.opened(&a, true, 100 * U, 1_000, 700 * D);
    let rest = w.t.open(&a, &SPY, &true, &(100 * U), &1_000, &(690 * D), &true, &0, &0);
    w.at(T0 + 4_000);
    let thief = Address::generate(&w.env);
    let as_thief = |f: &str, args: Vec<Val>| {
        let invoke = MockAuthInvoke { contract: &w.t.address, fn_name: f, args, sub_invokes: &[] };
        w.env.mock_auths(&[MockAuth { address: &thief, invoke: &invoke }]);
    };
    macro_rules! needs_owner {
        ($name:literal, $try:ident, $($arg:expr),*) => {
            as_thief($name, ($($arg.clone(),)*).into_val(&w.env));
            let e = w.t.$try($(&$arg),*).err().expect("this should be refused").unwrap();
            assert!(e.is_type(soroban_sdk::xdr::ScErrorType::Context), "{} {e:?}", $name);
        };
    }
    needs_owner!("close", try_close, open, 10_000u32);
    needs_owner!("cancel", try_cancel, rest);
    needs_owner!("add", try_add, open, U);
    needs_owner!("exits", try_exits, open, 0i128, 0i128);
    needs_owner!("open", try_open, a, SPY, true, U, 200u32, 0i128, false, 0i128, 0i128);
    needs_owner!("ask_deposit", try_ask_deposit, w.lp, SPY, 10 * U, 0i128);
    needs_owner!("ask_withdraw", try_ask_withdraw, w.lp, SPY, U, 0i128);
    needs_owner!("set_market", try_set_market, market_of(SPY));
    needs_owner!("stop_new", try_stop_new, true);
}

#[test]
fn the_admin_changes_new_positions_and_no_open_one() {
    let w = world();
    let a = w.trader(1_000 * U);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    let before = w.t.position(&id);
    // as tight and as low as the settings go, and stopped
    w.t.set_market(&Market { ticker: SPY, max_leverage: 0, tolerance_bps: 5, spread_bps: 100, largest_bps: 0, total_bps: 0, net_bps: 0, counted: 1 });
    w.t.stop_new(&true);
    assert_eq!(w.t.position(&id), before);
    refused!(w.t.try_open(&a, &SPY, &true, &(10 * U), &200, &0, &false, &0, &0), Error::Stopped);
    refused!(w.t.try_open(&a, &NVDA, &true, &(10 * U), &200, &0, &false, &0, &0), Error::Stopped);
    w.t.add(&id, &U);
    w.t.exits(&id, &(800 * D), &0);
    // 0.28% apart: too far for the new setting, fine for the one it opened with
    w.t.close(&id, &10_000);
    let at = first_tick(w.now());
    w.at(at + 2);
    assert_eq!(w.t.fill(&id, &w.three(at, [700 * D, 702 * D, 0]), &w.keeper), State::Closed);
    assert_eq!(w.t.position(&id).exit, 700 * D);
    w.t.stop_new(&false);
    w.t.open(&a, &NVDA, &true, &(10 * U), &200, &0, &false, &0, &0);
    w.check();
}

#[test]
fn the_admin_cant_make_an_order_on_its_way_any_worse() {
    let w = world();
    let a = w.trader(1_000 * U);
    let id = w.order(&a, true, 100 * U, 2_000);
    // 1% more at 20x would be a fifth of the stake
    w.t.set_market(&Market { tolerance_bps: 5, spread_bps: 100, ..market_of(SPY) });
    let at = first_tick(w.now());
    w.at(at + 2);
    assert_eq!(w.t.fill(&id, &w.three(at, [700 * D, 702 * D, 0]), &w.keeper), State::Open);
    assert_eq!(w.t.position(&id).entry, 702 * D);
    // taking the limits away gives an order back in full
    let id = w.order(&a, true, 100 * U, 2_000);
    w.t.set_market(&Market { total_bps: 0, net_bps: 0, largest_bps: 0, ..market_of(SPY) });
    let at = first_tick(w.now());
    w.at(at + 2);
    assert_eq!(w.t.fill(&id, &w.tick(at, 700 * D), &w.keeper), State::Back);
    assert_eq!((w.t.position(&id).why, w.t.position(&id).paid), (Why::Full, 100 * U));
    w.check();
}

#[test]
fn an_order_that_waits_doesnt_open_after_a_stop() {
    let w = world();
    let a = w.trader(1_000 * U);
    let rest = |leverage: u32| w.t.open(&a, &SPY, &true, &(100 * U), &leverage, &(690 * D), &true, &0, &0);
    let reach = |id: u64| {
        let t = (w.now() / 10 + 1) * 10;
        w.at(t + 1);
        assert_eq!(w.t.fill(&id, &w.tick(t, 690 * D), &w.keeper), State::Waiting);
        w.fill(id, 690 * D)
    };
    // a limit order and a market order, then a stop
    let (limit, order) = (rest(1_000), w.order(&a, true, 100 * U, 1_000));
    w.t.stop_new(&true);
    assert_eq!(w.fill(order, 700 * D), State::Back);
    assert_eq!(reach(limit), State::Back);
    for id in [limit, order] {
        let p = w.t.position(&id);
        assert_eq!((p.why, p.paid), (Why::Stopped, 100 * U));
    }
    assert_eq!(w.usdc.balance(&a), 1_000 * U);
    // the same when the ticker's most is below its leverage now, or 0
    w.t.stop_new(&false);
    let (high, low) = (rest(1_001), rest(1_000));
    w.t.set_market(&Market { max_leverage: 1_000, ..market_of(SPY) });
    assert_eq!((reach(high), reach(low)), (State::Back, State::Open));
    let last = rest(200);
    w.t.set_market(&Market { max_leverage: 0, ..market_of(SPY) });
    assert_eq!(reach(last), State::Back);
    assert_eq!(w.t.position(&last).why, Why::Stopped);
    w.check();
}

#[test]
fn settings_have_bounds() {
    let w = world();
    let m = market_of(SPY);
    for bad in [
        Market { max_leverage: 5_001, ..m.clone() },
        Market { max_leverage: 199, ..m.clone() },
        Market { tolerance_bps: 4, ..m.clone() },
        Market { tolerance_bps: 101, ..m.clone() },
        Market { spread_bps: 101, ..m.clone() },
        Market { largest_bps: 20_001, ..m.clone() },
        Market { net_bps: 20_001, ..m.clone() },
        Market { total_bps: 50_001, ..m.clone() },
        Market { counted: 0, ..m.clone() },
    ] {
        refused!(w.t.try_set_market(&bad), Error::BadMarket);
    }
    assert_eq!(w.t.markets().get(0).unwrap().0, m);
}

// ------------------------------------------------------------------ somebody who can't receive USDC

#[test]
fn a_trader_who_cant_receive_is_owed_it_and_holds_nobody_up() {
    let w = world();
    let a = w.trader(200 * U);
    let id = w.opened(&a, true, 100 * U, 1_000, 700 * D);
    let order = w.order(&a, true, 100 * U, 1_000);
    w.sac().set_authorized(&a, &false);
    // an order that comes back
    w.at(w.now() + 60);
    w.t.cancel(&order);
    assert_eq!(w.t.owed(&a), 100 * U);
    w.check();
    // and a position that closes at its stop
    w.t.exits(&id, &0, &(699 * D));
    let at = first_tick(w.now());
    w.at(at);
    w.t.trigger(&id, &w.tick(at, 690 * D), &w.keeper);
    let owed = w.t.owed(&a);
    assert_eq!(owed, 100 * U + w.t.position(&id).paid);
    w.check();
    refused!(w.t.try_claim(&a), Error::CannotReceive);
    assert_eq!(w.t.owed(&a), owed);
    w.sac().set_authorized(&a, &true);
    assert_eq!(w.t.claim(&a), owed);
    assert_eq!((w.usdc.balance(&a), w.t.owed(&a)), (owed, 0));
    refused!(w.t.try_claim(&a), Error::NothingOwed);
    w.check();
}

#[test]
fn a_caller_who_cant_receive_the_reward_leaves_it_to_the_pool() {
    let w = world();
    let a = w.trader(100 * U);
    w.mint(&w.keeper, U);
    w.sac().set_authorized(&w.keeper, &false);
    let id = w.opened(&a, true, 100 * U, 2_000, 700 * D);
    assert_eq!(w.t.pool(&SPY).usdc, 10_001 * U);
    // nor does the contract itself get one
    w.t.close(&id, &10_000);
    let at = first_tick(w.now());
    w.at(at);
    w.t.fill(&id, &w.tick(at, 700 * D), &w.t.address);
    w.check();
}

/// The same in the pool: anybody settles it, and what can't be sent is owed.
#[test]
fn somebody_who_leaves_the_pool_and_cant_receive_is_owed_it() {
    let (w, b, _) = two_and_a_long();
    w.t.ask_withdraw(&b, &SPY, &(1_000 * U), &0);
    w.sac().set_authorized(&b, &false);
    let got = w.settled(&b, 700 * D);
    assert!(got > 990 * U);
    assert_eq!(w.t.owed(&b), got);
    w.sac().set_authorized(&b, &true);
    w.t.claim(&b);
    w.check();
}

/// The smallest and the largest numbers there can be: nothing traps, and the money adds up.
#[test]
fn the_ends_of_every_scale() {
    for entry in [MIN_PRICE, 700 * D, MAX_PRICE] {
        for (long, stake, leverage) in [(true, MIN_STAKE, 200), (true, MAX_STAKE, 2_000), (false, MIN_STAKE, 2_000), (false, MAX_STAKE, 200)] {
            for exit in [MIN_PRICE, entry / 2, entry - entry / 100, entry * 9, entry * 50, MAX_PRICE] {
                if !(MIN_PRICE..=MAX_PRICE).contains(&exit) {
                    continue;
                }
                let w = world();
                let b = w.trader(10_000_100 * U);
                w.put(&b, 10_000_000 * U);
                w.t.set_market(&Market { spread_bps: 100, ..market_of(SPY) });
                let a = w.trader(MAX_STAKE);
                let id = w.opened(&a, long, stake, leverage, entry);
                let p = w.t.position(&id);
                // the pool's value at that price, both ways
                w.at(T0 + 3_700);
                w.t.ask_withdraw(&b, &SPY, &(1_000 * U), &0);
                w.settled(&b, exit);
                w.t.ask_deposit(&b, &SPY, &(10 * U), &0);
                let at = first_tick(w.now());
                w.at(at);
                if let Err(e) = w.t.try_settle_ask(&b, &SPY, &Some(w.tick(at, exit))) {
                    // the price of something grew a thousandfold and more: the sums don't take that, so the deposit goes back
                    assert!(e.unwrap() == err(Error::NoPrice) && exit > entry * 1_000, "{entry} {exit}");
                    w.at(at + WINDOW + 1);
                    assert_eq!(w.t.settle_ask(&b, &SPY, &None), 0);
                }
                // a third, then the rest, a year later
                w.t.close(&id, &3_333);
                if w.fill(id, exit) == State::Open {
                    w.at(T0 + 365 * 86_400);
                    w.t.close(&id, &10_000);
                    w.fill(id, exit);
                }
                let q = w.t.position(&id);
                assert!(q.state == State::Closed && q.paid <= p.stake + p.max_win && q.paid >= 0, "{q:?}");
                assert_eq!((w.t.pool(&SPY).locked, w.t.pool(&SPY).stakes), (0, 0));
                assert_eq!(w.t.markets().get(0).unwrap().1, Book::default());
            }
        }
    }
}

// ------------------------------------------------------------------ the pool

/// Two people with 10,000 each in the pool, and a trader who is 10,000 long at 700.
fn two_and_a_long() -> (W, Address, u64) {
    let w = world();
    let b = w.trader(20_000 * U);
    w.put(&b, 10_000 * U);
    let a = w.trader(1_000 * U);
    w.at(T0 + 4_000);
    let id = w.opened(&a, true, 1_000 * U, 1_000, 700 * D);
    (w, b, id)
}

#[test]
fn with_nothing_open_the_pool_needs_no_tick() {
    let w = world();
    let b = w.trader(1_000 * U);
    assert_eq!(w.t.ask_deposit(&b, &SPY, &(1_000 * U), &(1_000 * U)), 1_000 * U);
    assert_eq!((w.t.ask(&b, &SPY), w.t.lp(&b, &SPY).shares, w.t.pool(&SPY).waiting), (None, 1_000 * U, 0));
    // an order that only waits isn't open
    let a = w.trader(100 * U);
    let id = w.order(&a, true, 100 * U, 1_000);
    w.at(T0 + 3_600);
    let got = w.t.ask_withdraw(&b, &SPY, &(500 * U), &0);
    assert_eq!((got, w.usdc.balance(&b)), (floor(500 * U, 9_990, 10_000), got));
    w.t.cancel(&id);
    w.check();
}

#[test]
fn the_pool_settles_at_the_first_tick_after_it_was_asked_and_at_no_other() {
    let (w, b, _) = two_and_a_long();
    let t = w.now() / 10 * 10;
    // 700 so far. The next tick says 721, and everybody can see it before the one that counts
    w.at(t + 11);
    let shares = w.t.lp(&b, &SPY).shares;
    assert_eq!(w.t.ask_withdraw(&b, &SPY, &shares, &0), 0);
    assert_eq!((w.t.ask(&b, &SPY).unwrap().asked, w.t.lp(&b, &SPY).shares), (t + 11, shares));
    w.at(t + 21);
    for (at, price) in [(t, 700), (t + 10, 721), (t + 30, 721)] {
        refused!(w.t.try_settle_ask(&b, &SPY, &Some(w.tick(at, price * D))), Error::WrongTick);
    }
    refused!(w.t.try_settle_ask(&b, &SPY, &None), Error::TooEarly);
    // anybody brings the right one
    w.env.set_auths(&[]);
    let pool = w.t.pool(&SPY);
    let got = w.t.settle_ask(&b, &SPY, &Some(w.tick(t + 20, 721 * D)));
    // the long won 3% of 10,000: that isn't theirs any more
    assert_eq!(got, about(floor(floor(shares, pool.usdc - 300 * U, pool.shares), 9_990, 10_000), got));
    assert_eq!((w.t.ask(&b, &SPY), w.t.lp(&b, &SPY).shares, w.usdc.balance(&b)), (None, 0, 10_000 * U + got));
    refused!(w.t.try_settle_ask(&b, &SPY, &Some(w.tick(t + 20, 721 * D))), Error::NotAsked);
    w.check();
}

#[test]
fn a_share_is_worth_the_pool_with_what_traders_lost_and_without_what_they_won() {
    for (price, won) in [(714, 200), (700, 0), (686, -200)] {
        let (w, b, _) = two_and_a_long();
        let base = w.t.pool(&SPY);
        assert_eq!(w.t.ask_deposit(&b, &SPY, &(1_000 * U), &0), 0);
        // apart from the pool until it is settled
        assert_eq!((w.t.pool(&SPY).waiting, w.t.pool(&SPY).usdc), (1_000 * U, base.usdc));
        refused!(w.t.try_ask_deposit(&b, &SPY, &(1_000 * U), &0), Error::AskedAlready);
        refused!(w.t.try_ask_withdraw(&b, &SPY, &U, &0), Error::AskedAlready);
        let got = w.settled(&b, price * D);
        let held = ceil(10_000 * U * (w.now() - T0 - 4_010) as i128, HOUR_PPM, 3_600_000_000);
        let worth = |won: i128| floor(1_000 * U, base.shares, base.usdc - won + held);
        // a hundred-millionth more or less: units are rounded for the pool
        assert!(got <= worth(won * U - 1) && got >= worth(won * U + 1) - 1, "{got} {}", worth(won * U));
        assert_eq!((w.t.pool(&SPY).waiting, w.t.pool(&SPY).usdc), (0, base.usdc + 1_000 * U));
        // that starts the hour again, for all of them
        refused!(w.t.try_ask_withdraw(&b, &SPY, &U, &0), Error::LpWait);
    }
}

#[test]
fn less_than_they_asked_for_and_locked_money_go_back() {
    let (w, b, id) = two_and_a_long();
    let (usdc, shares) = (w.usdc.balance(&b), w.t.lp(&b, &SPY).shares);
    let events = |why: Why, usdc: i128, shares: i128| {
        let e = PoolBack { lp: b.clone(), ticker: SPY, why, usdc, shares };
        assert!(w.env.events().all().filter_by_contract(&w.t.address).events().contains(&e.to_xdr(&w.env, &w.t.address)), "{why:?}");
    };
    // the price falls and the pool gets dearer: fewer shares than they wanted
    w.t.ask_deposit(&b, &SPY, &(1_000 * U), &(1_000 * U));
    let at = first_tick(w.now());
    w.at(at);
    assert_eq!(w.t.settle_ask(&b, &SPY, &Some(w.tick(at, 690 * D))), 0);
    events(Why::Limit, 1_000 * U, 0);
    assert_eq!((w.usdc.balance(&b), w.t.lp(&b, &SPY).shares), (usdc, shares));
    // it rises, and less comes out than they wanted
    w.t.ask_withdraw(&b, &SPY, &shares, &(9_980 * U));
    let at = first_tick(w.now());
    w.at(at);
    assert_eq!(w.t.settle_ask(&b, &SPY, &Some(w.tick(at, 714 * D))), 0);
    events(Why::Limit, 0, shares);
    // 5,000 are locked, the first one leaves with 9,900: 5,100 are free, not 9,980
    w.t.ask_withdraw(&w.lp, &SPY, &w.t.lp(&w.lp, &SPY).shares, &0);
    assert!(w.settled(&w.lp, 700 * D) > 9_900 * U);
    w.t.ask_withdraw(&b, &SPY, &shares, &0);
    let at = first_tick(w.now());
    w.at(at);
    assert_eq!(w.t.settle_ask(&b, &SPY, &Some(w.tick(at, 700 * D))), 0);
    events(Why::Locked, 0, shares);
    assert_eq!((w.usdc.balance(&b), w.t.lp(&b, &SPY).shares), (usdc, shares));
    w.check();
    // half of it fits
    w.t.ask_withdraw(&b, &SPY, &(shares / 2), &(4_900 * U));
    assert!(w.settled(&b, 700 * D) > 4_900 * U);
    w.closed(id, 700 * D);
}

#[test]
fn the_pool_while_there_is_no_price() {
    let (w, b, _) = two_and_a_long();
    let (usdc, shares) = (w.usdc.balance(&b), w.t.lp(&b, &SPY).shares);
    // a deposit waits for as long as its tick can come, and goes back then
    w.t.ask_deposit(&b, &SPY, &(1_000 * U), &0);
    let at = first_tick(w.now());
    w.at(at + WINDOW);
    for said in [[700 * D, 0, 0], [700 * D, 7_071 * D / 10, 0]] {
        refused!(w.t.try_settle_ask(&b, &SPY, &Some(w.three(at, said))), Error::NoPrice);
    }
    w.at(at + WINDOW + 1);
    refused!(w.t.try_settle_ask(&b, &SPY, &Some(w.tick(at, 700 * D))), Error::TooLate);
    assert_eq!(w.t.settle_ask(&b, &SPY, &None), 0);
    assert_eq!((w.usdc.balance(&b), w.t.pool(&SPY).waiting), (usdc, 0));

    // a withdrawal counts the long as if it won all it can, but not below what its owner wanted at least
    let worst = floor(floor(shares / 10, w.t.pool(&SPY).usdc - w.t.pool(&SPY).locked, w.t.pool(&SPY).shares), 9_990, 10_000);
    w.t.ask_withdraw(&b, &SPY, &(shares / 10), &(worst + 1));
    let at = first_tick(w.now());
    w.at(at);
    assert_eq!(w.t.settle_ask(&b, &SPY, &Some(w.three(at, [0; 3]))), 0);
    assert_eq!((w.usdc.balance(&b), w.t.lp(&b, &SPY).shares), (usdc, shares));
    w.check();
}

/// The lowest value there is counts what has no price as the largest win. A stranger could choose that for somebody who leaves,
/// by coming late or by leaving reports out, so it takes the owner's own word.
#[test]
fn only_its_owner_settles_a_withdrawal_without_a_price() {
    let one = |w: &W, at: u64| Tick { at, reports: vec![&w.env, w.report(0, at, &[(SPY, 700 * D)])] };
    let empty = |w: &W, at: u64| Tick { at, reports: vec![&w.env] };
    let other = |w: &W, at: u64| Tick { at, reports: Vec::from_array(&w.env, [0, 1, 2].map(|i| w.report(i, at, &[(NVDA, 180 * D)]))) };
    let far = |w: &W, at: u64| w.three(at, [700 * D, 7_071 * D / 10, 0]);
    let cases: [(&str, u64, &dyn Fn(&W, u64) -> Option<Tick>); 6] = [
        ("no tick, after the window", WINDOW + 1, &|_, _| None),
        ("no tick, a month later", 30 * 86_400, &|_, _| None),
        ("nobody's report", ALL_THREE, &|w, at| Some(empty(w, at))),
        ("one report", WINDOW, &|w, at| Some(one(w, at))),
        ("the other ticker", 0, &|w, at| Some(other(w, at))),
        ("too far apart", 0, &|w, at| Some(far(w, at))),
    ];
    for (name, late, tick) in cases {
        let (w, b, _) = two_and_a_long();
        let (usdc, shares) = (w.usdc.balance(&b), w.t.lp(&b, &SPY).shares);
        let pool = w.t.pool(&SPY);
        w.t.ask_withdraw(&b, &SPY, &(shares / 10), &0);
        let (ask, at) = (w.t.ask(&b, &SPY), first_tick(w.now()));
        w.at(at + late);
        let t = tick(&w, at);
        // a stranger, and somebody who signs for themselves
        w.env.set_auths(&[]);
        assert!(w.t.try_settle_ask(&b, &SPY, &t).is_err(), "{name}");
        let args = (b.clone(), SPY, t.clone()).into_val(&w.env);
        let invoke = MockAuthInvoke { contract: &w.t.address, fn_name: "settle_ask", args, sub_invokes: &[] };
        w.env.mock_auths(&[MockAuth { address: &w.keeper, invoke: &invoke }]);
        assert!(w.t.try_settle_ask(&b, &SPY, &t).is_err(), "{name}");
        assert_eq!((w.t.ask(&b, &SPY), w.t.lp(&b, &SPY).shares, w.usdc.balance(&b), w.t.pool(&SPY)), (ask, shares, usdc, pool.clone()), "{name}");
        // the owner
        w.env.mock_auths(&[MockAuth { address: &b, invoke: &invoke }]);
        let got = w.t.settle_ask(&b, &SPY, &t);
        assert_eq!(got, floor(floor(shares / 10, pool.usdc - pool.locked, pool.shares), 9_990, 10_000), "{name}");
        assert_eq!((w.t.ask(&b, &SPY), w.t.lp(&b, &SPY).shares), (None, shares - shares / 10));
        w.check();
    }
    // once nothing is open there is nothing to choose, and anybody may do it
    let (w, b, id) = two_and_a_long();
    let shares = w.t.lp(&b, &SPY).shares;
    w.t.ask_withdraw(&b, &SPY, &(shares / 10), &0);
    w.closed(id, 700 * D);
    w.at(w.now() + WINDOW + 60);
    w.env.set_auths(&[]);
    assert!(w.t.settle_ask(&b, &SPY, &None) > 990 * U);
}

/// Two leave with all they have and one comes, at the same tick, while a long is open or has just closed. Whoever is settled
/// first, second or third gets the same, but for the 0.1% that those who leave give to those who are still there.
#[test]
fn the_order_of_requests_at_one_tick_hardly_matters() {
    for close in [false, true] {
        let mut all: std::vec::Vec<[i128; 3]> = std::vec::Vec::new();
        for order in [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] {
            let (w, b, id) = two_and_a_long();
            let c = w.trader(5_000 * U);
            let who = [w.lp.clone(), b, c];
            for x in &who[..2] {
                w.t.ask_withdraw(x, &SPY, &(w.t.lp(x, &SPY).shares / 2), &0);
            }
            w.t.ask_deposit(&who[2], &SPY, &(5_000 * U), &0);
            if close {
                w.t.close(&id, &10_000);
            }
            let at = first_tick(w.now());
            w.at(at + 3);
            let t = w.tick(at, 714 * D);
            if close {
                w.t.fill(&id, &t, &w.keeper);
            }
            let mut got = [0; 3];
            for i in order {
                got[i] = w.t.settle_ask(&who[i], &SPY, &Some(t.clone()));
                w.check();
            }
            assert_eq!(w.t.pool(&SPY).shares, who.iter().map(|x| w.t.lp(x, &SPY).shares).sum::<i128>() + NOBODYS);
            all.push(got);
        }
        for i in 0..3 {
            let (low, high) = (all.iter().map(|g| g[i]).min().unwrap(), all.iter().map(|g| g[i]).max().unwrap());
            assert!(low > 0 && high - low < high / 900, "{close} {i}: {low} {high}");
        }
    }
}

/// Two of three reports from 15 seconds after the tick on: whoever brings them can only make it worse for the one who leaves,
/// and by no more than the two lie apart.
#[test]
fn two_reports_make_a_withdrawal_worse_and_never_better() {
    let got = |left_out: Option<u32>| {
        let (w, b, _) = two_and_a_long();
        w.t.ask_withdraw(&b, &SPY, &(1_000 * U), &0);
        let at = first_tick(w.now());
        w.at(at + ALL_THREE);
        let mut t = w.three(at, [6_995, 7_000, 7_010].map(|p| p * D / 10));
        if let Some(i) = left_out {
            t.reports.remove(i);
        }
        w.t.settle_ask(&b, &SPY, &Some(t))
    };
    let all = got(None);
    for i in 0..3 {
        assert!(got(Some(i)) <= all && got(Some(i)) > all - 2 * U, "{i}");
    }
}

#[test]
fn a_missed_request_makes_room_for_the_next() {
    let (w, b, _) = two_and_a_long();
    let usdc = w.usdc.balance(&b);
    w.t.ask_deposit(&b, &SPY, &(1_000 * U), &0);
    w.at(first_tick(w.now()) + WINDOW + 1);
    // the old one goes back by itself
    w.t.ask_deposit(&b, &SPY, &(300 * U), &0);
    assert_eq!((w.usdc.balance(&b), w.t.pool(&SPY).waiting), (usdc - 300 * U, 300 * U));
    w.at(first_tick(w.now()) + WINDOW + 1);
    w.t.ask_withdraw(&b, &SPY, &(300 * U), &0);
    assert_eq!((w.usdc.balance(&b), w.t.pool(&SPY).waiting, w.t.ask(&b, &SPY).unwrap().shares), (usdc, 0, 300 * U));
    w.check();
}

/// The settings of a ticker can't take its price away from people who leave.
#[test]
fn a_tight_tolerance_doesnt_make_leaving_dearer() {
    let (w, b, _) = two_and_a_long();
    w.t.set_market(&Market { tolerance_bps: 5, ..market_of(SPY) });
    let pool = w.t.pool(&SPY);
    w.t.ask_withdraw(&b, &SPY, &(1_000 * U), &0);
    let at = first_tick(w.now());
    w.at(at);
    // 0.4% apart: the worse one for whoever leaves, 703 of 700, is what the long has won
    let got = w.t.settle_ask(&b, &SPY, &Some(w.three(at, [700 * D, 703 * D, 0])));
    let won = 10_000 * U * 3 / 700;
    assert_eq!(got, about(floor(floor(1_000 * U, pool.usdc - won, pool.shares), 9_990, 10_000), got));
}

#[test]
fn shares_stay_an_hour_and_bad_amounts_are_refused() {
    let w = world();
    refused!(w.t.try_ask_withdraw(&w.lp, &SPY, &U, &0), Error::LpWait);
    w.at(T0 + 3_599);
    refused!(w.t.try_ask_withdraw(&w.lp, &SPY, &U, &0), Error::LpWait);
    w.at(T0 + 3_600);
    for (shares, least) in [(0, 0), (-1, 0), (10_000 * U, 0), (U, -1)] {
        refused!(w.t.try_ask_withdraw(&w.lp, &SPY, &shares, &least), Error::BadAmount);
    }
    w.mint(&w.lp, 10 * U);
    for (usdc, least) in [(U - 1, 0), (0, 0), (-U, 0), (U, -1)] {
        refused!(w.t.try_ask_deposit(&w.lp, &SPY, &usdc, &least), Error::BadAmount);
    }
    w.t.ask_withdraw(&w.lp, &SPY, &U, &0);
    w.check();
}

#[test]
fn the_first_deposit_cant_make_a_share_too_dear() {
    let w = world();
    let c = w.t.config();
    let t = TradeClient::new(&w.env, &w.env.register(Trade, (w.admin.clone(), c.usdc, c.feed)));
    t.set_market(&market_of(SPY));
    let a = w.trader(1_000 * U);
    refused!(t.try_ask_deposit(&a, &SPY, &(10 * U - 1), &0), Error::BadAmount);
    assert_eq!(t.ask_deposit(&a, &SPY, &(10 * U), &0), 9 * U);
    w.at(T0 + 3_600);
    // all of theirs out: a tenth stays for good, and USDC sent from outside changes no price
    t.ask_withdraw(&a, &SPY, &(9 * U), &0);
    assert_eq!(t.pool(&SPY).shares, U);
    w.usdc.transfer(&a, &t.address, &(500 * U));
    let b = w.trader(100 * U);
    let shares = t.ask_deposit(&b, &SPY, &(100 * U), &0);
    w.at(T0 + 7_200);
    assert!(t.ask_withdraw(&b, &SPY, &shares, &0) > 99 * U);
}

/// Somebody sees a jump and runs: into the pool when traders have just lost, out of it when they have just won. Whatever they
/// know when they ask, the tick after it counts, so the others' shares are worth no less for it, and they gain nothing.
#[test]
fn nobody_gains_by_slipping_in_before_a_loss_and_out_after() {
    for (price, came) in [(665, true), (735, false)] {
        let (w, b, id) = two_and_a_long();
        // what a share is worth if everything closed at this price now, without the fee for closing
        let share = |w: &W| {
            let (p, pool) = (w.t.position(&id), w.t.pool(&SPY));
            (pool.usdc - gain(&p, p.size, p.units, price * D) + hold_fee(p.size, w.now() - p.opened)) as f64 / pool.shares as f64
        };
        // the jump is out, everybody knows it, and then they ask
        let t = w.now() / 10 * 10 + 10;
        w.at(t + 5);
        let before = share(&w);
        let c = w.trader(5_000 * U);
        if came {
            w.t.ask_deposit(&c, &SPY, &(5_000 * U), &0);
            w.settled(&c, price * D);
        } else {
            w.t.ask_withdraw(&b, &SPY, &(5_000 * U), &0);
            w.settled(&b, price * D);
        }
        let after = share(&w);
        assert!(after >= before * (1.0 - 1e-7), "{price}: {before} {after}");
        // the position closes there. Whoever came has nothing of the trader's loss
        w.closed(id, price * D);
        if came {
            w.at(w.now() + 3_600);
            let got = w.t.ask_withdraw(&c, &SPY, &w.t.lp(&c, &SPY).shares, &0);
            // a third of the 5 USDC for closing, and 0.1% stays
            assert!(got <= 5_000 * U, "{got}");
        }
        w.check();
    }
}
