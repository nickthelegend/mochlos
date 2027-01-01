//! Mochlos Trade: long or short, up to 50x, on ETFs, stocks and metals.
//!
//! A trader puts USDC behind a position and can lose that stake, nothing more.
//! Every ticker has a pool of its own that anybody can put USDC into. It is the
//! other side of that ticker's positions and of no others: it keeps what losers
//! lose and pays what winners win. The most a position can win is locked in its
//! pool before it opens, so a winner is always paid in full. A loss beyond the
//! stake (the price jumped past the line) is that pool's. Whatever happens on
//! one ticker, no other pool pays for it.
//!
//! Prices are ticks: one reporter per exchange signs what it shows every ten
//! seconds, and whoever calls brings the signed reports along. This contract
//! has the reporters' keys. Up to three exchanges are read for a ticker, and
//! two have to agree. Three give the middle one. Where only two have a price,
//! everybody gets the one that is worse for them. Nothing is stored per tick.
//!
//! Nothing happens at a price somebody could know when they sent it. `open`,
//! `close`, `ask_deposit` and `ask_withdraw` only ask; the price is the first
//! tick after the ledger that took the request, that tick and no other. If it
//! never comes, an order goes back to its owner, and a close is asked for again.
//! A close that finds no price takes a less exact one after ten minutes, and
//! when a request made after seven days finds none either, the stake goes back
//! as it is: nothing stays inside for ever.
//!
//! The admin sets what new positions may look like and can stop new ones.
//! There is no call that closes a position, touches a stake or a payout, moves
//! the pool's money, holds up a close or swaps this code. If the admin replaces
//! a reporter in the list of reporters, its key counts here a day after it was
//! announced at the earliest, and only if the list still names it then.
#![no_std]

pub mod math;
pub mod ticks;
pub mod types;

use math::*;
use soroban_sdk::{
    contract, contractimpl, panic_with_error, token::TokenClient, Address, Bytes, Env, IntoVal, Map, Symbol, Val, Vec,
};
use ticks::{hear, signers, Heard, MAX_PRICE, MIN_PRICE};
pub use types::*;

const USDC: i128 = 10_000_000;
const MIN_STAKE: i128 = USDC;
const MAX_STAKE: i128 = 100_000 * USDC;
/// The least that `add` takes.
const MIN_ADD: i128 = USDC / 10;
/// What has to stay behind a position that is closed in part.
const MIN_LEFT: i128 = USDC / 2;
const MIN_LEVERAGE: u32 = 200;
const MAX_LEVERAGE: u32 = 5_000;
/// Orders and open positions of one trader.
const MOST: u32 = 10;
/// Ended positions that stay listed per trader.
const PAST: u32 = 20;
/// How long a limit order waits.
const REST: u64 = 7 * 86_400;
/// For whoever fills, triggers or liquidates: 0.02 USDC, never more than the fee for that size. When a lost stake leaves nothing
/// for the fee, the pool pays it.
const REWARD: i128 = USDC / 50;
/// The two ticks of a liquidation lie this far apart.
const APART: core::ops::RangeInclusive<u64> = 10..=60;
const FIRST_DEPOSIT: i128 = 10 * USDC;
/// Shares of a pool's first deposit that belong to nobody, so that a share can never be made too dear to buy.
const NOBODYS: i128 = USDC;
/// Shares stay this long after a deposit, and 0.1% stays with the others when they leave: a pool is no place for a few seconds.
const LP_WAIT: u64 = 3_600;
const LEAVING_BPS: i128 = 10;
/// A take profit pays its price, but never this much less than the tick is worth: 0.25%, an eighth of the stake at 50x.
const TAKE_BPS: i128 = 25;
/// New positions may lock this much of their pool: 75%. So the people behind it can always get something out.
const LOCK_BPS: i128 = 7_500;
const MAX_TICKERS: u32 = 48;
const DAY: u32 = 17_280;

#[contract]
pub struct Trade;

#[contractimpl]
impl Trade {
    pub fn __constructor(env: Env, admin: Address, usdc: Address, feed: Address) {
        let s = env.storage().instance();
        s.set(&Key::Keys, &Keys { now: signers(&env, &feed), next: Vec::new(&env), from: 0 });
        s.set(&Key::Config, &Config { admin, usdc, feed });
        s.set(&Key::Stopped, &false);
        s.set(&Key::NextId, &1u64);
        s.set(&Key::Tickers, &Vec::<Symbol>::new(&env));
        s.extend_ttl(DAY, 31 * DAY);
    }

    // ------------------------------------------------------------ the trader

