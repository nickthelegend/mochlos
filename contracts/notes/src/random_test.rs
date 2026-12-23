//! Random runs with four writers, four owners (one of them a writer too), frozen accounts and a feed that falls silent.
//! Beside the contract runs a second, simpler bookkeeping, and after every step the two have to agree.
extern crate std;
use super::owed_test::*;
use super::*;
use soroban_sdk::{symbol_short, testutils::Address as _};
use std::vec::Vec as List;

const DAY: u64 = 86_400;
const OLD: Symbol = symbol_short!("OLD");

/// What a writer put in and took out, and what is theirs now: their deposits, plus their part of every premium earned while they
/// were in, minus their part of every payout.
struct Writer {
    who: Address,
    put: i128,
    got: i128,
    theirs: f64,
}

#[derive(Default, Debug)]
struct Seen {
    settled: u32,
    refunded: u32,
    owed: u32,
    claims: u32,
    deposits: u32,
    withdrawals: u32,
    locked: u32,
    refused: u32,
}

/// Rounding: a stroop or two for every step and every share.
const NEAR: f64 = 5_000.0;

struct Books {
    writers: List<Writer>,
    open: List<Note>,
    owed: [i128; 4],
    premiums: i128,
    payouts: i128,
}

impl Books {
    fn unearned(&self, now: u64) -> f64 {
        self.open
            .iter()
            .map(|n| n.premium as f64 * n.expiry.saturating_sub(now) as f64 / (n.expiry - n.opened) as f64)
            .sum()
    }
    /// All that is the writers', by the rule: in, minus out, plus earned premiums, minus payouts.
    fn earned(&self, now: u64) -> f64 {
        let put: i128 = self.writers.iter().map(|w| w.put - w.got).sum();
        (put + self.premiums - self.payouts) as f64 - self.unearned(now)
    }
    /// Since the last look everybody's part grew or shrank by the same share.
    fn split(&mut self, now: u64) {
        let (all, before) = (self.earned(now), self.writers.iter().map(|w| w.theirs).sum::<f64>());
        if before > 0.5 {
            self.writers.iter_mut().for_each(|w| w.theirs *= all / before);
        }
    }
}

fn check(w: &W, b: &mut Books, owners: &[Address], now: u64) {
    b.split(now);
    let v = w.notes.vault();
    let owed: i128 = b.owed.iter().sum();
    assert_eq!(w.in_contract(), v.assets + owed);
    assert_eq!(w.notes.owed_total(), owed);
    for (o, x) in owners.iter().zip(b.owed) {
        assert_eq!(w.notes.owed(o), x);
    }
    assert_eq!(v.locked, b.open.iter().map(|n| n.max_payout).sum::<i128>());
    assert_eq!(v.open_notes as usize, b.open.len());
    assert_eq!((v.free, v.free >= 0), (v.assets - v.locked, true));
    assert_eq!((v.premiums, v.payouts), (b.premiums, b.payouts));
    assert_eq!(v.assets, b.writers.iter().map(|w| w.put - w.got).sum::<i128>() + b.premiums - b.payouts);
    assert!((v.unearned as f64 - b.unearned(now)).abs() <= b.open.len() as f64 + 1.0);
    assert!(v.unearned <= v.locked && v.assets >= v.unearned);
    assert_eq!(v.shares, b.writers.iter().map(|x| w.notes.lp_shares(&x.who)).sum::<i128>());
    if v.shares > 0 {
        assert_eq!(v.share_price, (v.assets - v.unearned) * U / v.shares);
        for x in &b.writers {
            let worth = w.notes.lp_shares(&x.who) as f64 * (v.assets - v.unearned) as f64 / v.shares as f64;
            assert!((worth - x.theirs).abs() < NEAR, "worth {worth}, theirs {}", x.theirs);
        }
    }
}

