//! Random runs: three tickers with a pool each, five traders, two people with money in all pools, accounts that can't receive for a
//! while, reporters that miss ticks or lie far off, new keys in the middle, and prices that sometimes jump. After every call the
//! whole state is added up again from the positions, pool by pool, and no call may change more than one pool. Every price is worked out here from what the reporters said, every payout and every
//! share from that price, in plain floating point numbers and without a line of the contract's own arithmetic.
extern crate std;
use super::test::*;
use super::*;
use ed25519_dalek::SigningKey;
use rand::{rngs::StdRng, Rng, SeedableRng};
use soroban_sdk::{symbol_short, BytesN};
use std::{collections::BTreeMap, string::String, vec::Vec as List};

struct Run {
    w: W,
    r: StdRng,
    traders: List<Address>,
    lps: List<Address>,
    ids: List<u64>,
    /// Those that haven't ended.
    live: List<u64>,
    /// All fees of those that have.
    fees: i128,
    /// For every ticker the three prices of every tick so far; 0 where a reporter had none.
    said: BTreeMap<u64, [[i128; 3]; N]>,
    price: [f64; N],
    /// Until then the exchanges lie too far apart, or say nothing at all.
    bad_until: u64,
    silent: bool,
    /// The admin has narrowed something.
    tight: bool,
    /// Announced, and not in force yet.
    new_keys: Option<[SigningKey; 3]>,
    seen: BTreeMap<String, u32>,
    /// All USDC ever made, for the count at the end.
    made: i128,
}

const N: usize = 3;
const TICKERS: [Symbol; N] = [SPY, NVDA, symbol_short!("GOLD")];
const FIRST: [f64; N] = [700.0, 180.0, 4_000.0];

fn open_market(k: usize) -> Market {
    Market { max_leverage: 5_000, largest_bps: 4_000, total_bps: 30_000, net_bps: 15_000, spread_bps: 2, ..market_of(TICKERS[k].clone()) }
}

fn which(p: &Position) -> usize {
    TICKERS.iter().position(|t| *t == p.ticker).unwrap()
}

/// What a tick is worth, worked out from what was said: only prices that have another one within the tolerance count. Of three
/// the middle one, of two the higher or the lower one, as asked.
fn fair(said: &[i128], bps: f64, higher: bool) -> Option<f64> {
    let said: List<f64> = said.iter().map(|p| *p as f64).collect();
    let near = |a: f64, b: f64| (a - b).abs() <= a.min(b) * bps / 1e4;
    let good: List<f64> = (0..said.len()).filter(|i| (0..said.len()).any(|j| *i != j && near(said[*i], said[j]))).map(|i| said[i]).collect();
    let (low, high) = (good.iter().copied().fold(f64::MAX, f64::min), good.iter().copied().fold(0.0, f64::max));
    match good.len() {
        3 => Some(good.iter().sum::<f64>() - low - high),
        2 => Some(if higher { high } else { low }),
        _ => None,
    }
}

fn same(a: f64, b: f64) -> bool {
    (a - b).abs() <= a.abs().max(b.abs()) * 1e-11
}

fn long_or_short(p: &Position) -> f64 {
    if p.long { 1.0 } else { -1.0 }
}

impl Run {
    fn new(seed: u64) -> Run {
        let w = world();
        let traders: List<Address> = (0..5).map(|_| w.trader(20_000 * U)).collect();
        let lps = std::vec![w.lp.clone(), w.trader(30_000 * U)];
        for k in 0..N {
            w.t.set_market(&open_market(k));
        }
        // SPY and NVDA have theirs already
        w.mint(&w.lp, 10_000 * U);
        w.t.ask_deposit(&w.lp, &TICKERS[2], &(10_000 * U), &0);
        Run {
            w,
            r: StdRng::seed_from_u64(seed),
            traders,
            lps,
            ids: List::new(),
            live: List::new(),
            fees: 0,
            said: BTreeMap::new(),
            price: FIRST,
            bad_until: 0,
            silent: false,
            tight: false,
            new_keys: None,
            seen: BTreeMap::new(),
            made: 160_000 * U,
        }
    }

    fn count(&mut self, what: &str) {
        *self.seen.entry(what.into()).or_default() += 1;
    }

    /// Time goes on by some seconds, and every tick on the way gets its three prices.
    fn pass(&mut self) {
        let secs = if self.w.now() > self.bad_until && self.r.gen_bool(0.03) { self.r.gen_range(600..7_200) } else { self.r.gen_range(3..15) };
        self.pass_for(secs);
    }

