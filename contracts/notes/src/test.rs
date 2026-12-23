extern crate std;
use super::*;
use mochlos_common::testfeed::{TestFeed, TestFeedClient};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger},
    token::StellarAssetClient,
    Env,
};

const T0: u64 = 1_800_000_000;
const XAU: i128 = 367_068_443_952_966_081; // $3,670.68
const U: i128 = 10_000_000;

fn err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

struct W {
    env: Env,
    feed: TestFeedClient<'static>,
    notes: NotesClient<'static>,
    usdc: Address,
    lp: Address,
}

fn world() -> W {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().set_timestamp(T0);
    let admin = Address::generate(&env);
    let usdc = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let feed_id = env.register(TestFeed, ());
    let feed = TestFeedClient::new(&env, &feed_id);
    // flat gold history: realised vol 0, the 15% floor applies
    for i in (0..21u64).rev() {
        feed.set_at(&symbol_short!("XAU"), &XAU, &(T0 - i * 300));
    }
    let id = env.register(
        Notes,
        (Config {
            admin: admin.clone(),
            usdc: usdc.clone(),
            margin_bps: 1_000,
            max_age: 900,
            min_tenor: 600,
            max_tenor: 60 * 86_400,
            max_leverage: 50_000_000,
        }, 1u64),
    );
    let notes = NotesClient::new(&env, &id);
    notes.set_market(&Market {
        id: symbol_short!("GOLD"),
        feed: feed_id.clone(),
        ticker: symbol_short!("XAU"),
        vol_floor_bps: 1_500,
        enabled: true,
    });
    let lp = Address::generate(&env);
    StellarAssetClient::new(&env, &usdc).mint(&lp, &(10_000 * U));
    notes.deposit(&lp, &(10_000 * U));
    W { env, feed, notes, usdc, lp }
}

impl W {
    fn buyer(&self) -> Address {
        let b = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.usdc).mint(&b, &(1_000 * U));
        b
    }
    fn at(&self, t: u64, price: i128) {
        self.env.ledger().set_timestamp(t);
        self.feed.set_at(&symbol_short!("XAU"), &price, &(t / 300 * 300));
    }
    fn usdc_of(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usdc).balance(a)
    }
}

fn near(a: i128, b: i128, tol: i128) -> bool {
    (a - b).abs() <= tol
}

#[test]
fn quote_uses_the_vol_floor_on_a_flat_history() {
    let w = world();
    let q = w.notes.quote(&symbol_short!("GOLD"), &true, &30_000_000, &1_000, &(100 * U), &(30 * 86_400));
    assert_eq!(q.realised_vol_bps, 0);
    assert_eq!(q.vol_bps, 1_500);
    assert_eq!(q.history_points, 20);
    assert_eq!(q.max_payout, 30 * U); // 100 x 3 x 10%
    // Black-Scholes spread (r=0) for 15% vol, 30 d, +10% cap, x 300 of exposure:
    // 5.0832923 USDC (Python math.erf); +10% margin
    assert!(near(q.fair, 50_832_923, 2_000), "fair {}", q.fair);
    assert!(near(q.premium, q.fair * 11 / 10, 2), "premium {}", q.premium);
}

#[test]
fn realised_vol_from_the_feed_raises_the_premium() {
    let w = world();
    let flat = w.notes.quote(&symbol_short!("GOLD"), &true, &30_000_000, &1_000, &(100 * U), &(30 * 86_400));
    // a choppy hour: +/-1% every 5 minutes
    for i in (0..21u64).rev() {
        let p = if i % 2 == 0 { XAU } else { XAU * 101 / 100 };
        w.feed.set_at(&symbol_short!("XAU"), &p, &(T0 - i * 300));
    }
    let q = w.notes.quote(&symbol_short!("GOLD"), &true, &30_000_000, &1_000, &(100 * U), &(30 * 86_400));
    assert!(q.realised_vol_bps > 30_000, "vol {}", q.realised_vol_bps);
    assert_eq!(q.vol_bps, q.realised_vol_bps);
    // 322% vol vs the 15% floor; the +10% cap limits how far the price can run
    assert!(q.premium > flat.premium * 3 / 2, "flat {} choppy {}", flat.premium, q.premium);
    assert!(q.premium <= q.max_payout);
}

#[test]
fn buying_locks_the_full_max_payout() {
    let w = world();
    let b = w.buyer();
    let id = w.notes.buy(&b, &symbol_short!("GOLD"), &true, &30_000_000, &1_000, &(100 * U), &(30 * 86_400), &(10 * U));
    let n = w.notes.note(&id);
    let v = w.notes.vault();
    assert_eq!(v.locked, 30 * U);
    assert_eq!(v.assets, 10_000 * U + n.premium);
    assert_eq!(v.free, v.assets - 30 * U);
    assert_eq!(w.usdc_of(&b), 1_000 * U - n.premium);
    assert_eq!(n.strike, XAU);
    assert_eq!(w.notes.open_notes().len(), 1);
    assert_eq!(w.notes.notes_of(&b).get(0), Some(id));
}

