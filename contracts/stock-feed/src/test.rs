extern crate std;
use super::*;
use crate::rule::{agree, close, jumps};
use ed25519_dalek::{Signer, SigningKey};
use mochlos_notes::{Config, Market, Notes, NotesClient};
use mochlos_oracle_adapter::{OracleAdapter, OracleAdapterClient, Source};
use rand::{rngs::StdRng, Rng, SeedableRng};
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    vec, IntoVal,
};

/// A slot's start.
const T0: u64 = 1_800_000_000;
const USD: i128 = 100_000_000_000_000;
const SPY: Symbol = symbol_short!("SPY");
const QQQ: Symbol = symbol_short!("QQQ");
const KRAKEN: Symbol = symbol_short!("KRAKEN");
const GATE: Symbol = symbol_short!("GATE");
const RAYDIUM: Symbol = symbol_short!("RAYDIUM");
const NAMES: [Symbol; 3] = [KRAKEN, GATE, RAYDIUM];

struct W {
    env: Env,
    id: Address,
    feed: StockFeedClient<'static>,
    keys: [SigningKey; 3],
    admin: Address,
}

fn key(n: u8) -> SigningKey {
    SigningKey::from_bytes(&[n; 32])
}

fn public(env: &Env, k: &SigningKey) -> BytesN<32> {
    BytesN::from_array(env, &k.verifying_key().to_bytes())
}

fn world() -> W {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().with_mut(|l| {
        l.timestamp = T0;
        l.max_entry_ttl = 3_110_400;
        l.min_persistent_entry_ttl = 120_960;
        l.min_temp_entry_ttl = 720;
    });
    let keys = [key(1), key(2), key(3)];
    let admin = Address::generate(&env);
    let mut three = Vec::new(&env);
    for (name, k) in NAMES.iter().zip(&keys) {
        three.push_back((name.clone(), public(&env, k)));
    }
    let id = env.register(StockFeed, (admin.clone(), three, vec![&env, SPY, QQQ]));
    let feed = StockFeedClient::new(&env, &id);
    W { env, id, feed, keys, admin }
}

impl W {
    fn map(&self, prices: &[(Symbol, i128)]) -> Map<Symbol, i128> {
        let mut m = Map::new(&self.env);
        for (s, p) in prices {
            m.set(s.clone(), *p);
        }
        m
    }
    fn signed(&self, by: Symbol, k: &SigningKey, at: u64, prices: &[(Symbol, i128)]) -> Report {
        let prices = self.map(prices);
        let msg: std::vec::Vec<u8> = self.feed.message(&at, &prices).iter().collect();
        Report { by, at, prices, sig: BytesN::from_array(&self.env, &k.sign(&msg).to_bytes()) }
    }
    /// Reporter `i`'s report.
    fn rep(&self, i: usize, at: u64, prices: &[(Symbol, i128)]) -> Report {
        self.signed(NAMES[i].clone(), &self.keys[i], at, prices)
    }
    /// All three say the same about SPY, two seconds into the slot, and it is sent three seconds later.
    fn all_say(&self, slot: u64, price: i128) {
        self.env.ledger().set_timestamp(slot + 5);
        let r = [0, 1, 2].map(|i| self.rep(i, slot + 2, &[(SPY, price)]));
        self.feed.submit(&Vec::from_array(&self.env, r));
    }
    fn send(&self, r: &[Report]) -> Result<Map<Symbol, i128>, Option<Error>> {
        match self.feed.try_submit(&Vec::from_slice(&self.env, r)) {
            Ok(m) => Ok(m.unwrap()),
            Err(Ok(e)) => Err(Error::from_code(&e)),
            Err(Err(e)) => panic!("{e:?}"),
        }
    }
    fn last(&self, s: Symbol) -> Option<PriceData> {
        self.feed.lastprice(&Asset::Other(s))
    }
}

