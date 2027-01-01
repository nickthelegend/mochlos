//! What is new in the second version: 50x, as many as 48 tickers, and five reporters of whom three read a ticker at the most.
//! With the real list of reporters beside it (contracts/reporters).
extern crate std;
use super::test::*;
use super::*;
use ed25519_dalek::{Signer, SigningKey};
use mochlos_reporters::Reporters;
use soroban_sdk::{symbol_short, BytesN};
use std::vec::Vec as List;

const FIVE: [Symbol; 5] = [symbol_short!("KRAKEN"), symbol_short!("GATE"), symbol_short!("HYPERLIQ"), symbol_short!("ASTER"), symbol_short!("RAYDIUM")];

/// A market like the ones on testnet: 50x, 25 bps, one basis point of spread.
fn fifty(ticker: Symbol) -> Market {
    Market { ticker, max_leverage: 5_000, tolerance_bps: 25, spread_bps: 1, largest_bps: 5_000, total_bps: 15_000, net_bps: 7_500, counted: 1_000_000 * U }
}

/// The same world as in the other tests, with SPY up to 50x.
fn steep() -> W {
    let w = world();
    w.t.set_market(&fifty(SPY));
    w
}

/// Another copy of the contract whose prices come from five reporters.
struct Five {
    w: W,
    t: TradeClient<'static>,
    keys: [SigningKey; 5],
}

fn five() -> Five {
    let w = world();
    let keys = [11u8, 12, 13, 14, 15].map(|n| SigningKey::from_bytes(&[n; 32]));
    let mut list = Vec::new(&w.env);
    for (name, k) in FIVE.iter().zip(&keys) {
        list.push_back((name.clone(), BytesN::from_array(&w.env, &k.verifying_key().to_bytes())));
    }
    let names = w.env.register(Reporters, (w.admin.clone(), list));
    let t = TradeClient::new(&w.env, &w.env.register(Trade, (w.admin.clone(), w.usdc.address.clone(), names)));
    t.set_market(&fifty(SPY));
    w.mint(&w.lp, 100_000 * U);
    t.ask_deposit(&w.lp, &SPY, &(100_000 * U), &0);
    Five { w, t, keys }
}

impl Five {
    /// A tick with what each of the five says, in order.
    fn tick(&self, at: u64, said: [&[(Symbol, i128)]; 5]) -> Tick {
        let mut reports = Vec::new(&self.w.env);
        for (i, prices) in said.into_iter().enumerate() {
            let prices = self.w.map(prices);
            let msg: List<u8> = self.t.message(&at, &prices).iter().collect();
            reports.push_back(Report { by: FIVE[i].clone(), prices, sig: BytesN::from_array(&self.w.env, &self.keys[i].sign(&msg).to_bytes()) });
        }
        Tick { at, reports }
    }
}

// ------------------------------------------------------------------ 50x

#[test]
fn fifty_times_the_stake() {
    for (long, price, moved) in [(true, 707, 1), (true, 693, -1), (false, 693, 1), (false, 707, -1)] {
        let w = world();
        w.t.set_market(&Market { spread_bps: 0, ..fifty(SPY) });
        let a = w.trader(100 * U);
        refused!(w.t.try_open(&a, &SPY, &long, &(100 * U), &5_001, &0, &false, &0, &0), Error::BadLeverage);
        let id = w.opened(&a, long, 100 * U, 5_000, 700 * D);
        let p = w.t.position(&id);
        // 0.05% of 5,000 is 2.50, and it can win five stakes: a move of 10%
        assert_eq!((p.size, p.stake, p.fees, p.max_win), (5_000 * U, 975 * U / 10, 25 * U / 10, 500 * U));
        let got = w.closed(id, price * D);
        let held = hold_fee(5_000 * U, w.t.position(&id).ended - p.opened);
        // 1% of 5,000 is half the stake
        assert_eq!(got, about(95 * U + moved * 50 * U - held, got), "{long} {price}");
    }
}