    fn pass_for(&mut self, secs: u64) {
        let (from, to) = (self.w.now(), self.w.now() + secs);
        for at in (from / 10 + 1..=to / 10).map(|n| n * 10) {
            let all = core::array::from_fn(|k| {
                let mut moved = self.r.gen_range(-0.004..0.004);
                if self.r.gen_bool(0.005) {
                    moved = self.r.gen_range(-0.12..0.12);
                    self.count("gap");
                }
                let first = FIRST[k];
                self.price[k] = (self.price[k] * (1.0 + moved)).clamp(first / 3.5, first * 3.0);
                let price = self.price[k];
                if at <= self.bad_until {
                    // two of them 0.5 to 0.9% apart, the third gone
                    let far = price * self.r.gen_range(1.005..1.009);
                    return if self.silent { [0; 3] } else { [price, far, 0.0].map(|p| (p * 1e14) as i128) };
                }
                [0, 1, 2].map(|_| match self.r.gen_range(0..40) {
                    0 => 0,
                    1 => (price * 1.05 * 1e14) as i128,
                    _ => (price * self.r.gen_range(0.9995..1.0005) * 1e14) as i128,
                })
            });
            self.said.insert(at, all);
        }
        self.w.at(to);
    }

    /// The signed reports of a tick; now and then one is left out.
    fn tick(&mut self, at: u64) -> Tick {
        let said = self.said.get(&at).copied().unwrap_or_default();
        let mut t = Tick { at, reports: Vec::new(&self.w.env) };
        for i in 0..3 {
            let prices: List<(Symbol, i128)> = (0..N).filter(|k| said[*k][i] > 0).map(|k| (TICKERS[k].clone(), said[k][i])).collect();
            t.reports.push_back(self.w.report(i, at, &prices));
        }
        if self.r.gen_bool(0.1) {
            t.reports.remove(self.r.gen_range(0..3));
        }
        t
    }

    /// What the reports of this tick say about a ticker.
    fn heard(t: &Tick, k: usize) -> List<i128> {
        t.reports.iter().filter_map(|r| r.prices.get(TICKERS[k].clone())).collect()
    }

    /// A price up to 6% above or below the market, mostly close to it.
    fn level(&mut self, k: usize, above: bool) -> i128 {
        let off = self.r.gen_range(0.0..0.25f64).powi(2);
        (self.price[k] * if above { 1.0 + off } else { 1.0 - off } * 1e14) as i128
    }

    fn some_tick(&mut self) -> Tick {
        let at = self.w.now() / 10 * 10 - 10 * self.r.gen_range(0..4u64);
        self.tick(at)
    }

    /// Whatever the contract says no to has to be one of its own errors, never a trap of arithmetic.
    fn tried<T, E: core::fmt::Debug, F: core::fmt::Debug>(&mut self, what: &str, got: Result<Result<T, F>, Result<soroban_sdk::Error, E>>) -> Option<T> {
        match got {
            Ok(v) => {
                self.count(what);
                Some(v.unwrap())
            }
            Err(e) => {
                let e = e.unwrap();
                assert!(e.is_type(soroban_sdk::xdr::ScErrorType::Contract), "{what}: {e:?}");
                self.count("refused");
                None
            }
        }
    }

    /// What closing `share` of it at this price should pay, in floating point.
    fn should_pay(p: &Position, share: f64, price: f64, at: u64) -> f64 {
        let size = p.size as f64 * share;
        let moved = long_or_short(p) * (price / p.entry as f64 - 1.0) * size;
        let fees = size * 0.0005 + size * 0.00005 * (at - p.opened) as f64 / 3_600.0;
        (p.stake as f64 * share + moved.min(p.max_win as f64 * share) - fees).max(0.0)
    }

    fn step(&mut self) {
        self.pass();
        let before = self.pools();
        self.one_call();
        self.only_one_moved(&before, "a step");
    }