impl Error {
    /// `None` for an error of the host itself, such as a signature that doesn't fit.
    fn from_code(e: &soroban_sdk::Error) -> Option<Error> {
        use Error::*;
        [
            ThreeReporters, SameReporter, UnknownReporter, Repeat, NotNewer, Future, BadPrice, UnknownTicker, MixedSlots, TooFew,
            NothingAgreed, BadTicker,
        ]
        .into_iter()
        .find(|x| *e == soroban_sdk::Error::from_contract_error(*x as u32))
    }
}

// ------------------------------------------------------------------ the price

#[test]
fn stores_the_median_of_three_under_the_slots_time() {
    let w = world();
    w.env.ledger().set_timestamp(T0 + 9);
    let got = w.send(&[
        w.rep(0, T0 + 3, &[(SPY, 732 * USD), (QQQ, 674 * USD)]),
        w.rep(1, T0 + 4, &[(SPY, 734 * USD), (QQQ, 675 * USD)]),
        w.rep(2, T0 + 2, &[(SPY, 733 * USD), (QQQ, 673 * USD)]),
    ]);
    assert_eq!(got, Ok(w.map(&[(SPY, 733 * USD), (QQQ, 674 * USD)])));
    assert_eq!(w.last(SPY), Some(PriceData { price: 733 * USD, timestamp: T0 }));
    assert_eq!(w.last(QQQ), Some(PriceData { price: 674 * USD, timestamp: T0 }));
    assert_eq!(w.feed.since(&SPY), Some(T0));
    assert_eq!(w.feed.reporters().get(1).unwrap().last, T0 + 4);
}

#[test]
fn two_that_agree_are_enough_and_meet_halfway() {
    let w = world();
    w.env.ledger().set_timestamp(T0 + 9);
    w.send(&[w.rep(0, T0 + 3, &[(SPY, 732 * USD)]), w.rep(2, T0 + 3, &[(SPY, 734 * USD)])]).unwrap();
    assert_eq!(w.last(SPY).unwrap().price, 733 * USD);
}

#[test]
fn one_that_is_far_off_is_left_out() {
    let w = world();
    w.env.ledger().set_timestamp(T0 + 9);
    let r = [w.rep(0, T0 + 3, &[(SPY, 732 * USD)]), w.rep(1, T0 + 3, &[(SPY, 5 * USD)]), w.rep(2, T0 + 3, &[(SPY, 734 * USD)])];
    w.send(&r).unwrap();
    assert_eq!(w.last(SPY).unwrap().price, 733 * USD);
}

#[test]
fn a_ticker_without_two_that_agree_is_left_out_and_the_others_are_stored() {
    let w = world();
    w.env.ledger().set_timestamp(T0 + 9);
    let r = [w.rep(0, T0 + 3, &[(SPY, 732 * USD), (QQQ, 674 * USD)]), w.rep(1, T0 + 3, &[(SPY, 732 * USD), (QQQ, 690 * USD)])];
    assert_eq!(w.send(&r), Ok(w.map(&[(SPY, 732 * USD)])));
    assert_eq!(w.last(QQQ), None);
    assert_eq!(w.feed.price(&Asset::Other(QQQ), &T0), None);
    assert_eq!(w.feed.prices(&Asset::Other(QQQ), &20), None);
    assert_eq!(w.feed.since(&QQQ), None);
    // later in the same slot the missing one can still arrive; the stored one doesn't change
    w.env.ledger().set_timestamp(T0 + 99);
    let r = [w.rep(0, T0 + 90, &[(SPY, 733 * USD), (QQQ, 675 * USD)]), w.rep(1, T0 + 91, &[(SPY, 733 * USD), (QQQ, 675 * USD)])];
    assert_eq!(w.send(&r), Ok(w.map(&[(QQQ, 675 * USD)])));
    assert_eq!(w.feed.slot(&T0), Some(w.map(&[(SPY, 732 * USD), (QQQ, 675 * USD)])));
}

#[test]
fn nothing_is_stored_when_nobody_agrees() {
    let w = world();
    w.env.ledger().set_timestamp(T0 + 9);
    let r = [w.rep(0, T0 + 3, &[(SPY, 700 * USD)]), w.rep(1, T0 + 3, &[(SPY, 720 * USD)]), w.rep(2, T0 + 3, &[(SPY, 740 * USD)])];
    assert_eq!(w.send(&r), Err(Some(Error::NothingAgreed)));
    assert_eq!(w.last(SPY), None);
}

