//! A winner who can't receive USDC must not hold the vault's money.
//!
//! The owners here are Stellar accounts with real trustlines on the host's own Stellar asset contract, the same code USDC
//! runs on. Closing a trustline takes the entry out of the ledger, as `change_trust` with limit 0 does.
extern crate std;
use super::*;
use mochlos_common::testfeed::{TestFeed, TestFeedClient};
use soroban_sdk::{
    symbol_short,
    testutils::{storage::Persistent as _, Address as _, Events as _, IssuerFlags, Ledger},
    token::StellarAssetClient,
    xdr::{self, ScAddress},
    Event as _, TryFromVal,
};
use std::{rc::Rc, vec::Vec as List};

const T0: u64 = 1_800_000_000;
const XAU: i128 = 367_068_443_952_966_081;
const U: i128 = 10_000_000;
const G: Symbol = symbol_short!("GOLD");

fn err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

struct W {
    env: Env,
    notes: NotesClient<'static>,
    feed: TestFeedClient<'static>,
    usdc: TokenClient<'static>,
    lp: Address,
}

fn world() -> W {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().set_timestamp(T0);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let feed_id = env.register(TestFeed, ());
    let feed = TestFeedClient::new(&env, &feed_id);
    for i in (0..21u64).rev() {
        feed.set_at(&symbol_short!("XAU"), &XAU, &(T0 - i * 300));
    }
    let id = env.register(Notes, (config(&admin, &sac.address()), 1_001u64));
    let notes = NotesClient::new(&env, &id);
    notes.set_market(&Market { id: G, feed: feed_id, ticker: symbol_short!("XAU"), vol_floor_bps: 1_500, enabled: true });
    let usdc = TokenClient::new(&env, &sac.address());
    let lp = Address::generate(&env);
    let w = W { env, notes, feed, usdc, lp };
    w.mint(&w.lp, 1_000 * U);
    w.notes.deposit(&w.lp, &(1_000 * U));
    w
}

fn config(admin: &Address, usdc: &Address) -> Config {
    Config {
        admin: admin.clone(),
        usdc: usdc.clone(),
        margin_bps: 1_000,
        max_age: 900,
        min_tenor: 600,
        max_tenor: 60 * 86_400,
        max_leverage: 50_000_000,
    }
}

fn account(n: u8) -> xdr::AccountId {
    xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256([n; 32])))
}

/// The same address in another test ledger.
fn moved(to: &Env, a: &Address) -> Address {
    Address::try_from_val(to, &ScAddress::from(a)).unwrap()
}

impl W {
    fn sac(&self) -> StellarAssetClient<'static> {
        StellarAssetClient::new(&self.env, &self.usdc.address)
    }

    fn mint(&self, to: &Address, usdc: i128) {
        self.sac().mint(to, &usdc);
    }

    /// A Stellar account with a trustline and 100 USDC.
    fn owner(&self, n: u8) -> Address {
        let id = account(n);
        let key = Rc::new(xdr::LedgerKey::Account(xdr::LedgerKeyAccount { account_id: id.clone() }));
        let entry = xdr::LedgerEntry {
            data: xdr::LedgerEntryData::Account(xdr::AccountEntry {
                account_id: id.clone(),
                balance: 1_000_000_000,
                flags: 0,
                home_domain: Default::default(),
                inflation_dest: None,
                num_sub_entries: 0,
                seq_num: xdr::SequenceNumber(0),
                thresholds: xdr::Thresholds([1; 4]),
                signers: Default::default(),
                ext: xdr::AccountEntryExt::V0,
            }),
            last_modified_ledger_seq: 0,
            ext: xdr::LedgerEntryExt::V0,
        };
        self.env.host().add_ledger_entry(&key, &Rc::new(entry), None).unwrap();
        let a = Address::try_from_val(&self.env, &ScAddress::Account(id)).unwrap();
        self.sac().trust(&a);
        self.mint(&a, 100 * U);
        a
    }

    /// The account sends its USDC away and closes its trustline: the same ledger without that entry.
    fn close_trustline(self, who: &Address) -> (W, Address) {
        self.usdc.transfer(who, &self.lp, &self.usdc.balance(who));
        let ScAddress::Account(id) = ScAddress::from(who) else { panic!("not an account") };
        let mut ledger = self.env.to_ledger_snapshot();
        let before = ledger.ledger_entries.len();
        ledger.ledger_entries.retain(|(k, _)| !matches!(&**k, xdr::LedgerKey::Trustline(t) if t.account_id == id));
        assert_eq!(ledger.ledger_entries.len(), before - 1);
        let env = Env::from_ledger_snapshot(ledger);
        env.mock_all_auths();
        env.cost_estimate().budget().reset_unlimited();
        let [notes, feed, usdc, lp, who] =
            [&self.notes.address, &self.feed.address, &self.usdc.address, &self.lp, who].map(|a| moved(&env, a));
        // the contracts run natively in a test, so the new ledger has to be told their code; their storage stays
        with_storage_kept(&env, &feed, || {
            env.register_at(&feed, TestFeed, ());
        });
        with_storage_kept(&env, &notes, || {
            env.register_at(&notes, Notes, (config(&lp, &usdc), 1u64));
        });
        let w = W {
            notes: NotesClient::new(&env, &notes),
            feed: TestFeedClient::new(&env, &feed),
            usdc: TokenClient::new(&env, &usdc),
            lp,
            env,
        };
        (w, who)
    }

    /// Up to +10% at 3x on `notional` USDC for an hour: pays 30% of it at most.
    fn buy(&self, who: &Address, notional: i128) -> Note {
        self.notes.note(&self.notes.buy(who, &G, &true, &30_000_000, &1_000, &(notional * U), &3_600, &(100 * U)))
    }

    fn at(&self, t: u64, price: i128) {
        self.env.ledger().set_timestamp(t);
        self.feed.set_at(&symbol_short!("XAU"), &price, &(t / 300 * 300));
    }

    fn in_contract(&self) -> i128 {
        self.usdc.balance(&self.notes.address)
    }
}