    /// Takes the stake and asks for a position. It opens at the first tick after this ledger, or, with `rest`, at the first
    /// tick after its price has reached `limit`. `limit`, `take` and `stop` are 0 for none.
    #[allow(clippy::too_many_arguments)]
    pub fn open(
        env: Env,
        trader: Address,
        ticker: Symbol,
        long: bool,
        stake: i128,
        leverage: u32,
        limit: i128,
        rest: bool,
        take: i128,
        stop: i128,
    ) -> u64 {
        trader.require_auth();
        let market = market(&env, &ticker);
        let mut pool = pool(&env, &ticker);
        if Self::stopped(env.clone()) || market.max_leverage == 0 {
            panic_with_error!(&env, Error::Stopped);
        }
        if !(MIN_STAKE..=MAX_STAKE).contains(&stake) {
            panic_with_error!(&env, Error::BadStake);
        }
        if !(MIN_LEVERAGE..=market.max_leverage).contains(&leverage) {
            panic_with_error!(&env, Error::BadLeverage);
        }
        if !real(limit) || (rest && limit == 0) || !exits_fit(long, take, stop) {
            panic_with_error!(&env, Error::BadPrices);
        }
        let mut active = ids(&env, &Key::Active(trader.clone()));
        if active.len() >= MOST {
            panic_with_error!(&env, Error::TooMany);
        }
        let size = size_of(stake, leverage);
        let win = max_win(stake, size);
        if !room(&pool, &market, &book(&env, &ticker), size, long, win) {
            panic_with_error!(&env, Error::Full);
        }

        let now = env.ledger().timestamp();
        let id: u64 = env.storage().instance().get(&Key::NextId).unwrap();
        env.storage().instance().set(&Key::NextId, &(id + 1));
        active.push_back(id);
        keep(&env, &Key::Active(trader.clone()), &active);
        save(&env, &Position {
            id,
            owner: trader.clone(),
            ticker: ticker.clone(),
            long,
            state: if rest { State::Resting } else { State::Waiting },
            why: Why::Running,
            leverage,
            put: stake,
            stake,
            size,
            units: 0,
            entry: 0,
            limit,
            take,
            stop,
            max_win: win,
            tolerance_bps: market.tolerance_bps,
            spread_bps: market.spread_bps,
            asked: now,
            until: if rest { now + REST } else { 0 },
            closing_bps: 0,
            close_since: 0,
            exits_since: 0,
            opened: 0,
            exit: 0,
            ended: 0,
            paid: 0,
            fees: 0,
        });
        pool.waiting += stake;
        set_pool(&env, &ticker, &pool);
        usdc(&env).transfer(&trader, &env.current_contract_address(), &stake);
        Asked { owner: trader, id, ticker, long, stake, leverage, limit }.publish(&env);
        id
    }

    /// Asks to close a share of a position (10000 is all of it). It closes at the first tick after this ledger. That can't be
    /// taken back, and it never expires. Once its tick is missed, its owner can ask again, also for another share.
    pub fn close(env: Env, id: u64, share_bps: u32) {
        let mut p = load(&env, id);
        p.owner.require_auth();
        if p.state != State::Open {
            panic_with_error!(&env, Error::WrongState);
        }
        let now = env.ledger().timestamp();
        if p.closing_bps > 0 && !missed(now, p.asked) {
            panic_with_error!(&env, Error::Closing);
        }
        let part = floor(p.stake, share_bps as i128, BPS);
        let all = share_bps as i128 == BPS;
        if !all && (share_bps as i128 > BPS || part == 0 || p.stake - part < MIN_LEFT) {
            panic_with_error!(&env, Error::BadShare);
        }
        p.closing_bps = share_bps;
        // a tick may be a little ahead of the ledger: never the one it opened at, or at which a part of it closed
        p.asked = now.max(p.opened).max(p.ended);
        if p.close_since == 0 {
            p.close_since = p.asked;
        }
        save(&env, &p);
        CloseAsked { owner: p.owner, id, share_bps }.publish(&env);
    }

    /// Gives an order's stake back in full. A limit order: its owner at any time, anybody once it has run out. A market
    /// order: anybody, once its tick can't come any more.
    pub fn cancel(env: Env, id: u64) {
        let p = load(&env, id);
        let now = env.ledger().timestamp();
        match p.state {
            State::Resting => {}
            State::Waiting if missed(now, p.asked) => {}
            State::Waiting => panic_with_error!(&env, Error::TooEarly),
            _ => panic_with_error!(&env, Error::WrongState),
        }
        let why = if now <= p.until {
            p.owner.require_auth();
            Why::Cancelled
        } else {
            Why::NoTick
        };
        give_back(&env, p, why);
    }

    /// More stake behind an open position: its line moves away. Its size and the most it can win stay.
    pub fn add(env: Env, id: u64, usdc: i128) {
        let mut p = load(&env, id);
        p.owner.require_auth();
        if p.state != State::Open {
            panic_with_error!(&env, Error::WrongState);
        }
        if !(MIN_ADD..=MAX_STAKE).contains(&usdc) {
            panic_with_error!(&env, Error::BadStake);
        }
        p.put += usdc;
        p.stake += usdc;
        let mut b = book(&env, &p.ticker);
        b.side(p.long).stake += usdc;
        let mut pool = pool(&env, &p.ticker);
        pool.stakes += usdc;
        set_book(&env, &p.ticker, &b);
        set_pool(&env, &p.ticker, &pool);
        save(&env, &p);
        self::usdc(&env).transfer(&p.owner, &env.current_contract_address(), &usdc);
        Changed { owner: p.owner, id, stake: p.stake, take: p.take, stop: p.stop }.publish(&env);
    }

    /// New take profit and stop loss, 0 for none. They count from the first tick after this ledger.
    pub fn exits(env: Env, id: u64, take: i128, stop: i128) {
        let mut p = load(&env, id);
        p.owner.require_auth();
        if !matches!(p.state, State::Open | State::Resting) {
            panic_with_error!(&env, Error::WrongState);
        }
        if !exits_fit(p.long, take, stop) {
            panic_with_error!(&env, Error::BadPrices);
        }
        p.take = take;
        p.stop = stop;
        p.exits_since = env.ledger().timestamp();
        save(&env, &p);
        Changed { owner: p.owner, id, stake: p.stake, take, stop }.publish(&env);
    }

    // ------------------------------------------------------------ anybody; `to` gets the reward