    fn one_call(&mut self) {
        if self.w.now() > self.bad_until && self.r.gen_bool(0.003) {
            let silent = self.r.gen_bool(0.3);
            self.no_good_prices(silent);
        }
        // a stop and tight limits don't last long here
        if self.tight && self.r.gen_bool(0.2) {
            self.tight = false;
            self.w.t.stop_new(&false);
            for k in 0..N {
                self.w.t.set_market(&open_market(k));
            }
        }
        let who = self.traders[self.r.gen_range(0..5)].clone();
        let lp = self.lps[self.r.gen_range(0..2)].clone();
        let k = self.r.gen_range(0..N);
        // mostly one that is still going, now and then one that ended
        let from = if self.live.is_empty() || self.r.gen_bool(0.03) { &self.ids } else { &self.live };
        let id = if from.is_empty() { 0 } else { from[self.r.gen_range(0..from.len())] };
        match self.r.gen_range(0..100) {
            0..=19 => {
                let long = self.r.gen_bool(0.5);
                let leverage = if self.r.gen_bool(0.3) { 5_000 } else { self.r.gen_range(200..=5_000) };
                // as much on the market as with 300 at 20x, so that there is room for many at a time
                let stake = self.r.gen_range(U..300 * U * 2_000 / (leverage as i128).max(2_000));
                let take = if self.r.gen_bool(0.3) { self.level(k, long) } else { 0 };
                let stop = if self.r.gen_bool(0.3) { self.level(k, !long) } else { 0 };
                let (rest, above) = (self.r.gen_bool(0.2), self.r.gen_bool(0.5));
                let limit = if rest || self.r.gen_bool(0.2) { self.level(k, above) } else { 0 };
                let got = self.w.t.try_open(&who, &TICKERS[k], &long, &stake, &leverage, &limit, &rest, &take, &stop);
                if let Some(id) = self.tried("open", got) {
                    self.ids.push(id);
                    self.live.push(id);
                }
            }
            20..=26 => {
                let at = self.w.now() / 10 * 10;
                self.fill(id, at);
            }
            27..=58 => {
                let share = if self.r.gen_bool(0.6) { 10_000 } else { self.r.gen_range(1..10_000) };
                let got = self.w.t.try_close(&id, &share);
                self.tried("close", got);
            }
            67..=69 => {
                let got = self.w.t.try_add(&id, &self.r.gen_range(U / 10..100 * U));
                self.tried("add", got);
            }
            70..=72 => {
                // on the right side or on the wrong one, and for either ticker
                let p = self.price[k] * 1e14;
                let (take, stop) = ((p * 1.02) as i128, (p * 0.98) as i128);
                let got = if self.r.gen_bool(0.5) { self.w.t.try_exits(&id, &take, &stop) } else { self.w.t.try_exits(&id, &stop, &take) };
                self.tried("exits", got);
            }
            73..=75 => self.trigger(id),
            76..=77 => self.liquidate(id),
            78..=80 => {
                // the admin narrows the limits, lowers the leverage or stops new positions
                self.tight = true;
                match self.r.gen_range(0..3) {
                    0 => self.w.t.set_market(&Market { largest_bps: 5, ..open_market(k) }),
                    1 => self.w.t.set_market(&Market { max_leverage: 400, ..open_market(k) }),
                    _ => self.w.t.stop_new(&true),
                }
            }
            81..=86 => {
                let got = self.w.t.try_claim(&who);
                self.tried("claim", got);
            }
            89..=91 => {
                let got = if self.r.gen_bool(0.5) { self.w.t.try_cancel(&id) } else { self.w.t.try_ask_again(&id) };
                self.tried("cancel or ask again", got);
            }
            59..=62 | 92..=93 => {
                let usdc = self.r.gen_range(1..2_000) * U;
                let pool = self.w.t.pool(&TICKERS[k]);
                let least = if self.r.gen_bool(0.5) { usdc * pool.shares / pool.usdc.max(1) } else { 0 };
                let got = self.w.t.try_ask_deposit(&lp, &TICKERS[k], &usdc, &least);
                self.tried("ask to put in", got);
            }
            63..=66 | 94..=95 => {
                let shares = self.w.t.lp(&lp, &TICKERS[k]).shares / self.r.gen_range(1..10);
                let pool = self.w.t.pool(&TICKERS[k]);
                let least = if self.r.gen_bool(0.5) { shares * pool.usdc / pool.shares * 998 / 1_000 } else { 0 };
                let got = self.w.t.try_ask_withdraw(&lp, &TICKERS[k], &shares, &least);
                self.tried("ask to take out", got);
            }
            87..=88 | 96 => {
                let on = self.r.gen_bool(0.6);
                let one = if self.r.gen_bool(0.2) { &lp } else { &who };
                self.w.sac().set_authorized(one, &on);
            }
            97 => {
                let t = self.some_tick();
                self.settle(&lp, k, Some(t));
            }
            _ => {
                let got = self.w.t.try_claim(&who);
                self.tried("claim", got);
            }
        }
    }