fn with_storage_kept(env: &Env, id: &Address, register: impl FnOnce()) {
    let key = Rc::new(xdr::LedgerKey::ContractData(xdr::LedgerKeyContractData {
        contract: ScAddress::from(id),
        key: xdr::ScVal::LedgerKeyContractInstance,
        durability: xdr::ContractDataDurability::Persistent,
    }));
    let read = || {
        let (entry, until) = env.host().get_ledger_entry(&key).unwrap().unwrap();
        let xdr::LedgerEntryData::ContractData(data) = entry.data.clone() else { panic!() };
        let xdr::ScVal::ContractInstance(instance) = data.val.clone() else { panic!() };
        ((*entry).clone(), data, instance, until)
    };
    let (_, _, kept, until) = read();
    register();
    let (mut entry, mut data, mut now, _) = read();
    now.storage = kept.storage;
    data.val = xdr::ScVal::ContractInstance(now);
    entry.data = xdr::LedgerEntryData::ContractData(data);
    env.host().add_ledger_entry(&key, &Rc::new(entry), until).unwrap();
}

/// The attack as it was: buy, win, close the trustline. `settle` failed with the asset contract's own error, and the
/// note's whole payout stayed locked for as long as its owner liked.
#[test]
fn a_closed_trustline_cannot_hold_the_vault() {
    let w = world();
    let attacker = w.owner(1);
    let n = w.buy(&attacker, 1_000);
    assert_eq!(n.max_payout, 300 * U);
    assert_eq!((n.id, w.notes.next_id()), (1_001, 1_002), "numbers start where the constructor says");
    w.at(n.expiry, XAU * 104 / 100); // +4%: wins 120 of the 300 locked
    let (w, attacker) = w.close_trustline(&attacker);
    // the true error of the asset contract: no trustline (#13)
    assert_eq!(
        w.usdc.try_transfer(&w.lp, &attacker, &1),
        Err(Ok(soroban_sdk::Error::from_contract_error(13)))
    );
    let had = w.in_contract();
    let show = |when: &str, v: &VaultState, owed: i128| {
        std::println!("{when}: holds {}, assets {}, locked {}, free {}, owed {owed}", w.in_contract(), v.assets, v.locked, v.free)
    };
    show("before settle", &w.notes.vault(), 0);

    let payout = w.notes.settle(&n.id);

    show("after settle ", &w.notes.vault(), w.notes.owed(&attacker));

    // a payout is rounded down by at most one part per billion of the 3,000 USDC exposure
    assert!((120 * U - 30..=120 * U).contains(&payout), "payout {payout}");
    let v = w.notes.vault();
    assert_eq!((v.locked, v.open_notes), (0, 0));
    assert!(w.notes.note(&n.id).settled);
    assert_eq!(w.in_contract(), had, "nothing left the contract");
    assert_eq!(v.assets, had - payout);
    assert_eq!(v.free, had - payout);
}