/// At 50x the line lies about 1.4% away, and a quarter of the stake comes back there.
#[test]
fn the_line_at_fifty_times_the_stake() {
    for long in [true, false] {
        let w = world();
        w.t.set_market(&Market { spread_bps: 0, ..fifty(SPY) });
        let a = w.trader(100 * U);
        let id = w.opened(&a, long, 100 * U, 5_000, 700 * D);
        let away = |bps: i128| 700 * D * (10_000 + if long { -bps } else { bps }) / 10_000;
        let (x, y) = w.next_two(away(139), away(139));
        refused!(w.t.try_liquidate(&id, &x, &y, &w.keeper), Error::NotReached);
        // one tick past it is not enough, whichever of the two it is
        let (x, y) = w.next_two(away(300), away(139));
        refused!(w.t.try_liquidate(&id, &x, &y, &w.keeper), Error::NotReached);
        let (x, y) = w.next_two(away(139), away(300));
        refused!(w.t.try_liquidate(&id, &x, &y, &w.keeper), Error::NotReached);
        let (x, y) = w.next_two(away(141), away(150));
        let got = w.t.liquidate(&id, &x, &y, &w.keeper);
        assert!(got > 24 * U && got < 25 * U, "{got}");
        w.check();
    }
}

/// The line leaves 0.5% of the size. A jump of less than 1.9% between two ticks still costs the pool nothing but what the trader
/// put up; one that is larger does, and the trader owes nothing.
#[test]
fn a_jump_past_the_line_at_fifty() {
    for (bps, left) in [(189, true), (195, false), (800, false)] {
        let w = world();
        w.t.set_market(&Market { spread_bps: 0, ..fifty(SPY) });
        let a = w.trader(100 * U);
        let id = w.opened(&a, true, 100 * U, 5_000, 700 * D);
        let before = w.t.pool(&SPY).usdc;
        let there = 700 * D * (10_000 - bps) / 10_000;
        let (x, y) = w.next_two(there, there);
        let got = w.t.liquidate(&id, &x, &y, &w.keeper);
        assert_eq!(got > 0, left, "{bps} {got}");
        assert_eq!(w.t.pool(&SPY).usdc - before, 975 * U / 10 - got - REWARD);
        w.check();
    }
}

/// The same person long and short at 50x over a jump of 8%, in a market with the limits of SPY on testnet: one side loses its
/// 2%, the other wins 8%. Whatever the limits let in is what the pool can lose.
#[test]
fn both_sides_at_fifty_over_a_jump() {
    let w = world();
    let a = w.trader(1_000 * U);
    w.t.set_market(&Market { spread_bps: 0, largest_bps: 500, total_bps: 1_000, net_bps: 500, ..fifty(SPY) });
    let (long, short) = (w.opened(&a, true, 10 * U, 5_000, 700 * D), w.opened(&a, false, 10 * U, 5_000, 700 * D));
    refused!(w.t.try_open(&a, &SPY, &true, &U, &5_000, &0, &false, &0, &0), Error::Full);
    let before = w.t.pool(&SPY).usdc;
    let (x, y) = w.next_two(644 * D, 644 * D);
    assert_eq!(w.t.liquidate(&long, &x, &y, &w.keeper), 0);
    w.closed(short, 644 * D);
    let lost = before - w.t.pool(&SPY).usdc;
    // 8% of 500 won, 9.75 lost on the other side: 30 of 10,000
    assert!(lost > 29 * U && lost < 31 * U, "{lost}");
    w.check();
}

/// A stake of one USDC at 50x and at 2x: the fee still covers what the caller gets, so nobody earns by filling their own orders.
#[test]
fn the_fee_covers_the_reward_at_the_smallest_stake() {
    let w = steep();
    let a = w.trader(10 * U);
    for leverage in [200, 400, 5_000] {
        let id = w.opened(&a, true, U, leverage, 700 * D);
        w.t.close(&id, &10_000);
        let (before, tip) = (w.usdc.balance(&a), w.usdc.balance(&w.keeper));
        let p = w.t.position(&id);
        w.fill(id, 700 * D);
        let q = w.t.position(&id);
        assert!(w.usdc.balance(&a) - before + w.usdc.balance(&w.keeper) - tip <= p.stake, "{leverage}");
        assert!(w.usdc.balance(&w.keeper) - tip <= q.fees - p.fees, "{leverage}");
    }
    w.check();
}