    fn fill(&mut self, id: u64, at: u64) {
        if !self.ids.contains(&id) {
            return;
        }
        let p = self.w.t.position(&id);
        let t = self.tick(at);
        let said = Self::heard(&t, which(&p));
        let before = self.pools();
        let got = self.w.t.try_fill(&id, &t, &self.w.keeper);
        self.only_one_moved(&before, "fill");
        let Some(s) = self.tried("fill", got) else { return };
        let q = self.w.t.position(&id);
        // it had to be this tick: the first one after the request, or for a limit order any later one
        let right = (p.asked + 2) / 10 * 10 + 10;
        assert!(t.at == right || p.state == State::Resting && t.at > right, "{} {p:?}", t.at);
        if p.state == State::Open {
            self.count(if s == State::Open { "closed in part" } else { "closed" });
            let price = fair(&said, 30.0, !p.long).unwrap_or_else(|| {
                assert!(t.at >= p.close_since + 600, "{p:?}");
                self.count("closed on prices far apart");
                fair(&said, 100.0, !p.long).unwrap()
            });
            // a price that is good at 30 bps may be another one at 100, when a third one comes in
            let price = if t.at >= p.close_since + 600 { fair(&said, 100.0, !p.long).unwrap() } else { price };
            assert!(same(q.exit as f64, price), "{} {price} {said:?} {p:?}", q.exit);
            let want = Self::should_pay(&p, p.closing_bps as f64 / 1e4, price, t.at);
            assert!((want - (q.paid - p.paid) as f64).abs() < 10.0, "{want} {} {p:?}", q.paid - p.paid);
        } else {
            self.count(&std::format!("{s:?} {:?}", q.why));
            // opening at the worse one of two, and the spread on top
            let price = fair(&said, 30.0, p.long).unwrap() * (1.0 + long_or_short(&p) * 0.0002);
            if s == State::Open {
                assert!(same(q.entry as f64, price), "{} {price} {said:?} {p:?}", q.entry);
                let pool = self.w.t.pool(&p.ticker);
                assert!(pool.locked * BPS <= pool.usdc * LOCK_BPS, "more than three quarters are locked: {pool:?}");
                self.count(if p.leverage > 4_000 { "opened above 40x" } else { "opened below" });
                assert!(p.limit == 0 || long_or_short(&p) * (price - p.limit as f64) <= 1.0, "{q:?}");
            }
        }
    }

    fn trigger(&mut self, id: u64) {
        if !self.ids.contains(&id) {
            return;
        }
        let p = self.w.t.position(&id);
        let t = self.some_tick();
        let before = self.pools();
        let got = self.w.t.try_trigger(&id, &t, &self.w.keeper);
        self.only_one_moved(&before, "trigger");
        if let Some(why) = self.tried("trigger", got) {
            self.count(&std::format!("{why:?}"));
            let q = self.w.t.position(&id);
            let market = fair(&Self::heard(&t, which(&p)), 30.0, !p.long).unwrap();
            let price = match why {
                Why::Take if p.long => (p.take as f64).max(market * 0.9975),
                Why::Take => (p.take as f64).min(market * 1.0025),
                _ => market,
            };
            if why == Why::Take && price != p.take as f64 {
                self.count("a take on the wrong side");
            }
            assert!(same(q.exit as f64, price), "{why:?} {} {price} {p:?}", q.exit);
            let want = Self::should_pay(&p, 1.0, price, t.at);
            assert!((want - (q.paid - p.paid) as f64).abs() < 10.0, "{want} {q:?}");
        }
    }