#[test]
fn premium_guard_and_vault_capacity() {
    let w = world();
    let b = w.buyer();
    let g = symbol_short!("GOLD");
    assert_eq!(
        w.notes.try_buy(&b, &g, &true, &30_000_000, &1_000, &(100 * U), &(30 * 86_400), &U),
        Err(Ok(err(Error::PremiumTooHigh)))
    );
    // 20,000 x 5 x 100% = 100,000 > vault
    StellarAssetClient::new(&w.env, &w.usdc).mint(&b, &(100_000 * U));
    assert_eq!(
        w.notes.try_buy(&b, &g, &true, &50_000_000, &10_000, &(20_000 * U), &(30 * 86_400), &(100_000 * U)),
        Err(Ok(err(Error::VaultFull)))
    );
}

#[test]
fn settles_a_move_inside_the_cap() {
    let w = world();
    let b = w.buyer();
    let id = w.notes.buy(&b, &symbol_short!("GOLD"), &true, &30_000_000, &1_000, &(100 * U), &3_600, &(10 * U));
    assert_eq!(w.notes.try_settle(&id), Err(Ok(err(Error::NotExpired))));
    let n = w.notes.note(&id);
    w.at(n.expiry, XAU * 104 / 100); // +4% at expiry
    let before = w.usdc_of(&b);
    let paid = w.notes.settle(&id);
    // 100 x 3 x 4% = 12 USDC
    assert!(near(paid, 12 * U, 10), "paid {}", paid);
    assert_eq!(w.usdc_of(&b) - before, paid);
    assert_eq!(w.notes.vault().locked, 0);
    assert_eq!(w.notes.try_settle(&id), Err(Ok(err(Error::Settled))));
}

#[test]
fn a_big_move_pays_exactly_the_cap() {
    let w = world();
    let b = w.buyer();
    let id = w.notes.buy(&b, &symbol_short!("GOLD"), &true, &30_000_000, &1_000, &(100 * U), &3_600, &(10 * U));
    let n = w.notes.note(&id);
    w.at(n.expiry + 10, XAU * 130 / 100);
    assert_eq!(w.notes.settle(&id), 30 * U);
}

#[test]
fn a_loss_costs_only_the_premium_and_pays_the_writers() {
    let w = world();
    let b = w.buyer();
    let id = w.notes.buy(&b, &symbol_short!("GOLD"), &true, &30_000_000, &1_000, &(100 * U), &3_600, &(10 * U));
    let n = w.notes.note(&id);
    w.at(n.expiry, XAU * 80 / 100); // -20%: no liquidation, payout 0
    assert_eq!(w.notes.settle(&id), 0);
    assert_eq!(w.usdc_of(&b), 1_000 * U - n.premium);
    let v = w.notes.vault();
    assert_eq!(v.locked, 0);
    assert_eq!(v.assets, 10_000 * U + n.premium);
    assert!(v.share_price > U);
    // the LP can take everything out, premium included
    let out = w.notes.withdraw(&w.lp, &w.notes.lp_shares(&w.lp));
    assert_eq!(out, 10_000 * U + n.premium);
}

#[test]
fn down_notes_pay_on_a_drop() {
    let w = world();
    let b = w.buyer();
    let id = w.notes.buy(&b, &symbol_short!("GOLD"), &false, &20_000_000, &500, &(100 * U), &3_600, &(10 * U));
    let n = w.notes.note(&id);
    w.at(n.expiry, XAU * 97 / 100);
    assert!(near(w.notes.settle(&id), 6 * U, 10)); // 100 x 2 x 3%
}

#[test]
fn settlement_uses_the_recorded_expiry_slot_not_a_later_price() {
    let w = world();
    let b = w.buyer();
    let id = w.notes.buy(&b, &symbol_short!("GOLD"), &true, &30_000_000, &1_000, &(100 * U), &3_600, &(10 * U));
    let n = w.notes.note(&id);
    let slot = n.expiry.div_ceil(300) * 300;
    w.at(slot, XAU * 102 / 100); // +2% at the expiry slot
    w.at(slot + 900, XAU * 110 / 100); // later rally must not count
    assert!(near(w.notes.settle(&id), 6 * U, 10));
}

#[test]
fn stale_spot_refuses_a_sale() {
    let w = world();
    let b = w.buyer();
    w.env.ledger().set_timestamp(T0 + 901);
    assert_eq!(
        w.notes.try_buy(&b, &symbol_short!("GOLD"), &true, &30_000_000, &1_000, &(100 * U), &3_600, &(10 * U)),
        Err(Ok(err(Error::StaleOracle)))
    );
}

#[test]
fn locked_usdc_cannot_be_withdrawn() {
    let w = world();
    let b = w.buyer();
    StellarAssetClient::new(&w.env, &w.usdc).mint(&b, &(10_000 * U));
    // max payout 9,000 of the 10,000 vault
    w.notes.buy(&b, &symbol_short!("GOLD"), &true, &30_000_000, &10_000, &(3_000 * U), &3_600, &(10_000 * U));
    let all = w.notes.lp_shares(&w.lp);
    assert_eq!(w.notes.try_withdraw(&w.lp, &all), Err(Ok(err(Error::Locked))));
    assert!(w.notes.try_withdraw(&w.lp, &(all / 10)).is_ok());
}

#[test]
fn unlisted_markets_have_no_quote() {
    let w = world();
    assert_eq!(
        w.notes.try_quote(&symbol_short!("NDX"), &true, &30_000_000, &1_000, &(100 * U), &3_600),
        Err(Ok(err(Error::UnknownMarket)))
    );
}