    /// Does what was asked for, at its tick: opens an order or gives it back, closes a position or a part of it. For a limit
    /// order that still waits, the tick shows that its price is reached; it then opens at the next one.
    pub fn fill(env: Env, id: u64, tick: Tick, to: Address) -> State {
        let mut p = load(&env, id);
        let now = env.ledger().timestamp();
        match p.state {
            State::Resting if now > p.until => panic_with_error!(&env, Error::TooLate),
            State::Resting => fresh(&env, now, &tick, first_tick(p.asked)),
            State::Waiting | State::Open => {
                if p.state == State::Open && p.closing_bps == 0 {
                    panic_with_error!(&env, Error::WrongState);
                }
                if missed(now, p.asked) {
                    panic_with_error!(&env, Error::TooLate);
                }
                if tick.at != first_tick(p.asked) {
                    panic_with_error!(&env, Error::WrongTick);
                }
            }
            _ => panic_with_error!(&env, Error::WrongState),
        }
        let waited = p.state == State::Open && tick.at >= p.close_since + WIDE_AFTER;
        let tolerance = if waited { p.tolerance_bps.max(WIDE_BPS) } else { p.tolerance_bps };
        let Some(price) = hear(&env, &keys(&env).now, &tick).price(&p.ticker, tolerance) else {
            panic_with_error!(&env, Error::NoPrice);
        };
        if p.state == State::Open {
            let (share, price) = (p.closing_bps, price.to_close(p.long));
            return settle(&env, p, share, Some(price), tick.at, Why::Asked, Some(&to)).0;
        }

        let entry = entry(price.to_open(p.long), p.long, p.spread_bps);
        let good = within(p.limit, entry, p.long);
        if p.state == State::Resting {
            if !good {
                panic_with_error!(&env, Error::NotReached);
            }
            p.state = State::Waiting;
            p.asked = now;
            save(&env, &p);
            return State::Waiting;
        }
        if !good && now <= p.until {
            p.state = State::Resting;
            p.asked = now;
            save(&env, &p);
            return State::Resting;
        }
        if !good {
            return give_back(&env, p, Why::Limit);
        }
        let past = |exit: i128, above: bool| exit != 0 && if above { exit <= entry } else { exit >= entry };
        if past(p.take, p.long) || past(p.stop, !p.long) {
            return give_back(&env, p, Why::Exits);
        }
        let (mut pool, mut b, market) = (pool(&env, &p.ticker), book(&env, &p.ticker), market(&env, &p.ticker));
        if Self::stopped(env.clone()) || p.leverage > market.max_leverage {
            return give_back(&env, p, Why::Stopped);
        }
        if !room(&pool, &market, &b, p.size, p.long, p.max_win) {
            return give_back(&env, p, Why::Full);
        }

        let fee = fee(p.size);
        p.state = State::Open;
        p.entry = entry;
        p.units = units_of(p.size, entry, p.long);
        p.stake = p.put - fee;
        p.fees = fee;
        p.opened = tick.at;
        let side = b.side(p.long);
        side.size += p.size;
        side.units += p.units;
        side.stake += p.stake;
        side.max_win += p.max_win;
        side.size_time += p.size * p.opened as i128;
        pool.waiting -= p.put;
        pool.stakes += p.stake;
        pool.usdc += fee;
        pool.fees += fee;
        pool.locked += p.max_win;
        set_book(&env, &p.ticker, &b);
        set_pool(&env, &p.ticker, &pool);
        save(&env, &p);
        reward(&env, &p.ticker, &to, fee);
        Opened { owner: p.owner, id, ticker: p.ticker, long: p.long, size: p.size, entry, at: tick.at }.publish(&env);
        State::Open
    }

    /// The tick of a request never came. A close is asked for again, as of now; a limit order goes back to waiting for its
    /// price. (A market order: `cancel`.)
    pub fn ask_again(env: Env, id: u64) {
        let mut p = load(&env, id);
        let now = env.ledger().timestamp();
        match p.state {
            State::Open if p.closing_bps > 0 => {}
            State::Waiting if now <= p.until => {}
            _ => panic_with_error!(&env, Error::WrongState),
        }
        if !missed(now, p.asked) {
            panic_with_error!(&env, Error::TooEarly);
        }
        if p.state == State::Waiting {
            p.state = State::Resting;
        }
        p.asked = now;
        save(&env, &p);
    }

    /// A close that found no price for 7 days, and none for one more request after that: what was asked to be closed gets its
    /// stake back, without profit, loss or fees. Returns the USDC.
    pub fn refund(env: Env, id: u64) -> i128 {
        let p = load(&env, id);
        let now = env.ledger().timestamp();
        if p.state != State::Open || p.closing_bps == 0 {
            panic_with_error!(&env, Error::WrongState);
        }
        if p.asked < p.close_since + REFUND_AFTER || !missed(now, p.asked) {
            panic_with_error!(&env, Error::TooEarly);
        }
        let share = p.closing_bps;
        settle(&env, p, share, None, now, Why::Refund, None).1
    }