    fn liquidate(&mut self, id: u64) {
        if !self.ids.contains(&id) {
            return;
        }
        let p = self.w.t.position(&id);
        let b = self.some_tick();
        let apart = 10 * self.r.gen_range(1..5u64);
        let a = self.tick(b.at - apart);
        let before = self.pools();
        let got = self.w.t.try_liquidate(&id, &a, &b, &self.w.keeper);
        self.only_one_moved(&before, "liquidate");
        if let Some(paid) = self.tried("liquidate", got) {
            let q = self.w.t.position(&id);
            assert!(paid <= p.size / 200 && paid == q.paid - p.paid, "{paid} {q:?}");
            // the better one for the trader, of each tick and of both ticks
            let at = [&a, &b].map(|t| fair(&Self::heard(t, which(&p)), 30.0, p.long).unwrap());
            let price = if p.long { at[0].max(at[1]) } else { at[0].min(at[1]) };
            assert!(same(q.exit as f64, price), "{} {price} {p:?}", q.exit);
            let want = Self::should_pay(&p, 1.0, price, b.at);
            assert!((want - paid as f64).abs() < 10.0, "{want} {q:?}");
            if paid == 0 {
                self.count("liquidated with nothing left");
            }
            if p.leverage > 4_000 {
                self.count("liquidated above 40x");
            }
        }
    }

    /// What a request to a ticker's pool should come to at these prices, from the positions open on that ticker: profits and losses
    /// are added up per side, at most what stands behind them and what they can win. The second answer: whether it had a price.
    fn should_get(&self, k: usize, a: &Ask, t: &Option<Tick>) -> (f64, bool) {
        let (deposit, pool, mut worth, mut priced) = (a.usdc > 0, self.w.t.pool(&TICKERS[k]), 0.0, true);
        for long in [true, false] {
            let (mut won, mut stake, mut most, mut fees, mut any) = (0.0, 0.0, 0.0, 0.0, false);
            // for a deposit the price at which the traders have won least, for a withdrawal the most
            let price = t.as_ref().and_then(|t| fair(&Self::heard(t, k), 100.0, long != deposit));
            for id in &self.live {
                let p = self.w.t.position(id);
                if p.state == State::Open && which(&p) == k && p.long == long {
                    any = true;
                    won += price.map_or(0.0, |x| long_or_short(&p) * (x / p.entry as f64 - 1.0) * p.size as f64);
                    stake += p.stake as f64;
                    most += p.max_win as f64;
                    fees += p.size as f64 * 0.00005 * (self.w.now() - p.opened.min(self.w.now())) as f64 / 3_600.0;
                }
            }
            match price {
                _ if !any => {}
                Some(_) => worth -= won.max(-stake).min(most),
                None => (worth, priced) = (worth - most, false),
            }
            if deposit {
                worth += fees;
            }
        }
        let worth = (pool.usdc as f64 + worth).max(1.0);
        (if deposit { a.usdc as f64 * pool.shares as f64 / worth } else { a.shares as f64 * worth / pool.shares as f64 * 0.999 }, priced)
    }

    fn settle(&mut self, lp: &Address, k: usize, t: Option<Tick>) {
        let name = &TICKERS[k];
        let Some(a) = self.w.t.ask(lp, name) else { return };
        let (pool, had) = (self.w.t.pool(name), self.w.t.lp(lp, name).shares);
        let (want, priced) = self.should_get(k, &a, &t);
        // half of the time a stranger brings it, whose word is good for nothing
        let stranger = self.r.gen_bool(0.5);
        if stranger {
            self.w.env.set_auths(&[]);
        }
        let before = self.pools();
        let got = self.w.t.try_settle_ask(lp, name, &t);
        self.only_one_moved(&before, "settle");
        self.w.env.mock_all_auths();
        if !priced && a.usdc == 0 && stranger {
            assert!(got.is_err());
            assert_eq!((self.w.t.ask(lp, name), self.w.t.pool(name), self.w.t.lp(lp, name).shares), (Some(a), pool, had));
            return self.count("a stranger can't take the lowest value");
        }
        let Some(got) = self.tried("settle", got) else { return };
        if let Some(t) = &t {
            assert_eq!(t.at, (a.asked + 2) / 10 * 10 + 10);
        }
        assert_eq!(self.w.t.ask(lp, name), None);
        let (after, has) = (self.w.t.pool(name), self.w.t.lp(lp, name).shares);
        if t.is_none() && a.usdc > 0 {
            self.count("a deposit goes back without a tick");
            return assert_eq!((got, after.usdc, has), (0, pool.usdc, had));
        }
        assert!(priced || a.usdc == 0);
        let close = |x: f64| (x - want).abs() < 10.0 + want * 1e-9;
        if got == 0 {
            assert_eq!((after.usdc, after.shares, has), (pool.usdc, pool.shares, had));
            let locked = a.usdc == 0 && want > (pool.usdc - pool.locked) as f64 - 10.0;
            self.count(if locked { "locked money stays" } else { "less than they wanted" });
            return assert!(locked || want < a.least as f64 + 10.0, "{want} {a:?}");
        }
        assert!(got >= a.least && close(got as f64), "{got} {want} {a:?}");
        if a.usdc > 0 {
            self.count("put in");
            assert_eq!((after.usdc - pool.usdc, has - had, after.shares - pool.shares), (a.usdc, got, got));
        } else {
            self.count(if t.is_some() { "taken out" } else { "taken out without a tick" });
            assert_eq!((pool.usdc - after.usdc, had - has, pool.shares - after.shares), (got, a.shares, a.shares));
        }
    }