#[test]
fn a_claim_after_reopening_pays_exactly_once() {
    let w = world();
    let owner = w.owner(1);
    let n = w.buy(&owner, 1_000);
    w.at(n.expiry, XAU * 104 / 100);
    let (w, owner) = w.close_trustline(&owner);
    assert_eq!(w.notes.try_claim(&owner), Err(Ok(err(Error::NothingOwed))));
    let payout = w.notes.settle(&n.id);
    let id = &w.notes.address;
    assert_eq!(
        w.env.events().all().filter_by_contract(id),
        [
            NoteOwed { owner: owner.clone(), id: n.id, usdc: payout }.to_xdr(&w.env, id),
            NoteSettled { owner: owner.clone(), id: n.id, settle_price: XAU * 104 / 100, settle_time: n.expiry, payout }
                .to_xdr(&w.env, id),
        ]
    );
    assert_eq!((w.notes.owed(&owner), w.notes.owed_total()), (payout, payout));
    // still closed: refused, and nothing is forgotten
    let vault = w.notes.vault();
    assert_eq!(w.notes.try_claim(&owner), Err(Ok(err(Error::CannotReceive))));
    assert_eq!((w.notes.owed(&owner), w.notes.owed_total()), (payout, payout));
    assert_eq!(w.notes.try_settle(&n.id), Err(Ok(err(Error::Settled))));

    w.sac().trust(&owner);
    // anybody can send it on its way: no signature at all
    w.env.set_auths(&[]);
    assert_eq!(w.notes.claim(&owner), payout);
    assert_eq!(
        w.env.events().all().filter_by_contract(id),
        [OwedPaid { owner: owner.clone(), usdc: payout }.to_xdr(&w.env, id)]
    );
    assert_eq!(w.usdc.balance(&owner), payout);
    assert_eq!((w.notes.owed(&owner), w.notes.owed_total()), (0, 0));
    assert_eq!(w.notes.try_claim(&owner), Err(Ok(err(Error::NothingOwed))));
    assert_eq!(w.usdc.balance(&owner), payout);
    // the vault had let go of this money when the note settled, so the claim changes nothing in it
    assert_eq!(w.notes.vault(), vault);
    assert_eq!(w.in_contract(), vault.assets);
}

#[test]
fn two_owed_notes_of_one_owner_add_up() {
    let w = world();
    let (owner, other) = (w.owner(1), w.owner(2));
    let (a, b, c) = (w.buy(&owner, 500), w.buy(&owner, 200), w.buy(&other, 100));
    w.at(a.expiry, XAU * 102 / 100);
    let (w, owner) = w.close_trustline(&owner);
    let other = moved(&w.env, &other);
    let first = w.notes.settle(&a.id);
    let second = w.notes.settle(&b.id);
    let had = w.usdc.balance(&other);
    let third = w.notes.settle(&c.id);
    assert!(first > second && second > 0);
    assert_eq!(w.notes.owed(&owner), first + second);
    // somebody else's note is paid as always
    assert_eq!((w.notes.owed(&other), w.usdc.balance(&other) - had), (0, third));
    assert_eq!(w.notes.vault().payouts, first + second + third);
    w.sac().trust(&owner);
    assert_eq!(w.notes.claim(&owner), first + second);
    assert_eq!(w.usdc.balance(&owner), first + second);
    assert_eq!(w.notes.owed_total(), 0);
    assert_eq!(w.notes.vault().payouts, first + second + third, "counted once");
}

/// The other ways an account can't receive: frozen by the issuer, or a trustline that is full.
#[test]
fn a_frozen_or_full_trustline_is_owed_too() {
    let w = world();
    let (frozen, full) = (w.owner(1), w.owner(2));
    let (a, b) = (w.buy(&frozen, 100), w.buy(&full, 100));
    w.at(a.expiry, XAU * 105 / 100);
    let sac = w.sac();
    sac.set_authorized(&frozen, &false);
    w.mint(&full, i64::MAX as i128 - w.usdc.balance(&full));
    let (x, y) = (w.notes.settle(&a.id), w.notes.settle(&b.id));
    assert!(x > 0 && y > 0);
    assert_eq!((w.notes.owed(&frozen), w.notes.owed(&full)), (x, y));
    assert_eq!(w.notes.vault().locked, 0);
    sac.set_authorized(&frozen, &true);
    w.usdc.transfer(&full, &w.lp, &(1_000 * U));
    assert_eq!((w.notes.claim(&frozen), w.notes.claim(&full)), (x, y));
    assert_eq!(w.in_contract(), w.notes.vault().assets);
}