    /// Closes a position whose take profit or stop loss is reached, or that has won the most it can. A stop loss pays the tick's
    /// price. A take profit pays its own, but never more than 0.25% less than the tick is worth: one that was set on the wrong
    /// side by mistake gives little away.
    pub fn trigger(env: Env, id: u64, tick: Tick, to: Address) -> Why {
        let p = load(&env, id);
        let now = env.ledger().timestamp();
        can_end(&env, &p, now);
        let since = if p.exits_since == 0 { 0 } else { first_tick(p.exits_since) };
        fresh(&env, now, &tick, since.max(p.opened + 1));
        let Some(price) = hear(&env, &keys(&env).now, &tick).price(&p.ticker, p.tolerance_bps) else {
            panic_with_error!(&env, Error::NoPrice);
        };
        // where there are two prices a condition has to hold at both
        let (worse, better) = (price.to_close(p.long), price.to_open(p.long));
        let gone = |level: i128, at: i128, up: bool| level != 0 && if up { at >= level } else { at <= level };
        let (why, at) = if gone(p.take, worse, p.long) {
            let most = floor(worse, TAKE_BPS, BPS);
            (Why::Take, if p.long { p.take.max(worse - most) } else { p.take.min(worse + most) })
        } else if gone(p.stop, better, !p.long) {
            (Why::Stop, worse)
        } else if gain(&p, p.size, p.units, worse) >= p.max_win {
            (Why::MaxWin, worse)
        } else {
            panic_with_error!(&env, Error::NotReached);
        };
        settle(&env, p, BPS as u32, Some(at), tick.at, why, Some(&to));
        why
    }

    /// Ends a position that is past its line at two ticks, 10 to 60 seconds apart. The one that is better for the trader
    /// counts, and what is left of the stake goes back to them. Returns that.
    pub fn liquidate(env: Env, id: u64, first: Tick, second: Tick, to: Address) -> i128 {
        let p = load(&env, id);
        let now = env.ledger().timestamp();
        can_end(&env, &p, now);
        if first.at <= p.opened || first.at >= second.at || !APART.contains(&(second.at - first.at)) {
            panic_with_error!(&env, Error::NotApart);
        }
        fresh(&env, now, &second, 0);
        let known = keys(&env).now;
        let mut best: Option<i128> = None;
        for tick in [&first, &second] {
            let Some(price) = hear(&env, &known, tick).price(&p.ticker, p.tolerance_bps) else {
                panic_with_error!(&env, Error::NoPrice);
            };
            // the better one of two prices, so that no single exchange pushes anybody over
            let price = price.to_open(p.long);
            let left = p.stake + gain(&p, p.size, p.units, price) - fee(p.size) - hold_fee(p.size, tick.at - p.opened);
            if left * BPS > p.size * LINE_BPS {
                panic_with_error!(&env, Error::NotReached);
            }
            best = Some(match best {
                Some(b) if p.long => b.max(price),
                Some(b) => b.min(price),
                None => price,
            });
        }
        settle(&env, p, BPS as u32, best, second.at, Why::Line, Some(&to)).1
    }

    /// Sends a trader everything they are owed because they couldn't receive USDC at the time.
    pub fn claim(env: Env, owner: Address) -> i128 {
        let key = Key::Owed(owner.clone());
        let owed = Self::owed(env.clone(), owner.clone());
        if owed == 0 {
            panic_with_error!(&env, Error::NothingOwed);
        }
        env.storage().persistent().remove(&key);
        if !sent(&env, &owner, owed) {
            panic_with_error!(&env, Error::CannotReceive);
        }
        OwedPaid { owner, usdc: owed }.publish(&env);
        owed
    }

    // ------------------------------------------------------------ the pools, one for each ticker

    /// Asks to put USDC into a ticker's pool, for `least` shares or more. Like an order it counts at the first tick after this
    /// ledger (`settle_ask`), and until then the USDC is held apart. One request at a time per person and pool. While nothing is
    /// open on this ticker no price is needed, and it is done right here. Returns the shares then, else 0.
    ///
    /// A share is worth the pool's money without what this ticker's traders have won so far and with what they have lost.
    pub fn ask_deposit(env: Env, lp: Address, ticker: Symbol, usdc: i128, least: i128) -> i128 {
        lp.require_auth();
        clear_ask(&env, &ticker, &lp);
        let mut pool = pool(&env, &ticker);
        if usdc < if pool.shares == 0 { FIRST_DEPOSIT } else { USDC } || least < 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        pool.waiting += usdc;
        set_pool(&env, &ticker, &pool);
        self::usdc(&env).transfer(&lp, &env.current_contract_address(), &usdc);
        ask(&env, ticker, lp, Ask { asked: env.ledger().timestamp(), usdc, shares: 0, least })
    }

    /// Asks to take USDC out of a ticker's pool for shares, `least` or more, an hour after the last deposit into it at the earliest.
    /// It counts at the first tick after this ledger, and the shares stay the owner's until then. 0.1% stays with the others, and
    /// only money that no open position could win can leave. Returns the USDC if it is done right here, because nothing is open on
    /// this ticker, else 0.
    pub fn ask_withdraw(env: Env, lp: Address, ticker: Symbol, shares: i128, least: i128) -> i128 {
        lp.require_auth();
        clear_ask(&env, &ticker, &lp);
        let l = Self::lp(env.clone(), lp.clone(), ticker.clone());
        if shares <= 0 || shares > l.shares || least < 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        if env.ledger().timestamp() < l.since + LP_WAIT {
            panic_with_error!(&env, Error::LpWait);
        }
        ask(&env, ticker, lp, Ask { asked: env.ledger().timestamp(), usdc: 0, shares, least })
    }