    /// For about twenty minutes the exchanges lie too far apart, or say nothing at all, and many want out.
    fn no_good_prices(&mut self, silent: bool) {
        self.bad_until = self.w.now() + self.r.gen_range(900..1_300);
        self.silent = silent;
        self.want_out(0.8);
    }

    /// The traders lock up as much of one pool as they can, and then whoever has the most in it wants everything out.
    fn lock_up(&mut self) {
        self.w.t.stop_new(&false);
        for k in 0..N {
            self.w.t.set_market(&open_market(k));
        }
        self.pass_for(3_700);
        let k = self.r.gen_range(0..N);
        for i in 0..5 {
            let who = self.traders[i].clone();
            let got = self.w.t.try_open(&who, &TICKERS[k], &(i < 3), &(300 * U), &1_000, &0, &false, &0, &0);
            if let Some(id) = self.tried("open", got) {
                self.ids.push(id);
                self.live.push(id);
            }
        }
        for _ in 0..4 {
            self.pass_for(10);
            self.keep();
        }
        let lp = self.lps.iter().max_by_key(|a| self.w.t.lp(a, &TICKERS[k]).shares).unwrap().clone();
        let got = self.w.t.try_ask_withdraw(&lp, &TICKERS[k], &self.w.t.lp(&lp, &TICKERS[k]).shares, &0);
        self.tried("ask to take out", got);
        self.pass_for(12);
        self.keep();
    }

    /// Two of the three reporters get new keys. They are announced, and nothing changes yet.
    fn announce(&mut self) {
        let mut keys = self.w.keys.clone();
        for i in [0, 2] {
            keys[i] = SigningKey::from_bytes(&[self.r.gen(); 32]);
            self.w.feed.replace_reporter(&NAMES[i], &NAMES[i], &BytesN::from_array(&self.w.env, &keys[i].verifying_key().to_bytes()));
        }
        self.w.t.announce();
        self.new_keys = Some(keys);
        assert_eq!(self.w.t.try_change_keys().err().unwrap().unwrap(), err(Error::TooEarly));
    }

    /// Many ask to be closed, whole or in half.
    fn want_out(&mut self, how_many: f64) {
        for id in self.live.clone() {
            if self.w.t.position(&id).state == State::Open && self.r.gen_bool(how_many) {
                let share = if self.r.gen_bool(0.5) { 10_000 } else { 5_000 };
                let got = self.w.t.try_close(&id, &share);
                self.tried("close", got);
            }
        }
    }

    /// Eight days in which no exchange says a word: closes that wait get their stake back.
    fn silence(&mut self) {
        self.want_out(0.7);
        self.w.at(self.w.now() + 8 * 86_400);
        self.said.clear();
        if let Some(keys) = self.new_keys.take() {
            self.w.t.change_keys();
            self.w.keys = keys;
            self.count("new keys");
        }
        // nobody gets it back before one more request found nothing
        for id in self.live.clone() {
            assert!(self.w.t.try_refund(&id).is_err());
            let p = self.w.t.position(&id);
            if p.state == State::Open && p.closing_bps > 0 {
                self.w.t.ask_again(&id);
            }
        }
        self.w.at(self.w.now() + 50);
        for id in self.live.clone() {
            let p = self.w.t.position(&id);
            let got = self.w.t.try_refund(&id);
            if let Some(paid) = self.tried("refund", got) {
                assert!(p.state == State::Open && p.closing_bps > 0);
                assert_eq!(paid, floor(p.stake, p.closing_bps as i128, BPS));
            }
        }
    }