/// New positions lock three quarters of their own pool at the most, and what the other pool has locked doesn't matter.
#[test]
fn a_quarter_of_a_pool_is_never_locked() {
    let w = world();
    let a = w.trader(10_000 * U);
    for s in [SPY, NVDA] {
        w.t.set_market(&Market { spread_bps: 0, largest_bps: 20_000, net_bps: 20_000, total_bps: 50_000, ..fifty(s) });
    }
    // 800 at 20x could win 4,000 of SPY's 10,000. The same again would be 8,000
    w.opened(&a, true, 800 * U, 2_000, 700 * D);
    refused!(w.t.try_open(&a, &SPY, &false, &(800 * U), &2_000, &0, &false, &0, &0), Error::Full);
    // 700 could win 3,500, and that is still within 7,500
    w.opened(&a, false, 700 * U, 2_000, 700 * D);
    refused!(w.t.try_open(&a, &SPY, &false, &(10 * U), &2_000, &0, &false, &0, &0), Error::Full);
    // NVDA's pool has all of its own room, and no more than that
    refused!(w.t.try_open(&a, &NVDA, &true, &(1_501 * U), &1_000, &0, &false, &0, &0), Error::Full);
    w.t.open(&a, &NVDA, &true, &(1_500 * U), &1_000, &0, &false, &0, &0);
    w.check();
}

// ------------------------------------------------------------------ five reporters

#[test]
fn three_of_five_read_a_ticker_and_the_others_sign_what_they_read() {
    let f = five();
    f.t.set_market(&fifty(NVDA));
    let a = f.w.trader(100 * U);
    let (spy, nvda) = (|p: i128| (SPY, p * D / 10), |p: i128| (NVDA, p * D / 10));
    let id = f.t.open(&a, &SPY, &true, &(100 * U), &5_000, &0, &false, &0, &0);
    f.w.at(T0 + 12);
    // Hyperliquid and Raydium don't read SPY. What they say about NVDA is no price of SPY
    let t = f.tick(T0 + 10, [&[spy(7_001), nvda(1_800)], &[spy(7_000)], &[nvda(1_801)], &[spy(7_003)], &[]]);
    assert_eq!(f.t.fill(&id, &t, &f.w.keeper), State::Open);
    assert_eq!(f.t.position(&id).entry, entry(7_001 * D / 10, true, 1));
    assert_eq!(f.t.keys().now.len(), 5);
}

#[test]
fn until_fifteen_seconds_after_a_tick_all_five_have_to_be_there() {
    let f = five();
    let a = f.w.trader(100 * U);
    let id = f.t.open(&a, &SPY, &true, &(100 * U), &5_000, &0, &false, &0, &0);
    let p = [(SPY, 700 * D)];
    let whole = f.tick(T0 + 10, [&p, &p, &[], &p, &[]]);
    f.w.at(T0 + 24);
    for i in 0..5 {
        let mut t = whole.clone();
        t.reports.remove(i);
        refused!(f.t.try_fill(&id, &t, &f.w.keeper), Error::TwoTooEarly);
    }
    // later two that agree are enough, whoever is missing
    f.w.at(T0 + 25);
    let two = Tick { reports: whole.reports.slice(0..2), ..whole };
    assert_eq!(f.t.fill(&id, &two, &f.w.keeper), State::Open);
}

/// With four prices whoever brings the tick could leave out the one they like least. So four are no price at all.
#[test]
fn more_than_three_prices_for_a_ticker_are_none() {
    let f = five();
    let a = f.w.trader(100 * U);
    let id = f.t.open(&a, &SPY, &true, &(100 * U), &5_000, &0, &false, &0, &0);
    f.w.at(T0 + 12);
    let p = [(SPY, 700 * D)];
    refused!(f.t.try_fill(&id, &f.tick(T0 + 10, [&p, &p, &p, &p, &[]]), &f.w.keeper), Error::NoPrice);
    refused!(f.t.try_fill(&id, &f.tick(T0 + 10, [&p, &p, &p, &p, &p]), &f.w.keeper), Error::NoPrice);
    // a number that can't be a price is none, and doesn't count as the fourth
    let zero = [(SPY, 0)];
    assert_eq!(f.t.fill(&id, &f.tick(T0 + 10, [&p, &p, &zero, &p, &zero]), &f.w.keeper), State::Open);
}