    /// Does what somebody asked of a pool, at its tick and at no other. Anybody can bring it. Less than their `least`, or money
    /// that is locked: everything goes back.
    ///
    /// Once the tick can't come any more this is called without one. A deposit goes back then. For a withdrawal what is open on
    /// this ticker has no price then, and counts as if it won the most it can. So lost reporters never lock anybody in, but that
    /// is the owner's choice: a withdrawal in which something open has no price needs their word, with a tick or without one.
    /// They can also ask again instead. A deposit waits for a price. No other ticker's price matters here.
    ///
    /// Returns the shares of a deposit or the USDC of a withdrawal, 0 if it went back.
    pub fn settle_ask(env: Env, lp: Address, ticker: Symbol, tick: Option<Tick>) -> i128 {
        let Some(a) = Self::ask(env.clone(), lp.clone(), ticker.clone()) else {
            panic_with_error!(&env, Error::NotAsked);
        };
        let late = missed(env.ledger().timestamp(), a.asked);
        match &tick {
            Some(_) if late => panic_with_error!(&env, Error::TooLate),
            Some(t) if t.at != first_tick(a.asked) => panic_with_error!(&env, Error::WrongTick),
            None if !late => panic_with_error!(&env, Error::TooEarly),
            _ => {}
        }
        if late && a.usdc > 0 {
            return ask_back(&env, ticker, lp, a, Why::NoTick);
        }
        let heard = tick.map(|t| hear(&env, &keys(&env).now, &t));
        settle_ask(&env, ticker, lp, a, heard)
    }

    // ------------------------------------------------------------ the reporters' keys: anybody

    /// Looks at the list of reporters. Others than here: they are announced, and can take over a day later. The same
    /// again changes nothing, others start a new day. If the list is back to the ones that count here, the announcement is
    /// dropped.
    pub fn announce(env: Env) {
        let mut k = keys(&env);
        let next = signers(&env, &config(&env).feed);
        if next == k.next || (next == k.now && k.from == 0) {
            return;
        }
        (k.next, k.from) =
            if next == k.now { (Vec::new(&env), 0) } else { (next, env.ledger().timestamp() + NOTICE) };
        env.storage().instance().set(&Key::Keys, &k);
        KeysAnnounced { next: k.next, from: k.from }.publish(&env);
    }

    /// The keys that were announced a day ago take over, if the list still names exactly those.
    pub fn change_keys(env: Env) {
        let k = keys(&env);
        if k.from == 0 || signers(&env, &config(&env).feed) != k.next {
            panic_with_error!(&env, Error::NothingNew);
        }
        if env.ledger().timestamp() < k.from {
            panic_with_error!(&env, Error::TooEarly);
        }
        env.storage().instance().set(&Key::Keys, &Keys { now: k.next.clone(), next: Vec::new(&env), from: 0 });
        KeysChanged { now: k.next }.publish(&env);
    }

    // ------------------------------------------------------------ admin: only for new positions

    /// Lists a ticker, with an empty pool, or changes what its new positions may look like. What was ordered keeps its tolerance and
    /// spread.
    pub fn set_market(env: Env, market: Market) {
        config(&env).admin.require_auth();
        let m = &market;
        let good = (m.max_leverage == 0 || (MIN_LEVERAGE..=MAX_LEVERAGE).contains(&m.max_leverage))
            && (5..=100).contains(&m.tolerance_bps)
            && m.spread_bps <= 100
            && m.largest_bps <= m.total_bps
            && m.net_bps <= m.total_bps
            && m.total_bps <= 50_000
            && m.counted > 0;
        let mut all = tickers(&env);
        if !all.contains(&m.ticker) {
            all.push_back(m.ticker.clone());
            env.storage().instance().set(&Key::Tickers, &all);
            set_pool(&env, &m.ticker, &Pool::default());
        }
        if !good || all.len() > MAX_TICKERS {
            panic_with_error!(&env, Error::BadMarket);
        }
        keep(&env, &Key::Market(m.ticker.clone()), &market);
        MarketSet { ticker: m.ticker.clone(), market }.publish(&env);
    }

    /// Stops new positions on all tickers, or takes them again. Orders that still wait go back to their owners when they would open.
    /// Everything else goes on.
    pub fn stop_new(env: Env, stopped: bool) {
        config(&env).admin.require_auth();
        env.storage().instance().set(&Key::Stopped, &stopped);
        StoppedNew { stopped }.publish(&env);
    }

    // ------------------------------------------------------------ reads

    pub fn position(env: Env, id: u64) -> Position {
        load(&env, id)
    }

    /// A trader's orders and open positions, newest last.
    pub fn positions_of(env: Env, owner: Address) -> Vec<Position> {
        all(&env, ids(&env, &Key::Active(owner)))
    }

    /// Their newest 20 that ended, newest first.
    pub fn past_of(env: Env, owner: Address) -> Vec<Position> {
        all(&env, ids(&env, &Key::Past(owner)))
    }

    /// Every ticker: what it allows, what is open on it, and its pool.
    pub fn markets(env: Env) -> Vec<(Market, Book, Pool)> {
        let mut out = Vec::new(&env);
        for t in tickers(&env).iter() {
            out.push_back((market(&env, &t), book(&env, &t), pool(&env, &t)));
        }
        out
    }

    /// The same for one.
    pub fn market(env: Env, ticker: Symbol) -> (Market, Book, Pool) {
        (market(&env, &ticker), book(&env, &ticker), pool(&env, &ticker))
    }

    pub fn pool(env: Env, ticker: Symbol) -> Pool {
        pool(&env, &ticker)
    }

    pub fn lp(env: Env, lp: Address, ticker: Symbol) -> Lp {
        env.storage().persistent().get(&Key::Lp(ticker, lp)).unwrap_or_default()
    }