#[test]
fn a_stored_slot_is_final() {
    let w = world();
    w.all_say(T0, 732 * USD);
    w.env.ledger().set_timestamp(T0 + 200);
    let r = [0, 1, 2].map(|i| w.rep(i, T0 + 190, &[(SPY, 735 * USD)]));
    assert_eq!(w.send(&r), Err(Some(Error::NothingAgreed)));
    assert_eq!(w.feed.price(&Asset::Other(SPY), &T0).unwrap().price, 732 * USD);
    assert_eq!(w.last(SPY).unwrap().price, 732 * USD);
}

#[test]
fn a_jump_of_more_than_15_percent_needs_all_three() {
    let w = world();
    w.all_say(T0, 100 * USD);
    let t = T0 + 300;
    w.env.ledger().set_timestamp(t + 9);
    for far in [116 * USD, 84 * USD] {
        let two = [w.rep(0, t + 1, &[(SPY, far)]), w.rep(1, t + 1, &[(SPY, far)])];
        assert_eq!(w.send(&two), Err(Some(Error::NothingAgreed)));
        // three where the outer two are more than 1% apart don't all agree
        let loose = [w.rep(0, t + 1, &[(SPY, far)]), w.rep(1, t + 1, &[(SPY, far * 1009 / 1000)]), w.rep(2, t + 1, &[(SPY, far * 1017 / 1000)])];
        assert_eq!(w.send(&loose), Err(Some(Error::NothingAgreed)));
    }
    // exactly 15% is no jump
    let two = [w.rep(0, t + 2, &[(SPY, 115 * USD)]), w.rep(1, t + 2, &[(SPY, 115 * USD)])];
    assert!(w.send(&two).is_ok());
    // a 10 for 1 split: all three say so
    w.all_say(t + 300, 11 * USD);
    assert_eq!(w.last(SPY).unwrap().price, 11 * USD);
}

// ------------------------------------------------------------------ refusals

#[test]
fn refuses_what_no_reporter_signed() {
    let w = world();
    w.env.ledger().set_timestamp(T0 + 9);
    let p = [(SPY, 732 * USD)];
    let good = w.rep(0, T0 + 3, &p);
    // a name nobody has
    let stranger = w.signed(symbol_short!("BYBIT"), &key(9), T0 + 3, &p);
    assert_eq!(w.send(&[good.clone(), stranger]), Err(Some(Error::UnknownReporter)));
    // a stranger's key under a reporter's name, and one reporter speaking for another
    for k in [&key(9), &w.keys[0]] {
        assert_eq!(w.send(&[good.clone(), w.signed(GATE, k, T0 + 3, &p)]), Err(None));
    }
    // a price, a time or a ticker changed after signing
    let honest = w.rep(1, T0 + 3, &p);
    let mut changed = honest.clone();
    changed.prices.set(SPY, 733 * USD);
    assert_eq!(w.send(&[good.clone(), changed]), Err(None));
    let mut later = honest.clone();
    later.at += 1;
    assert_eq!(w.send(&[good.clone(), later]), Err(None));
    let mut more = honest.clone();
    more.prices.set(QQQ, 674 * USD);
    assert_eq!(w.send(&[good.clone(), more]), Err(None));
    assert_eq!(w.last(SPY), None);
    assert!(w.send(&[good, honest]).is_ok());
}

#[test]
fn a_report_for_another_feed_or_network_is_worthless_here() {
    let w = world();
    w.env.ledger().set_timestamp(T0 + 9);
    let p = [(SPY, 732 * USD)];
    let mut three = Vec::new(&w.env);
    for (name, k) in NAMES.iter().zip(&w.keys) {
        three.push_back((name.clone(), public(&w.env, k)));
    }
    let other = StockFeedClient::new(&w.env, &w.env.register(StockFeed, (w.admin.clone(), three, vec![&w.env, SPY])));
    let msg: std::vec::Vec<u8> = other.message(&(T0 + 3), &w.map(&p)).iter().collect();
    let mut r = w.rep(1, T0 + 3, &p);
    r.sig = BytesN::from_array(&w.env, &w.keys[1].sign(&msg).to_bytes());
    assert_eq!(w.send(&[w.rep(0, T0 + 3, &p), r]), Err(None));
    let r = [w.rep(0, T0 + 3, &p), w.rep(1, T0 + 3, &p)];
    w.env.ledger().with_mut(|l| l.network_id = [7; 32]);
    assert_eq!(w.send(&r), Err(None));
}