// ------------------------------------------------------------------ many tickers

#[test]
fn forty_eight_tickers_and_no_more() {
    let f = five();
    let env = &f.w.env;
    let names: List<Symbol> = (0..47).map(|i| Symbol::new(env, &std::format!("T{i}"))).collect();
    for s in &names {
        f.t.set_market(&fifty(s.clone()));
    }
    refused!(f.t.try_set_market(&fifty(symbol_short!("MORE"))), Error::BadMarket);
    // one that is there can still be changed
    f.t.set_market(&Market { max_leverage: 1_000, ..fifty(names[46].clone()) });
    assert_eq!(f.t.markets().len(), 48);

    // a position on every fourth one, in a pool of its own, and then somebody leaves each of them: every pool gets its own price
    let all: List<(Symbol, i128)> = names.iter().enumerate().map(|(i, s)| (s.clone(), (100 + i as i128) * D)).collect();
    let traders = [f.w.trader(1_000 * U), f.w.trader(1_000 * U)];
    f.w.mint(&f.w.lp, 47_000 * U);
    for s in &names {
        f.t.ask_deposit(&f.w.lp, s, &(1_000 * U), &0);
    }
    let mut ids = List::new();
    for (i, s) in names.iter().enumerate().filter(|(i, _)| i % 4 == 0) {
        ids.push(f.t.open(&traders[i / 24], s, &(i % 8 == 0), &(20 * U), &1_000, &0, &false, &0, &0));
    }
    f.w.at(T0 + 12);
    let t = f.tick(T0 + 10, [&all, &all, &[], &[], &all]);
    for id in &ids {
        assert_eq!(f.t.fill(id, &t, &f.w.keeper), State::Open);
    }
    let up: List<(Symbol, i128)> = all.iter().map(|(s, p)| (s.clone(), p * 101 / 100)).collect();
    f.w.at(T0 + 3_701);
    let pools: List<Pool> = ids.iter().map(|id| f.t.pool(&f.t.position(id).ticker)).collect();
    for id in &ids {
        assert_eq!(f.t.ask_withdraw(&f.w.lp, &f.t.position(id).ticker, &(100 * U), &0), 0);
    }
    assert_eq!(f.t.mine(&f.w.lp).len(), 48);
    f.w.at(T0 + 3_712);
    let t = Some(f.tick(T0 + 3_710, [&up, &up, &[], &[], &up]));
    for (id, pool) in ids.iter().zip(&pools) {
        let p = f.t.position(id);
        let got = f.t.settle_ask(&f.w.lp, &p.ticker, &t);
        // a long won 1% of 200, less the spread, and a short lost it
        let won = gain(&p, p.size, p.units, up.iter().find(|x| x.0 == p.ticker).unwrap().1);
        assert!((got - floor(floor(100 * U, pool.usdc - won, pool.shares), 9_990, 10_000)).abs() < 20, "{got}");
    }
    // a ticker that isn't heard: nobody can come to its pool, and who leaves it gets the lowest value. The next pool has its price
    let c = f.w.trader(200 * U);
    for s in [&names[0], &names[4]] {
        f.t.ask_deposit(&c, s, &(100 * U), &0);
    }
    f.w.at(T0 + 3_722);
    let t = Some(f.tick(T0 + 3_720, [&up[1..], &up[1..], &[], &[], &up[1..]]));
    refused!(f.t.try_settle_ask(&c, &names[0], &t), Error::NoPrice);
    assert!(f.t.settle_ask(&c, &names[4], &t) > 99 * U);
    // and one ticker alone, for a page that shows only that
    assert_eq!(f.t.market(&names[0]), f.t.markets().get(1).unwrap());
    refused!(f.t.try_market(&NVDA), Error::UnknownMarket);
    refused!(f.t.try_pool(&NVDA), Error::UnknownMarket);
    refused!(f.t.try_ask_deposit(&c, &NVDA, &(20 * U), &0), Error::UnknownMarket);
}