    /// What somebody asked of a pool and what isn't settled yet.
    pub fn ask(env: Env, lp: Address, ticker: Symbol) -> Option<Ask> {
        env.storage().persistent().get(&Key::Ask(ticker, lp))
    }

    /// All pools in which somebody has shares or has asked for something, with both.
    pub fn mine(env: Env, lp: Address) -> Vec<(Symbol, Lp, Option<Ask>)> {
        let mut out = Vec::new(&env);
        for ticker in tickers(&env).iter() {
            let (l, ask) = (Self::lp(env.clone(), lp.clone(), ticker.clone()), Self::ask(env.clone(), lp.clone(), ticker.clone()));
            if l.shares > 0 || ask.is_some() {
                out.push_back((ticker, l, ask));
            }
        }
        out
    }

    /// Whether the admin stopped new positions. Closing always works.
    pub fn stopped(env: Env) -> bool {
        env.storage().instance().get(&Key::Stopped).unwrap()
    }

    /// Payouts that somebody couldn't receive, from all pools together.
    pub fn owed(env: Env, owner: Address) -> i128 {
        env.storage().persistent().get(&Key::Owed(owner)).unwrap_or(0)
    }

    pub fn next_id(env: Env) -> u64 {
        env.storage().instance().get(&Key::NextId).unwrap()
    }

    pub fn config(env: Env) -> Config {
        config(&env)
    }

    /// Whose words count, and who follows from when.
    pub fn keys(env: Env) -> Keys {
        keys(&env)
    }

    /// The bytes a reporter signs for a tick.
    pub fn message(env: Env, at: u64, prices: Map<Symbol, i128>) -> Bytes {
        ticks::message(&env, at, &prices)
    }
}

// ------------------------------------------------------------------ rules

/// No price, or one that can be.
fn real(price: i128) -> bool {
    price == 0 || (MIN_PRICE..=MAX_PRICE).contains(&price)
}

fn exits_fit(long: bool, take: i128, stop: i128) -> bool {
    real(take) && real(stop) && (take == 0 || stop == 0 || if long { stop < take } else { take < stop })
}

/// The tick of a request asked for at `asked` can't be used any more.
fn missed(now: u64, asked: u64) -> bool {
    now > first_tick(asked) + WINDOW
}

/// At most 30 s old, and not before `since`.
fn fresh(env: &Env, now: u64, tick: &Tick, since: u64) {
    if tick.at < since || now > tick.at + FRESH {
        panic_with_error!(env, Error::NotFresh);
    }
}

/// Only an open position can end. One that was asked to be closed whole ends at its own tick, while that can still come.
fn can_end(env: &Env, p: &Position, now: u64) {
    if p.state != State::Open {
        panic_with_error!(env, Error::WrongState);
    }
    if p.closing_bps as i128 == BPS && !missed(now, p.asked) {
        panic_with_error!(env, Error::Closing);
    }
}

/// Whether a ticker's pool can take a position of this size: the largest one, all of the ticker, longs minus shorts, and the win
/// that has to be locked next to all others. One that brings longs and shorts closer together, without turning them around, is always fine for the
/// third.
fn room(pool: &Pool, m: &Market, b: &Book, size: i128, long: bool, win: i128) -> bool {
    let part = |bps: u32| floor(pool.usdc.min(m.counted), bps as i128, BPS);
    let net = b.long.size - b.short.size;
    let after = net + if long { size } else { -size };
    size <= part(m.largest_bps)
        && b.long.size + b.short.size + size <= part(m.total_bps)
        && (after.abs() <= part(m.net_bps) || size <= net.abs() && after.abs() < net.abs())
        && (pool.locked + win) * BPS <= pool.usdc * LOCK_BPS
}

/// Profit of a part of a position, at most what it can win. Beyond ten times the opening price nothing changes any more, and
/// the numbers stay small enough to multiply.
fn gain(p: &Position, size: i128, units: i128, price: i128) -> i128 {
    profit(p.long, size, units, price.min(p.entry * 10)).expect("too large").min(p.max_win)
}

/// What a ticker's pool is worth at a tick. For a deposit what is open counts at the price that makes the pool dearer, for a
/// withdrawal at the one that makes it cheaper. Without a price it counts as if it won the most it can, and the second answer
/// is false then. The tolerance is always the widest there is, so that no setting of the admin can take a price away.
fn value(env: &Env, ticker: &Symbol, pool: &Pool, heard: Option<Heard>, deposit: bool) -> (i128, bool) {
    let now = env.ledger().timestamp();
    let (mut worth, mut priced) = (pool.usdc, true);
    let b = book(env, ticker);
    let price = heard.and_then(|h| h.price(ticker, WIDE_BPS));
    for (long, s) in [(true, &b.long), (false, &b.short)] {
        if s.size == 0 {
            continue;
        }
        let won = price
            .and_then(|p| profit(long, s.size, s.units, if deposit { p.to_close(long) } else { p.to_open(long) }))
            .map(|won| won.clamp(-s.stake, s.max_win));
        match won {
            Some(won) => worth -= won,
            None => {
                worth -= s.max_win;
                priced = false;
            }
        }
        if deposit {
            worth += ceil(s.size * now as i128 - s.size_time, HOUR_PPM, 3_600_000_000).max(0);
        }
    }
    (worth.max(0), priced)
}

// ------------------------------------------------------------------ requests to a pool