    /// What a keeper does when there is something to do, though it doesn't always get round to it. Calls that have to be refused
    /// are the business of `step`.
    fn keep(&mut self) {
        for id in self.live.clone() {
            let p = self.w.t.position(&id);
            let (now, first) = (self.w.now(), first_tick(p.asked));
            let price = (self.price[which(&p)] * 1e14) as i128;
            let there = self.said.get(&first).is_some_and(|s| s[which(&p)].iter().filter(|p| **p > 0).count() > 1);
            let past = |level: i128, up: bool| level > 0 && if up { price >= level } else { price <= level };
            match p.state {
                State::Resting if past(p.limit, !p.long) && self.r.gen_bool(0.5) => self.fill(id, now / 10 * 10),
                State::Waiting if there && now >= first && self.r.gen_bool(0.7) => self.fill(id, first),
                State::Open if p.closing_bps > 0 && now > first + WINDOW && self.r.gen_bool(0.7) => self.w.t.ask_again(&id),
                State::Open if p.closing_bps > 0 && there && now >= first && self.r.gen_bool(0.7) => self.fill(id, first),
                State::Open if p.stake + gain(&p, p.size, p.units, price) < p.size / 150 && self.r.gen_bool(0.4) => self.liquidate(id),
                State::Open if (past(p.take, p.long) || past(p.stop, !p.long) || gain(&p, p.size, p.units, price) == p.max_win) && self.r.gen_bool(0.5) => {
                    self.trigger(id)
                }
                _ => {}
            }
        }
        for (lp, k) in self.lps_and_pools() {
            let Some(a) = self.w.t.ask(&lp, &TICKERS[k]) else { continue };
            let (now, first) = (self.w.now(), first_tick(a.asked));
            if now >= first && self.r.gen_bool(0.7) {
                let t = if now > first + WINDOW { None } else { Some(self.tick(first)) };
                self.settle(&lp, k, t);
            }
        }
    }

    fn lps_and_pools(&self) -> List<(Address, usize)> {
        self.lps.iter().flat_map(|a| (0..N).map(|k| (a.clone(), k))).collect()
    }

    /// The contract's sums, added up again from every position there ever was.
    fn add_up(&mut self) {
        self.w.check();
        let (mut books, mut waiting): ([Book; N], [i128; N]) = Default::default();
        let mut paid = 0;
        for id in self.live.clone() {
            let p = self.w.t.position(&id);
            let k = which(&p);
            match p.state {
                State::Waiting | State::Resting => waiting[k] += p.put,
                State::Open => {
                    let s = books[k].side(p.long);
                    s.size += p.size;
                    s.units += p.units;
                    s.stake += p.stake;
                    s.max_win += p.max_win;
                    s.size_time += p.size * p.opened as i128;
                }
                State::Closed | State::Liquidated | State::Back => {
                    assert!((p.size == 0 && p.stake == 0) || p.state == State::Back, "{p:?}");
                    self.live.retain(|x| *x != id);
                    self.fees += p.fees;
                    continue;
                }
            }
            paid += p.fees;
        }
        let mut fees = 0;
        let mine: List<_> = self.lps.iter().map(|a| self.w.t.mine(a)).collect();
        for (k, (market, book, pool)) in self.w.t.markets().iter().enumerate() {
            let name = &TICKERS[k];
            assert_eq!((&market.ticker, &book), (name, &books[k]));
            let theirs = || mine.iter().flat_map(|m| m.iter()).filter(|m| m.0 == *name);
            waiting[k] += theirs().map(|m| m.2.map_or(0, |a| a.usdc)).sum::<i128>();
            assert_eq!(pool.waiting, waiting[k]);
            let (long, short) = (&book.long, &book.short);
            assert_eq!((pool.stakes, pool.locked), (long.stake + short.stake, long.max_win + short.max_win));
            // a share of somebody who never asks can't disappear, and nobody has more shares than there are
            assert_eq!(pool.shares, theirs().map(|m| m.1.shares).sum::<i128>() + NOBODYS);
            fees += pool.fees;
        }
        // every fee a trader paid came into a pool or went to who brought the tick
        assert_eq!(fees + self.w.usdc.balance(&self.w.keeper), paid + self.fees);
    }

    /// The pools as they are now. What changes one of them, whatever it is, leaves the others as they were.
    fn only_one_moved(&mut self, before: &List<Pool>, what: &str) {
        let moved = self.pools().iter().zip(before).filter(|(now, before)| now != before).count();
        assert!(moved <= 1, "{what} changed {moved} pools");
        if moved == 1 {
            self.count("one pool moved and the others didn't");
        }
    }