#[test]
fn one_reporter_never_counts_twice() {
    let w = world();
    w.env.ledger().set_timestamp(T0 + 9);
    let p = [(SPY, 732 * USD)];
    assert_eq!(w.send(&[w.rep(0, T0 + 3, &p), w.rep(0, T0 + 4, &p)]), Err(Some(Error::Repeat)));
    assert_eq!(w.send(&[w.rep(0, T0 + 3, &p)]), Err(Some(Error::TooFew)));
    assert_eq!(w.send(&[]), Err(Some(Error::TooFew)));
}

#[test]
fn time_only_runs_forward() {
    let w = world();
    let p = [(SPY, 732 * USD)];
    w.env.ledger().set_timestamp(T0 + 100);
    assert_eq!(w.send(&[w.rep(0, T0 + 101, &p), w.rep(1, T0 + 50, &p)]), Err(Some(Error::Future)));
    let used = [w.rep(0, T0 + 50, &p), w.rep(1, T0 + 50, &p)];
    w.send(&used).unwrap();
    // the same again, and an older one next to a new one
    assert_eq!(w.send(&used), Err(Some(Error::NotNewer)));
    w.env.ledger().set_timestamp(T0 + 310);
    assert_eq!(w.send(&[w.rep(0, T0 + 49, &p), w.rep(1, T0 + 301, &p)]), Err(Some(Error::NotNewer)));
    // reports from two different slots
    assert_eq!(w.send(&[w.rep(0, T0 + 299, &p), w.rep(1, T0 + 301, &p)]), Err(Some(Error::MixedSlots)));
}

#[test]
fn a_report_five_minutes_old_does_not_count() {
    let w = world();
    let p = [(SPY, 732 * USD)];
    w.env.ledger().set_timestamp(T0 + 303);
    assert_eq!(w.send(&[w.rep(0, T0 + 3, &p), w.rep(1, T0 + 4, &p)]), Err(Some(Error::TooFew)));
    // one second younger is fresh, and belongs to its own slot
    assert!(w.send(&[w.rep(0, T0 + 4, &p), w.rep(1, T0 + 4, &p)]).is_ok());
    assert_eq!(w.last(SPY).unwrap().timestamp, T0);
    // an old one beside two fresh ones changes nothing
    w.env.ledger().set_timestamp(T0 + 610);
    let r = [w.rep(0, T0 + 601, &p), w.rep(1, T0 + 601, &p), w.rep(2, T0 + 5, &[(SPY, 736 * USD)])];
    w.send(&r).unwrap();
    assert_eq!(w.last(SPY).unwrap(), PriceData { price: 732 * USD, timestamp: T0 + 600 });
}

#[test]
fn refuses_impossible_prices_and_unknown_tickers() {
    let w = world();
    w.env.ledger().set_timestamp(T0 + 9);
    let good = w.rep(0, T0 + 3, &[(SPY, 732 * USD)]);
    for bad in [0, -1, i128::MIN, i128::MAX, MAX_PRICE + 1] {
        assert_eq!(w.send(&[good.clone(), w.rep(1, T0 + 3, &[(SPY, bad)])]), Err(Some(Error::BadPrice)));
    }
    let r = w.rep(1, T0 + 3, &[(SPY, 732 * USD), (symbol_short!("MSTR"), 100 * USD)]);
    assert_eq!(w.send(&[good, r]), Err(Some(Error::UnknownTicker)));
}

// ------------------------------------------------------------------ SEP-40