/// One at a time. One whose tick was missed makes room for the next.
fn clear_ask(env: &Env, ticker: &Symbol, lp: &Address) {
    if let Some(a) = Trade::ask(env.clone(), lp.clone(), ticker.clone()) {
        if !missed(env.ledger().timestamp(), a.asked) {
            panic_with_error!(env, Error::AskedAlready);
        }
        ask_back(env, ticker.clone(), lp.clone(), a, Why::NoTick);
    }
}

fn ask(env: &Env, ticker: Symbol, lp: Address, a: Ask) -> i128 {
    PoolAsked { lp: lp.clone(), ticker: ticker.clone(), usdc: a.usdc, shares: a.shares, least: a.least }.publish(env);
    // whatever is open has something locked
    if pool(env, &ticker).locked == 0 {
        return settle_ask(env, ticker, lp, a, None);
    }
    keep(env, &Key::Ask(ticker, lp), &a);
    0
}

fn settle_ask(env: &Env, ticker: Symbol, lp: Address, a: Ask, heard: Option<Heard>) -> i128 {
    let deposit = a.usdc > 0;
    let mut pool = pool(env, &ticker);
    let mut l = Trade::lp(env.clone(), lp.clone(), ticker.clone());
    let first = pool.shares == 0;
    let (value, priced) = value(env, &ticker, &pool, heard, deposit);
    if !priced {
        if deposit {
            panic_with_error!(env, Error::NoPrice);
        }
        // the lowest value there is: only the owner may take it. Nobody else can choose it for them, by coming late or by
        // leaving reports out
        lp.require_auth();
    }
    let got = if deposit {
        // a pool that lost everything is worth nothing, but new money must still find a price
        let new = if first { a.usdc } else { floor(a.usdc, pool.shares, value.max(1)) };
        let mine = if first { new - NOBODYS } else { new };
        if mine < a.least.max(1) {
            return ask_back(env, ticker, lp, a, Why::Limit);
        }
        pool.waiting -= a.usdc;
        pool.usdc += a.usdc;
        pool.shares += new;
        l.shares += mine;
        l.since = env.ledger().timestamp();
        PoolMoved { lp: lp.clone(), ticker: ticker.clone(), usdc: a.usdc, shares: mine }.publish(env);
        mine
    } else {
        let usdc = floor(floor(a.shares, value, pool.shares), BPS - LEAVING_BPS, BPS);
        if usdc < a.least.max(1) {
            return ask_back(env, ticker, lp, a, Why::Limit);
        }
        if usdc > pool.usdc - pool.locked {
            return ask_back(env, ticker, lp, a, Why::Locked);
        }
        pool.usdc -= usdc;
        pool.shares -= a.shares;
        l.shares -= a.shares;
        PoolMoved { lp: lp.clone(), ticker: ticker.clone(), usdc: -usdc, shares: -a.shares }.publish(env);
        usdc
    };
    set_pool(env, &ticker, &pool);
    keep(env, &Key::Lp(ticker.clone(), lp.clone()), &l);
    env.storage().persistent().remove(&Key::Ask(ticker, lp.clone()));
    if !deposit {
        pay(env, &lp, got);
    }
    got
}

/// A request that comes to nothing: the USDC of a deposit goes back, the shares of a withdrawal never left.
fn ask_back(env: &Env, ticker: Symbol, lp: Address, a: Ask, why: Why) -> i128 {
    let mut pool = pool(env, &ticker);
    pool.waiting -= a.usdc;
    set_pool(env, &ticker, &pool);
    env.storage().persistent().remove(&Key::Ask(ticker.clone(), lp.clone()));
    pay(env, &lp, a.usdc);
    PoolBack { lp, ticker, why, usdc: a.usdc, shares: a.shares }.publish(env);
    0
}

// ------------------------------------------------------------------ money

/// Closes a share of a position at a price. Its ticker's pool gets the stake and pays what it is worth now: the stake with the profit
/// and without the fees, never less than nothing. Without a price it pays the stake and nothing else.
fn settle(
    env: &Env,
    mut p: Position,
    share: u32,
    price: Option<i128>,
    at: u64,
    why: Why,
    to: Option<&Address>,
) -> (State, i128) {
    let all = share as i128 == BPS;
    let part = |x: i128| if all { x } else { floor(x, share as i128, BPS) };
    let (size, units, stake, win) = (part(p.size), part(p.units), part(p.stake), part(p.max_win));
    let (profit, owed) = match price {
        Some(price) => (gain(&p, size, units, price).min(win), fee(size) + hold_fee(size, at.saturating_sub(p.opened))),
        None => (0, 0),
    };
    let before = (stake + profit).max(0);
    let fees = owed.min(before);
    let usdc = before - fees;

    let mut b = book(env, &p.ticker);
    let side = b.side(p.long);
    side.size -= size;
    side.units -= units;
    side.stake -= stake;
    side.max_win -= win;
    side.size_time -= size * p.opened as i128;
    set_book(env, &p.ticker, &b);
    let mut pool = pool(env, &p.ticker);
    pool.stakes -= stake;
    pool.locked -= win;
    pool.usdc += stake - usdc;
    pool.fees += fees;
    set_pool(env, &p.ticker, &pool);

    p.size -= size;
    p.units -= units;
    p.stake -= stake;
    p.max_win -= win;
    p.closing_bps = 0;
    p.close_since = 0;
    p.exit = price.unwrap_or(0);
    p.ended = at;
    p.paid += usdc;
    p.fees += fees;
    if all {
        p.state = if why == Why::Line { State::Liquidated } else { State::Closed };
        p.why = why;
        ended(env, &p);
    }
    save(env, &p);
    pay(env, &p.owner, usdc);
    if let Some(to) = to {
        reward(env, &p.ticker, to, fee(size));
    }
    Closed { owner: p.owner, id: p.id, ticker: p.ticker, why, size, price: p.exit, at, profit, fees, usdc }.publish(env);
    (p.state, usdc)
}