#[test]
fn writers_cannot_take_owed_money() {
    let w = world();
    let owner = w.owner(1);
    let n = w.buy(&owner, 1_000);
    w.at(n.expiry, XAU * 120 / 100);
    w.sac().set_authorized(&owner, &false);
    assert_eq!(w.notes.settle(&n.id), 300 * U);
    let v = w.notes.vault();
    assert_eq!(v.assets, 1_000 * U + n.premium - 300 * U);
    // a new writer buys in at the price without the owed money, and gets out what they put in
    let late = Address::generate(&w.env);
    w.mint(&late, 700 * U);
    let shares = w.notes.deposit(&late, &(700 * U));
    assert_eq!(shares, 700 * U * v.shares / v.assets);
    assert!((w.notes.withdraw(&late, &shares) - 700 * U).abs() <= 1);
    // the first writer leaves with everything there is, and exactly the owed money stays
    let out = w.notes.withdraw(&w.lp, &w.notes.lp_shares(&w.lp));
    assert!((out - v.assets).abs() <= 2);
    assert_eq!(w.in_contract(), 300 * U);
    assert_eq!(w.notes.vault().assets, 0);
    assert_eq!(w.notes.vault().free, 0);
    // and a premium of the next buyer doesn't hide it either
    w.sac().set_authorized(&owner, &true);
    assert_eq!(w.notes.claim(&owner), 300 * U);
    assert_eq!(w.in_contract(), 0);
}

#[test]
fn a_note_cannot_be_sold_on_owed_money() {
    let w = world();
    let (owner, next) = (w.owner(1), w.owner(2));
    let n = w.buy(&owner, 3_000); // locks 900 of the 1,000
    w.at(n.expiry, XAU * 120 / 100);
    w.sac().set_authorized(&owner, &false);
    assert_eq!(w.notes.settle(&n.id), 900 * U);
    let free = w.notes.vault().free;
    assert!(free < 300 * U && w.in_contract() > 1_000 * U);
    assert_eq!(
        w.notes.try_buy(&next, &G, &true, &30_000_000, &1_000, &(1_000 * U), &3_600, &(100 * U)),
        Err(Ok(err(Error::VaultFull)))
    );
}

#[test]
fn a_settle_that_can_pay_is_as_it_was() {
    let w = world();
    let owner = w.owner(1);
    let n = w.buy(&owner, 1_000);
    w.at(n.expiry, XAU * 104 / 100);
    let had = w.usdc.balance(&owner);
    let payout = w.notes.settle(&n.id);
    let id = &w.notes.address;
    assert_eq!(
        w.env.events().all().filter_by_contract(id),
        [NoteSettled { owner: owner.clone(), id: n.id, settle_price: XAU * 104 / 100, settle_time: n.expiry, payout }
            .to_xdr(&w.env, id)]
    );
    assert_eq!(w.usdc.balance(&owner) - had, payout);
    assert_eq!((w.notes.owed(&owner), w.notes.owed_total()), (0, 0));
    // a loss books nothing, also for somebody who couldn't receive
    let lost = w.buy(&owner, 1_000);
    w.at(lost.expiry, XAU * 90 / 100);
    w.sac().set_authorized(&owner, &false);
    assert_eq!(w.notes.settle(&lost.id), 0);
    assert_eq!(w.notes.try_claim(&owner), Err(Ok(err(Error::NothingOwed))));
}

/// Owed money outlives a quiet winter: the booking is paid ahead for 120 days, and is archived, not deleted, after that.
#[test]
fn a_booking_is_kept_for_120_days() {
    let w = world();
    w.env.ledger().with_mut(|l| l.max_entry_ttl = 3_110_400);
    let owner = w.owner(1);
    let n = w.buy(&owner, 100);
    w.at(n.expiry, XAU * 104 / 100);
    w.sac().set_authorized(&owner, &false);
    w.notes.settle(&n.id);
    let left = w.env.as_contract(&w.notes.address, || w.env.storage().persistent().get_ttl(&Key::Owed(owner.clone())));
    assert_eq!(left, 120 * 17_280);
}