fn run(seed: u64, seen: &mut Seen) {
    let mut r = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15);
    let mut rnd = |n: u64| {
        r ^= r << 13;
        r ^= r >> 7;
        r ^= r << 17;
        r % n
    };
    let w = world();
    w.feed.set_at(&OLD, &XAU, &T0);
    w.notes.set_market(&Market { id: OLD, feed: w.feed.address.clone(), ticker: OLD, vol_floor_bps: 3_000, enabled: true });
    let owners: List<Address> = (1..=4).map(|n| w.owner(n)).collect();
    for o in &owners {
        w.mint(o, 2_900 * U);
    }
    let mut b = Books { writers: List::new(), open: List::new(), owed: [0; 4], premiums: 0, payouts: 0 };
    for who in [w.lp.clone(), Address::generate(&w.env), Address::generate(&w.env), owners[0].clone()] {
        w.mint(&who, 3_000 * U);
        b.writers.push(Writer { who, put: 0, got: 0, theirs: 0.0 });
    }
    b.writers[0].put = 1_000 * U;
    b.writers[0].theirs = 1_000.0 * U as f64;
    let mut frozen = [false; 4];
    let (mut now, mut price) = (T0, XAU);
    // the newest record of each feed
    let (mut last_old, mut silent) = (T0, false);

    for step in 0..=150 {
        let i = rnd(4) as usize;
        let what = if step == 150 { 6 } else { rnd(17) };
        match what {
            0..=2 => {
                let before = w.usdc.balance(&owners[i]);
                let (up, notional) = (rnd(2) == 0, (rnd(500) + 10) as i128 * U);
                let (market, tenor) = (if rnd(3) == 0 { OLD } else { G }, 600 + rnd(7_000));
                match w.notes.try_buy(&owners[i], &market, &up, &30_000_000, &1_000, &notional, &tenor, &(1_000 * U)) {
                    Ok(id) => {
                        let n = w.notes.note(&id.unwrap());
                        assert_eq!(before - w.usdc.balance(&owners[i]), n.premium);
                        b.premiums += n.premium;
                        b.open.push(n);
                    }
                    Err(_) => seen.refused += 1,
                }
            }
            // time passes: minutes, or more than a week. Then everything that can end does, with some left for later.
            3..=6 => {
                now += if step == 150 { 8 * DAY } else if what == 6 { 7 * DAY + rnd(9_000) } else { rnd(1_200) + 1 };
                price = price * (9_600 + rnd(801) as i128) / 10_000;
                w.at(now, price);
                let last = now / 300 * 300;
                if step == 150 {
                    // the end: a silent feed stays silent, and nobody is frozen any more
                    for (k, o) in owners.iter().enumerate() {
                        w.sac().set_authorized(o, &true);
                        frozen[k] = false;
                    }
                } else if rnd(4) == 0 {
                    silent = !silent;
                }
                if !silent {
                    w.feed.set_at(&OLD, &price, &last);
                    last_old = last;
                }
                for n in std::mem::take(&mut b.open) {
                    let k = owners.iter().position(|o| *o == n.owner).unwrap();
                    let has_price = (if n.market == OLD { last_old } else { last }) >= n.expiry;
                    let before = w.usdc.balance(&n.owner);
                    let refund = w.notes.try_refund(&n.id);
                    let week = now >= n.expiry + 7 * DAY;
                    assert_eq!(refund.is_ok(), week && !has_price);
                    let got = if let Ok(usdc) = refund {
                        assert_eq!(usdc.unwrap(), n.premium);
                        b.premiums -= n.premium;
                        seen.refunded += 1;
                        n.premium
                    } else if step < 150 && rnd(4) == 0 {
                        b.open.push(n);
                        continue;
                    } else if let Ok(usdc) = w.notes.try_settle(&n.id) {
                        assert!(has_price);
                        let usdc = usdc.unwrap();
                        assert!(usdc <= n.max_payout);
                        b.payouts += usdc;
                        seen.settled += 1;
                        usdc
                    } else {
                        assert!(!has_price);
                        b.open.push(n);
                        continue;
                    };
                    let arrived = w.usdc.balance(&n.owner) - before;
                    if frozen[k] && got > 0 {
                        assert_eq!(arrived, 0);
                        b.owed[k] += got;
                        seen.owed += 1;
                    } else {
                        assert_eq!(arrived, got);
                    }
                }
            }
            7 | 8 => {
                frozen[i] = !frozen[i];
                w.sac().set_authorized(&owners[i], &!frozen[i]);
            }
            9 | 10 => {
                let before = (w.usdc.balance(&owners[i]), w.notes.vault());
                match w.notes.try_claim(&owners[i]) {
                    Ok(usdc) => {
                        assert_eq!(usdc.unwrap(), b.owed[i]);
                        assert!(b.owed[i] > 0 && !frozen[i]);
                        assert_eq!(w.usdc.balance(&owners[i]) - before.0, b.owed[i]);
                        b.owed[i] = 0;
                        seen.claims += 1;
                    }
                    Err(_) => assert!(b.owed[i] == 0 || frozen[i]),
                }
                assert_eq!(w.notes.vault(), before.1);
            }
            11..=13 => {
                b.split(now);
                let (who, had) = (b.writers[i].who.clone(), w.usdc.balance(&b.writers[i].who));
                let usdc = ((rnd(400) + 1) as i128 * U + rnd(1_000) as i128).min(had);
                let (v, icy) = (w.notes.vault(), i == 3 && frozen[0]);
                if let Ok(shares) = w.notes.try_deposit(&who, &usdc) {
                    assert!(shares.unwrap() > 0);
                    assert_eq!(had - w.usdc.balance(&who), usdc);
                    let x = &mut b.writers[i];
                    x.put += usdc;
                    // nobody was in: whoever comes first takes over what there is
                    x.theirs = if v.shares == 0 { 0.0 } else { x.theirs } + usdc as f64;
                    if v.shares == 0 {
                        x.theirs += (v.assets - v.unearned) as f64;
                    }
                    seen.deposits += 1;
                } else {
                    assert_eq!(w.usdc.balance(&who), had, "refused, and still theirs");
                    let earned = v.assets - v.unearned;
                    assert!(icy || usdc == 0 || (v.shares > 0 && usdc * v.shares < earned.max(1)), "refused for nothing");
                }
            }
            _ => {
                b.split(now);
                let who = b.writers[i].who.clone();
                let (had, have, free) = (w.usdc.balance(&who), w.notes.lp_shares(&who), w.notes.vault().free);
                let shares = if rnd(3) == 0 { have } else { have * (rnd(100) + 1) as i128 / 100 };
                let fair = b.writers[i].theirs * shares as f64 / have.max(1) as f64;
                if let Ok(usdc) = w.notes.try_withdraw(&who, &shares) {
                    let usdc = usdc.unwrap();
                    assert_eq!(w.usdc.balance(&who) - had, usdc);
                    assert!(usdc <= free);
                    assert!((usdc as f64 - fair).abs() < NEAR, "got {usdc}, theirs {fair}");
                    let x = &mut b.writers[i];
                    x.got += usdc;
                    x.theirs = if shares == have { 0.0 } else { x.theirs - usdc as f64 };
                    seen.withdrawals += 1;
                } else {
                    let icy = i == 3 && frozen[0];
                    assert!(icy || shares == 0 || fair + NEAR > free as f64, "refused for nothing");
                    seen.locked += (shares > 0 && !icy) as u32;
                }
            }
        }
        check(&w, &mut b, &owners, now);
    }
    // everybody gets what is theirs, and the contract is empty
    assert!(b.open.is_empty(), "nothing can stay open for ever");
    for (o, owed) in owners.iter().zip(b.owed) {
        if owed > 0 {
            assert_eq!(w.notes.claim(o), owed);
        }
    }
    w.notes.deposit(&w.lp, &U);
    for x in &b.writers {
        let shares = w.notes.lp_shares(&x.who);
        if shares > 0 {
            w.notes.withdraw(&x.who, &shares);
        }
    }
    assert_eq!((w.in_contract(), w.notes.owed_total(), w.notes.vault().shares), (0, 0, 0));
}

#[test]
fn nobody_gets_more_than_their_part_in_any_order() {
    let mut seen = Seen::default();
    for seed in 1..=24 {
        run(seed, &mut seen);
    }
    std::println!("{seen:?}");
    assert!(seen.settled > 150 && seen.refunded > 15 && seen.owed > 25 && seen.claims > 15, "the runs hardly met what they are for");
    assert!(seen.deposits > 200 && seen.withdrawals > 200 && seen.locked > 3);
}