#[test]
fn speaks_sep_40_like_reflector() {
    let w = world();
    assert_eq!(w.feed.base(), Asset::Other(symbol_short!("USD")));
    assert_eq!((w.feed.decimals(), w.feed.resolution()), (14, 300));
    assert_eq!(w.feed.assets(), vec![&w.env, Asset::Other(SPY), Asset::Other(QQQ)]);
    w.all_say(T0, 732 * USD);
    for a in [Asset::Other(symbol_short!("MSTR")), Asset::Stellar(Address::generate(&w.env))] {
        assert_eq!(w.feed.lastprice(&a), None);
        assert_eq!(w.feed.price(&a, &T0), None);
        assert_eq!(w.feed.prices(&a, &20), None);
    }
}

#[test]
fn an_old_price_keeps_its_true_time() {
    let w = world();
    w.all_say(T0, 732 * USD);
    w.env.ledger().set_timestamp(T0 + 40_000);
    let last = w.last(SPY).unwrap();
    assert_eq!(last.timestamp, T0);
    // what the notes, the desk and the funds ask before they use it
    assert_eq!(mochlos_common::fresh_price(&w.env, &w.id, &Asset::Other(SPY), 900), None);
    w.env.ledger().set_timestamp(T0 + 900);
    assert_eq!(mochlos_common::fresh_price(&w.env, &w.id, &Asset::Other(SPY), 900), Some(732 * USD));
}

#[test]
fn keeps_every_slot_for_a_day_and_the_newest_24_in_one_place() {
    let w = world();
    let spy = Asset::Other(SPY);
    let n = 300u64; // 25 hours
    for i in 0..n {
        w.env.ledger().with_mut(|l| l.sequence_number += 60);
        w.all_say(T0 + i * 300, 700 * USD + i as i128);
    }
    let newest = T0 + (n - 1) * 300;
    for i in 0..n {
        let t = T0 + i * 300;
        assert_eq!(w.feed.price(&spy, &t), Some(PriceData { price: 700 * USD + i as i128, timestamp: t }));
    }
    // only the exact slot has an answer
    assert_eq!(w.feed.price(&spy, &(newest + 1)), None);
    assert_eq!(w.feed.price(&spy, &(newest + 300)), None);
    let h = w.feed.prices(&spy, &20).unwrap();
    assert_eq!(h.len(), 20);
    for (i, p) in h.iter().enumerate() {
        assert_eq!(p, PriceData { price: 700 * USD + (n as i128 - 1 - i as i128), timestamp: newest - i as u64 * 300 });
    }
    assert_eq!(w.feed.prices(&spy, &1_000).unwrap().len(), RECENT);
    assert_eq!(w.feed.prices(&spy, &0).unwrap().len(), 0);
    assert_eq!(w.feed.since(&SPY), Some(T0));
}

// ------------------------------------------------------------------ admin