    fn pools(&self) -> List<Pool> {
        self.w.t.markets().iter().map(|m| m.2).collect()
    }

    /// Everybody out: every position closes, however the market stands, and all USDC is still there.
    fn end(&mut self) {
        for a in self.traders.iter().chain(&self.lps) {
            self.w.sac().set_authorized(a, &true);
        }
        for (lp, k) in self.lps_and_pools() {
            if let Some(a) = self.w.t.ask(&lp, &TICKERS[k]) {
                self.w.at(self.w.now().max(first_tick(a.asked) + WINDOW + 1));
                while self.w.t.ask(&lp, &TICKERS[k]).is_some() {
                    self.settle(&lp, k, None);
                }
            }
        }
        for id in self.ids.clone() {
            let p = self.w.t.position(&id);
            match p.state {
                State::Waiting => {
                    self.w.at(self.w.now().max(first_tick(p.asked) + WINDOW + 1));
                    self.w.t.cancel(&id);
                }
                State::Resting => self.w.t.cancel(&id),
                State::Open => {
                    self.w.at(self.w.now().max(first_tick(p.asked) + WINDOW + 1));
                    self.w.t.close(&id, &10_000);
                    let at = first_tick(self.w.now());
                    self.w.at(at);
                    self.said.insert(at, self.price.map(|p| [(p * 1e14) as i128; 3]));
                    let t = self.tick(at);
                    self.w.at(at + ALL_THREE);
                    assert_eq!(self.w.t.fill(&id, &t, &self.w.keeper), State::Closed);
                }
                _ => {}
            }
        }
        self.add_up();
        for pool in self.pools() {
            assert_eq!((pool.locked, pool.stakes, pool.waiting), (0, 0, 0));
        }
        for a in self.traders.iter().chain(&self.lps) {
            if self.w.t.owed(a) > 0 {
                self.w.t.claim(a);
            }
        }
        self.w.at(self.w.now() + LP_WAIT);
        for (lp, k) in self.lps_and_pools() {
            let shares = self.w.t.lp(&lp, &TICKERS[k]).shares;
            if shares > 0 {
                assert!(self.w.t.ask_withdraw(&lp, &TICKERS[k], &shares, &0) > 0);
            }
        }
        let all: i128 = self.traders.iter().chain(&self.lps).chain([&self.w.keeper, &self.w.t.address]).map(|a| self.w.usdc.balance(a)).sum();
        assert_eq!(all, self.made);
        assert_eq!(self.w.usdc.balance(&self.w.t.address), self.pools().iter().map(|p| p.usdc).sum::<i128>());
    }
}

/// One run from beginning to end, and what happened in it.
fn whole_run(seed: u64) -> BTreeMap<String, u32> {
    let mut run = Run::new(seed);
    for i in 0..500 {
        run.step();
        match i % 250 {
            60 => run.announce(),
            130 => run.no_good_prices(false),
            220 => run.lock_up(),
            249 => run.silence(),
            _ => {}
        }
        run.add_up();
        run.keep();
        run.add_up();
    }
    run.end();
    run.seen
}

#[test]
fn thousands_of_random_calls_keep_every_usdc_in_one_place() {
    let mut seen: BTreeMap<String, u32> = BTreeMap::new();
    // three more runs than with one pool: what has to happen has to happen in three
    let runs: List<_> = (0..9).map(|seed| std::thread::spawn(move || whole_run(seed))).collect();
    for run in runs {
        for (what, n) in run.join().unwrap() {
            *seen.entry(what).or_default() += n;
        }
    }
    std::println!("{seen:?}");
    // the runs went everywhere they should
    for what in [
        "open", "Open Running", "closed", "closed in part", "Back Limit", "Back Exits", "Back Full", "Back Stopped", "Waiting Running", "Take", "Stop", "liquidate", "liquidated with nothing left", "gap",
        "closed on prices far apart", "refund", "cancel or ask again", "claim", "add", "new keys", "a take on the wrong side", "put in", "taken out",
        "taken out without a tick", "a deposit goes back without a tick", "less than they wanted", "locked money stays",
        "a stranger can't take the lowest value", "opened above 40x", "liquidated above 40x", "one pool moved and the others didn't",
    ] {
        assert!(seen.get(what).copied().unwrap_or(0) > 0, "never happened: {what} in {seen:?}");
    }
}