/// Ends an order that never opened.
fn give_back(env: &Env, mut p: Position, why: Why) -> State {
    let mut pool = pool(env, &p.ticker);
    pool.waiting -= p.put;
    set_pool(env, &p.ticker, &pool);
    p.state = State::Back;
    p.why = why;
    p.ended = env.ledger().timestamp();
    p.paid = p.put;
    ended(env, &p);
    save(env, &p);
    pay(env, &p.owner, p.put);
    GivenBack { owner: p.owner, id: p.id, why, usdc: p.put }.publish(env);
    State::Back
}

/// Sends USDC to a trader, or owes it to them when they can't receive it: that must never keep a position open.
fn pay(env: &Env, owner: &Address, usdc: i128) {
    if usdc == 0 || sent(env, owner, usdc) {
        return;
    }
    let owed = Trade::owed(env.clone(), owner.clone());
    keep(env, &Key::Owed(owner.clone()), &(owed + usdc));
    NowOwed { owner: owner.clone(), usdc }.publish(env);
}

/// Pays whoever brought the tick, out of the fee the ticker's pool just got. If they can't receive it, it stays there.
fn reward(env: &Env, ticker: &Symbol, to: &Address, fee: i128) {
    let usdc = REWARD.min(fee);
    if usdc > 0 && *to != env.current_contract_address() && sent(env, to, usdc) {
        let mut pool = pool(env, ticker);
        pool.usdc -= usdc;
        pool.fees -= usdc;
        set_pool(env, ticker, &pool);
    }
}

fn sent(env: &Env, to: &Address, usdc: i128) -> bool {
    matches!(self::usdc(env).try_transfer(&env.current_contract_address(), to, &usdc), Ok(Ok(())))
}

fn usdc(env: &Env) -> TokenClient<'_> {
    TokenClient::new(env, &config(env).usdc)
}

// ------------------------------------------------------------------ storage

impl Book {
    fn side(&mut self, long: bool) -> &mut Side {
        if long { &mut self.long } else { &mut self.short }
    }
}

fn config(env: &Env) -> Config {
    env.storage().instance().get(&Key::Config).unwrap()
}

fn keys(env: &Env) -> Keys {
    env.storage().instance().get(&Key::Keys).unwrap()
}

/// There is one from the moment its ticker is listed.
fn pool(env: &Env, ticker: &Symbol) -> Pool {
    match env.storage().persistent().get(&Key::Pool(ticker.clone())) {
        Some(p) => p,
        None => panic_with_error!(env, Error::UnknownMarket),
    }
}

fn set_pool(env: &Env, ticker: &Symbol, pool: &Pool) {
    keep(env, &Key::Pool(ticker.clone()), pool);
    env.storage().instance().extend_ttl(15 * DAY, 31 * DAY);
}

fn tickers(env: &Env) -> Vec<Symbol> {
    env.storage().instance().get(&Key::Tickers).unwrap()
}

fn market(env: &Env, ticker: &Symbol) -> Market {
    let key = Key::Market(ticker.clone());
    match env.storage().persistent().get(&key) {
        Some(m) => {
            env.storage().persistent().extend_ttl(&key, 15 * DAY, 31 * DAY);
            m
        }
        None => panic_with_error!(env, Error::UnknownMarket),
    }
}

fn book(env: &Env, ticker: &Symbol) -> Book {
    env.storage().persistent().get(&Key::Book(ticker.clone())).unwrap_or_default()
}

fn set_book(env: &Env, ticker: &Symbol, b: &Book) {
    keep(env, &Key::Book(ticker.clone()), b);
}

fn keep<V: IntoVal<Env, Val>>(env: &Env, key: &Key, value: &V) {
    env.storage().persistent().set(key, value);
    env.storage().persistent().extend_ttl(key, 15 * DAY, 31 * DAY);
}

fn load(env: &Env, id: u64) -> Position {
    match env.storage().persistent().get(&Key::Position(id)) {
        Some(p) => p,
        None => panic_with_error!(env, Error::UnknownPosition),
    }
}

fn save(env: &Env, p: &Position) {
    keep(env, &Key::Position(p.id), p);
}

fn ids(env: &Env, key: &Key) -> Vec<u64> {
    env.storage().persistent().get(key).unwrap_or(Vec::new(env))
}

fn all(env: &Env, ids: Vec<u64>) -> Vec<Position> {
    let mut out = Vec::new(env);
    for id in ids.iter() {
        out.push_back(load(env, id));
    }
    out
}

/// Moves a position from its owner's active ones to the past ones.
fn ended(env: &Env, p: &Position) {
    let active = Key::Active(p.owner.clone());
    let mut now = ids(env, &active);
    if let Some(i) = now.first_index_of(p.id) {
        now.remove(i);
    }
    keep(env, &active, &now);
    let past = Key::Past(p.owner.clone());
    let mut then = ids(env, &past);
    then.push_front(p.id);
    if then.len() > PAST {
        then.pop_back();
    }
    keep(env, &past, &then);
}

#[cfg(test)]
mod test;

#[cfg(test)]
mod random_test;
#[cfg(test)]
mod cases_test;
#[cfg(test)]
mod message_test;
#[cfg(test)]
mod many_test;
#[cfg(test)]
mod pools_test;