#[test]
fn the_admin_adds_tickers_and_replaces_reporters_and_nobody_else_can() {
    let w = world();
    let tsla = symbol_short!("TSLA");
    let new = key(4);
    let (bybit, k) = (symbol_short!("BYBIT"), public(&w.env, &new));
    assert!(w.feed.try_add_ticker(&tsla).is_err());
    assert!(w.feed.try_replace_reporter(&GATE, &bybit, &k).is_err());
    let someone = Address::generate(&w.env);
    let args = (tsla.clone(),).into_val(&w.env);
    let invoke = MockAuthInvoke { contract: &w.id, fn_name: "add_ticker", args, sub_invokes: &[] };
    assert!(w.feed.mock_auths(&[MockAuth { address: &someone, invoke: &invoke }]).try_add_ticker(&tsla).is_err());
    w.feed.mock_auths(&[MockAuth { address: &w.admin, invoke: &invoke }]).add_ticker(&tsla);

    w.env.mock_all_auths();
    assert!(w.feed.try_add_ticker(&tsla).is_err()); // listed already
    // no two reporters share a key or a name
    assert!(w.feed.try_replace_reporter(&GATE, &bybit, &public(&w.env, &w.keys[0])).is_err());
    assert!(w.feed.try_replace_reporter(&GATE, &KRAKEN, &k).is_err());
    assert!(w.feed.try_replace_reporter(&symbol_short!("OKX"), &bybit, &k).is_err());
    w.feed.replace_reporter(&GATE, &bybit, &k);
    w.env.set_auths(&[]);

    w.env.ledger().set_timestamp(T0 + 9);
    let p = [(SPY, 732 * USD), (tsla.clone(), 394 * USD)];
    assert_eq!(w.send(&[w.rep(0, T0 + 3, &p), w.rep(1, T0 + 3, &p)]), Err(Some(Error::UnknownReporter)));
    w.send(&[w.rep(0, T0 + 3, &p), w.signed(bybit, &new, T0 + 3, &p)]).unwrap();
    assert_eq!(w.last(tsla).unwrap().price, 394 * USD);
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn needs_three_reporters() {
    let env = Env::default();
    let two = vec![&env, (KRAKEN, public(&env, &key(1))), (GATE, public(&env, &key(2)))];
    env.register(StockFeed, (Address::generate(&env), two, vec![&env, SPY]));
}

#[test]
#[should_panic(expected = "Error(Contract, #2)")]
fn needs_three_different_keys() {
    let env = Env::default();
    let k = public(&env, &key(1));
    let three = vec![&env, (KRAKEN, k.clone()), (GATE, public(&env, &key(2))), (RAYDIUM, k)];
    env.register(StockFeed, (Address::generate(&env), three, vec![&env, SPY]));
}

// ------------------------------------------------------------------ with Mochlos' own contracts

fn notes(w: &W) -> (NotesClient<'static>, Address) {
    w.env.mock_all_auths();
    let usdc = w.env.register_stellar_asset_contract_v2(w.admin.clone()).address();
    let id = w.env.register(
        Notes,
        (Config {
            admin: w.admin.clone(),
            usdc: usdc.clone(),
            margin_bps: 1_000,
            max_age: 900,
            min_tenor: 600,
            max_tenor: 60 * 86_400,
            max_leverage: 50_000_000,
        }, 1u64),
    );
    let c = NotesClient::new(&w.env, &id);
    c.set_market(&Market { id: SPY, feed: w.id.clone(), ticker: SPY, vol_floor_bps: 1_000, enabled: true });
    let (lp, buyer) = (Address::generate(&w.env), Address::generate(&w.env));
    let mint = StellarAssetClient::new(&w.env, &usdc);
    mint.mint(&lp, &100_000_000_000);
    mint.mint(&buyer, &10_000_000_000);
    c.deposit(&lp, &100_000_000_000);
    (c, buyer)
}

#[test]
fn the_notes_quote_sell_and_settle_on_this_feed() {
    let w = world();
    // 20 slots that go up and down by 0.1%
    for i in 0..20u64 {
        w.all_say(T0 + i * 300, if i % 2 == 0 { 732 * USD } else { 732 * USD * 1001 / 1000 });
    }
    let (n, buyer) = notes(&w);
    let q = n.quote(&SPY, &true, &30_000_000, &1_000, &1_000_000_000, &3_600);
    assert_eq!(q.history_points, 20);
    assert_eq!(q.spot, 732 * USD * 1001 / 1000);
    assert_eq!(q.spot_time, T0 + 19 * 300);
    // ln(1.001) per 300 s is 0.0009995 x sqrt(105,120) = 32.4% a year
    assert!((3_230..=3_250).contains(&q.realised_vol_bps), "{}", q.realised_vol_bps);
    assert_eq!(q.vol_bps, q.realised_vol_bps);

    let id = n.buy(&buyer, &SPY, &true, &30_000_000, &1_000, &1_000_000_000, &3_600, &q.premium);
    let note = n.note(&id);
    let slot = note.expiry.div_ceil(300) * 300;
    let mut t = T0 + 20 * 300;
    while t <= slot {
        w.all_say(t, if t == slot { note.strike * 102 / 100 } else { note.strike });
        t += 300;
    }
    // a later rise doesn't count
    w.all_say(t, note.strike * 109 / 100);
    let paid = n.settle(&id);
    // 100 x 3 x 2%
    assert!((paid - 60_000_000).abs() <= 10, "{paid}");
    assert_eq!(n.note(&id).settle_price, note.strike * 102 / 100);
}

#[test]
fn the_notes_refuse_an_old_price_and_wait_for_one_after_expiry() {
    let w = world();
    w.all_say(T0, 732 * USD);
    let (n, buyer) = notes(&w);
    let id = n.buy(&buyer, &SPY, &false, &30_000_000, &1_000, &1_000_000_000, &600, &1_000_000_000);
    // both exchanges we need are gone for half an hour
    w.env.ledger().set_timestamp(T0 + 2_000);
    assert!(n.try_quote(&SPY, &true, &30_000_000, &1_000, &1_000_000_000, &3_600).is_err());
    assert!(n.try_settle(&id).is_err());
    w.all_say(T0 + 2_100, 725 * USD);
    assert!(n.settle(&id) > 0);
    assert_eq!(n.note(&id).settle_price, 725 * USD);
}

#[test]
fn the_adapter_hands_it_to_blend_and_the_funds() {
    let w = world();
    w.all_say(T0, 732 * USD);
    let token = Address::generate(&w.env);
    let src = Source { token: token.clone(), feed: w.id.clone(), symbol: SPY };
    let a = OracleAdapterClient::new(&w.env, &w.env.register(OracleAdapter, (vec![&w.env, src],)));
    let t = Asset::Stellar(token);
    let want = Some(PriceData { price: 732 * USD, timestamp: T0 });
    assert_eq!((a.lastprice(&t), a.price(&t, &T0)), (want.clone(), want));
    assert_eq!(a.prices(&t, &20).unwrap().len(), 1);
}

// ------------------------------------------------------------------ properties of the rule

/// The rule once more, written the slow way.
fn by_the_book(p: &[i128]) -> Option<i128> {
    let mut count: std::vec::Vec<i128> = std::vec::Vec::new();
    for (i, a) in p.iter().enumerate() {
        if p.iter().enumerate().any(|(j, b)| i != j && close(*a, *b)) {
            count.push(*a);
        }
    }
    count.sort();
    match count.len() {
        2 => Some((count[0] + count[1]) / 2),
        3 => Some(count[1]),
        _ => None,
    }
}

#[test]
fn property_the_median_whatever_the_order() {
    let mut r = StdRng::seed_from_u64(20_261_223);
    let (mut none, mut two, mut three) = (0, 0, 0);
    for _ in 0..200_000 {
        let base = r.gen_range(1..=MAX_PRICE);
        let n = r.gen_range(0..=3);
        // up to 3% apart, so that every branch is met
        let p: std::vec::Vec<i128> = (0..n).map(|_| (base - base / 100_000 * r.gen_range(0..3_000)).max(1)).collect();
        let got = agree(&mut p.clone());
        assert_eq!(got.map(|a| a.price), by_the_book(&p), "{p:?}");
        let mut turned = p.clone();
        turned.reverse();
        if n == 3 {
            turned.swap(0, 1);
        }
        assert_eq!(agree(&mut turned), got);
        let Some(a) = got else {
            none += 1;
            continue;
        };
        assert!(*p.iter().min().unwrap() <= a.price && a.price <= *p.iter().max().unwrap());
        // what is stored is within 1% of at least two of the reports
        assert!(p.iter().filter(|x| close(**x, a.price)).count() >= 2);
        let pairs = n == 3 && close(p[0], p[1]) && close(p[1], p[2]) && close(p[0], p[2]);
        assert_eq!(a.all, pairs);
        if a.all { three += 1 } else { two += 1 }
    }
    assert!(none > 10_000 && two > 10_000 && three > 10_000, "{none} {two} {three}");
}

#[test]
fn property_one_liar_moves_the_price_by_half_a_percent_at_most() {
    let mut r = StdRng::seed_from_u64(7);
    let mut stored = 0;
    for _ in 0..200_000 {
        // two honest exchanges up to 1% apart, and a third that says whatever it likes near them or far away
        let low = r.gen_range(1_000_000..=MAX_PRICE / 4);
        let high = low + low / 10_000 * r.gen_range(0..=100);
        let lie = if r.gen() { low / 1_000 * r.gen_range(950..=1_060) } else { r.gen_range(1..=MAX_PRICE) };
        let got = agree(&mut [low, lie, high]).expect("the honest two agree").price;
        assert!(low <= got && got <= high, "{low} {lie} {high} -> {got}");
        // with one honest exchange away
        if let Some(a) = agree(&mut [low, lie]) {
            assert!((a.price - low).abs() * 1_000 <= low * 5 + 1_000, "{low} {lie} -> {}", a.price);
            stored += 1;
        }
    }
    assert!(stored > 10_000);
}

#[test]
fn property_one_percent_is_symmetric_and_exact() {
    assert!(close(100, 101) && close(101, 100) && !close(1_000, 1_011) && close(5, 5));
    assert!(!jumps(100, 115) && !jumps(100, 85) && jumps(1_000, 1_151) && jumps(1_000, 849));
    let mut r = StdRng::seed_from_u64(1);
    for _ in 0..100_000 {
        let (a, b) = (r.gen_range(1..=MAX_PRICE), r.gen_range(1..=MAX_PRICE));
        assert_eq!(close(a, b), close(b, a));
        let edge = a + a / 100;
        assert!(close(a, edge) && !close(a, edge + 1));
    }
}

// ------------------------------------------------------------------ what the reporter package relies on

/// The same bytes and signature are checked in packages/reporter/test/unit/sign.test.ts.
#[test]
fn the_signed_message_is_the_one_the_reporter_signs() {
    let w = world();
    let id = Address::from_str(&w.env, "CCK4ZISNVQWY66RZDG7PBHBWIHHNXGV7O4JGFLPK4AOVNL2PNJRHSRH7");
    let three = vec![
        &w.env,
        (KRAKEN, public(&w.env, &w.keys[0])),
        (GATE, public(&w.env, &w.keys[1])),
        (RAYDIUM, public(&w.env, &w.keys[2])),
    ];
    w.env.register_at(&id, StockFeed, (w.admin.clone(), three, vec![&w.env, SPY, QQQ]));
    // sha256("Test SDF Network ; September 2015")
    let net = w.env.crypto().sha256(&Bytes::from_slice(&w.env, b"Test SDF Network ; September 2015")).to_array();
    w.env.ledger().with_mut(|l| l.network_id = net);
    let prices = w.map(&[(SPY, 73_200_000_000_000_000), (QQQ, 67_429_000_000_000_000)]);
    let msg: std::vec::Vec<u8> = StockFeedClient::new(&w.env, &id).message(&1_798_050_303, &prices).iter().collect();
    let hex = |b: &[u8]| b.iter().map(|x| std::format!("{x:02x}")).collect::<std::string::String>();
    std::println!("message {}\nsignature {}", hex(&msg), hex(&w.keys[0].sign(&msg).to_bytes()));
    assert_eq!(hex(&msg), include_str!("message.hex").trim());
}

/// What a round costs. Run with --nocapture to see it.
#[test]
fn a_round_of_six_is_cheap() {
    let w = world();
    w.env.mock_all_auths();
    let six = [SPY, QQQ, symbol_short!("NVDA"), symbol_short!("AAPL"), symbol_short!("TSLA"), symbol_short!("GLD")];
    for t in &six[2..] {
        w.feed.add_ticker(t);
    }
    w.env.set_auths(&[]);
    let p = six.map(|s| (s, 732 * USD));
    for i in 0..30u64 {
        let slot = T0 + i * 300;
        w.env.ledger().set_timestamp(slot + 5);
        w.feed.submit(&Vec::from_array(&w.env, [0, 1, 2].map(|i| w.rep(i, slot + 2, &p))));
    }
    let r = w.env.cost_estimate().resources();
    std::println!("{r:?}\n{:?}", w.env.cost_estimate().fee());
    assert!(r.instructions < 20_000_000, "{}", r.instructions);
    assert!(r.write_entries <= 8, "{}", r.write_entries);
}