/// 16 random runs of 150 steps: whatever happens in whatever order, every USDC in the contract is either the writers' or owed
/// to somebody, and never both.
#[test]
fn the_sums_stay_equal_in_a_random_run() {
    let (mut owed_settles, mut paid_settles, mut claims, mut refused) = (0, 0, 0, 0);
    for seed in 1..=16u64 {
        let mut r = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15);
        let mut rnd = |n: u64| {
            r ^= r << 13;
            r ^= r >> 7;
            r ^= r << 17;
            r % n
        };
        let w = world();
        let sac = w.sac();
        let owners: List<Address> = (1..=4).map(|n| w.owner(n)).collect();
        for o in &owners {
            w.mint(o, 900 * U);
        }
        let lps = [w.lp.clone(), Address::generate(&w.env)];
        w.mint(&lps[1], 2_000 * U);
        let mut frozen = [false; 4];
        let mut owed = [0i128; 4];
        let mut open: List<Note> = List::new();
        let (mut premiums, mut payouts) = (0i128, 0i128);
        // USDC the writers have put in, less what they took out
        let mut writers = 1_000 * U;
        // USDC that really reached owners
        let mut received = 0i128;
        let (mut now, mut price) = (T0, XAU);
        for _ in 0..150 {
            let i = rnd(4) as usize;
            match rnd(12) {
                0..=2 => {
                    let before = w.usdc.balance(&owners[i]);
                    let (up, notional) = (rnd(2) == 0, (rnd(500) + 10) as i128 * U);
                    let tenor = 600 + rnd(3_000);
                    match w.notes.try_buy(&owners[i], &G, &up, &30_000_000, &1_000, &notional, &tenor, &(1_000 * U)) {
                        Ok(id) => {
                            let n = w.notes.note(&id.unwrap());
                            assert_eq!(before - w.usdc.balance(&owners[i]), n.premium);
                            premiums += n.premium;
                            open.push(n);
                        }
                        Err(_) => refused += 1,
                    }
                }
                3..=5 => {
                    now += rnd(1_200) + 1;
                    price = price * (9_600 + rnd(801) as i128) / 10_000;
                    w.at(now, price);
                    let mut left = List::new();
                    for n in open.drain(..) {
                        let k = owners.iter().position(|o| *o == n.owner).unwrap();
                        let before = w.usdc.balance(&n.owner);
                        match w.notes.try_settle(&n.id) {
                            Ok(p) => {
                                let (p, got) = (p.unwrap(), w.usdc.balance(&n.owner) - before);
                                payouts += p;
                                if frozen[k] && p > 0 {
                                    assert_eq!(got, 0);
                                    owed[k] += p;
                                    owed_settles += 1;
                                } else {
                                    assert_eq!(got, p);
                                    received += p;
                                    paid_settles += 1;
                                }
                            }
                            Err(_) => {
                                assert!(now < n.expiry.div_ceil(300) * 300, "due, and not settled");
                                left.push(n);
                            }
                        }
                    }
                    open = left;
                }
                6 | 7 => {
                    frozen[i] = !frozen[i];
                    sac.set_authorized(&owners[i], &!frozen[i]);
                }
                8 | 9 => {
                    let before = (w.usdc.balance(&owners[i]), w.notes.vault());
                    match w.notes.try_claim(&owners[i]) {
                        Ok(p) => {
                            assert_eq!(p.unwrap(), owed[i]);
                            assert!(owed[i] > 0 && !frozen[i]);
                            assert_eq!(w.usdc.balance(&owners[i]) - before.0, owed[i]);
                            received += owed[i];
                            owed[i] = 0;
                            claims += 1;
                        }
                        Err(_) => assert!(owed[i] == 0 || frozen[i]),
                    }
                    assert_eq!(w.notes.vault(), before.1);
                }
                10 => {
                    let lp = &lps[rnd(2) as usize];
                    let usdc = ((rnd(200) + 1) as i128 * U).min(w.usdc.balance(lp));
                    if usdc > 0 {
                        w.notes.deposit(lp, &usdc);
                        writers += usdc;
                    }
                }
                _ => {
                    let lp = &lps[rnd(2) as usize];
                    let shares = w.notes.lp_shares(lp) * (rnd(100) + 1) as i128 / 100;
                    let free = w.notes.vault().free;
                    if let Ok(Ok(got)) = w.notes.try_withdraw(lp, &shares) {
                        assert!(got <= free);
                        writers -= got;
                    }
                }
            }
            let v = w.notes.vault();
            let all_owed: i128 = owed.iter().sum();
            assert_eq!(w.in_contract(), v.assets + all_owed);
            assert_eq!(w.in_contract(), writers + premiums - received);
            assert_eq!(w.notes.owed_total(), all_owed);
            for (o, x) in owners.iter().zip(owed) {
                assert_eq!(w.notes.owed(o), x);
            }
            assert_eq!(v.locked, open.iter().map(|n| n.max_payout).sum::<i128>());
            assert_eq!(v.free, v.assets - v.locked);
            assert!(v.free >= 0);
            assert_eq!(v.open_notes as usize, open.len());
            assert_eq!((v.premiums, v.payouts), (premiums, payouts));
        }
        // the end: everybody gets what is theirs, and the contract is empty
        now += 7_200;
        w.at(now, price);
        for n in &open {
            w.notes.settle(&n.id);
        }
        for o in &owners {
            sac.set_authorized(o, &true);
            if w.notes.owed(o) > 0 {
                w.notes.claim(o);
            }
        }
        for lp in &lps {
            let shares = w.notes.lp_shares(lp);
            if shares > 0 {
                w.notes.withdraw(lp, &shares);
            }
        }
        assert_eq!((w.in_contract(), w.notes.owed_total(), w.notes.vault().shares), (0, 0, 0));
    }
    std::println!("{paid_settles} paid, {owed_settles} owed, {claims} claims, {refused} sales refused");
    assert!(owed_settles > 30 && claims > 15 && paid_settles > 100, "the run hardly met what it is for");
}

/// The payout is computed from whatever the feed recorded. No number it can record may stop the note from settling.
#[test]
fn an_absurd_price_settles_too() {
    let w = world();
    let owner = w.owner(1);
    let up = w.buy(&owner, 100);
    let down = w.notes.note(&w.notes.buy(&owner, &G, &false, &30_000_000, &1_000, &(100 * U), &600, &(100 * U)));
    let late = w.notes.note(&w.notes.buy(&owner, &G, &false, &30_000_000, &1_000, &(100 * U), &3_600, &(100 * U)));
    w.at(down.expiry, 1);
    assert_eq!(w.notes.settle(&down.id), down.max_payout);
    w.at(up.expiry, i128::MAX);
    assert_eq!(w.notes.settle(&up.id), up.max_payout);
    assert_eq!(w.notes.settle(&late.id), 0);
}

/// A feed that never answers again holds its notes until the admin gives the market another one.
#[test]
fn a_dead_feed_needs_the_admin() {
    let w = world();
    let owner = w.owner(1);
    let n = w.buy(&owner, 100);
    w.env.ledger().set_timestamp(n.expiry + 90 * 86_400);
    assert_eq!(w.notes.try_settle(&n.id), Err(Ok(err(Error::PriceUnavailable))));
    assert_eq!(w.notes.vault().locked, n.max_payout);
    let id = w.env.register(TestFeed, ());
    TestFeedClient::new(&w.env, &id).set(&symbol_short!("XAU"), &(XAU * 104 / 100));
    w.notes.set_market(&Market { id: G, feed: id, ticker: symbol_short!("XAU"), vol_floor_bps: 1_500, enabled: false });
    assert!(w.notes.settle(&n.id) > 0);
    assert_eq!(w.notes.vault().locked, 0);
}

/// A 60-day note outlives the 31 days its storage is paid for. Archived isn't gone: the settling transaction restores it.
#[test]
fn a_60_day_note_settles_after_its_storage_ran_out() {
    let w = world();
    let owner = w.owner(1);
    let id = w.notes.buy(&owner, &G, &true, &30_000_000, &1_000, &(100 * U), &(60 * 86_400), &(100 * U));
    let n = w.notes.note(&id);
    w.env.ledger().with_mut(|l| l.sequence_number += 60 * 17_280);
    w.at(n.expiry, XAU * 104 / 100);
    assert!(w.notes.settle(&id) > 0);
}
