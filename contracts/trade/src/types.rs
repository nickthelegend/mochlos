//! What the contract keeps and what it tells.
use soroban_sdk::{contracterror, contractevent, contracttype, Address, BytesN, Map, Symbol, Vec};

/// One reporter's prices for one tick.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Report {
    /// Name of the reporter: the exchange it reads.
    pub by: Symbol,
    /// USD, 14 decimals. A ticker that isn't read there, or had no good price, is left out, so a reporter always has something to
    /// sign.
    pub prices: Map<Symbol, i128>,
    /// Over `message(at, prices)`.
    pub sig: BytesN<64>,
}

/// What the reporters said at one moment.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Tick {
    /// Unix seconds, a multiple of `TICK`.
    pub at: u64,
    pub reports: Vec<Report>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    pub usdc: Address,
    /// The list of reporters: new keys are announced from there.
    pub feed: Address,
}

/// Who signs ticks: a reporter's name and its key.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Signer {
    pub name: Symbol,
    pub key: BytesN<32>,
}

/// Those whose words count now, and those that were announced to follow them.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Keys {
    pub now: Vec<Signer>,
    /// Empty when nothing is announced.
    pub next: Vec<Signer>,
    /// `next` can take over from this time on. 0 when nothing is announced.
    pub from: u64,
}

/// What one ticker allows. Changes count for new orders only: tolerance and spread are written into each order.
/// Leverage and the three limits are looked at again when it opens; if it doesn't fit any more, it goes back in full.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Market {
    pub ticker: Symbol,
    /// Hundredths: 5000 is 50x. 0: no new positions.
    pub max_leverage: u32,
    /// Two exchanges count as agreeing up to this distance, in hundredths of a percent.
    pub tolerance_bps: u32,
    /// How much worse than the tick a position opens. Closing has none.
    pub spread_bps: u32,
    /// The largest single position, as a share of this ticker's pool (10000 = as large as the pool).
    pub largest_bps: u32,
    /// All positions of this ticker together, as a share of its pool.
    pub total_bps: u32,
    /// Longs minus shorts of this ticker, either way, as a share of its pool.
    pub net_bps: u32,
    /// For these three shares a pool counts up to this many USDC. Anybody can make a pool larger, and the exchanges that the price
    /// is read from don't get any deeper by that.
    pub counted: i128,
}

/// Sums over all open positions of one ticker on one side.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Side {
    pub size: i128,
    pub units: i128,
    pub stake: i128,
    pub max_win: i128,
    /// Sum of size times the time it was opened, for the hourly fee that has built up.
    pub size_time: i128,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Book {
    pub long: Side,
    pub short: Side,
}

/// One ticker's pool. It is the other side of that ticker's positions and of no others.
///
/// Every USDC the contract holds is in exactly one of `usdc`, `stakes` and `waiting` of one pool, or owed to somebody who couldn't
/// receive it (`owed`).
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Pool {
    /// The pool's own money: it pays winners and keeps what losers lose.
    pub usdc: i128,
    /// The part of it that open positions could win. Never more than `usdc`.
    pub locked: i128,
    pub shares: i128,
    /// What stands behind the open positions.
    pub stakes: i128,
    /// Orders that aren't filled and deposits that aren't settled yet.
    pub waiting: i128,
    /// All fees that came into it so far, less what went to those who brought the ticks. Only a count: the money is in `usdc`.
    /// A position that lost all of its stake pays no fee, but who closed it is paid, so this can go down a little.
    pub fees: i128,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum State {
    /// Asked for: fills at the first tick after `asked`.
    Waiting = 0,
    /// A limit order whose price hasn't come.
    Resting = 1,
    Open = 2,
    Closed = 3,
    Liquidated = 4,
    /// Never opened: the stake went back in full.
    Back = 5,
}

/// Why a position ended, or why an order or a request to the pool came back.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Why {
    Running = 0,
    /// The price was worse than the order's limit, or the pool's worse than what was asked for at least.
    Limit = 1,
    /// No good tick came in time, or the limit order ran out.
    NoTick = 2,
    /// The pool has no room for it.
    Full = 3,
    /// The price was already past its take profit or stop loss.
    Exits = 4,
    Cancelled = 5,
    /// Its owner closed it.
    Asked = 6,
    Take = 7,
    Stop = 8,
    /// It won the most it can.
    MaxWin = 9,
    Line = 10,
    /// It was asked to be closed and there was no price for more than 7 days: the stake went back as it was.
    Refund = 11,
    /// New positions were stopped, or its leverage isn't allowed any more, before it opened.
    Stopped = 12,
    /// That USDC is locked behind open positions, so it can't leave the pool now.
    Locked = 13,
}

/// One position, from the order to its end. Money has 7 decimals, prices 14, times are unix seconds.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Position {
    pub id: u64,
    pub owner: Address,
    pub ticker: Symbol,
    pub long: bool,
    pub state: State,
    pub why: Why,
    /// As ordered, in hundredths.
    pub leverage: u32,
    /// All USDC its owner put in.
    pub put: i128,
    /// What stands behind it now: `put` without the opening fee and without the parts that were closed.
    pub stake: i128,
    /// USD at the opening price.
    pub size: i128,
    /// `size` divided by `entry`, with 14 decimals.
    pub units: i128,
    pub entry: i128,
    /// The worst opening price its owner accepts, 0 for any.
    pub limit: i128,
    /// 0 for none.
    pub take: i128,
    pub stop: i128,
    /// The most it can win; locked in the pool.
    pub max_win: i128,
    /// Both as the market had them when this was ordered: a later change can't make the opening or a close any worse.
    pub tolerance_bps: u32,
    pub spread_bps: u32,
    /// Time of the ledger that took the last request, to open or to close.
    pub asked: u64,
    /// A limit order waits until then. 0 for a market order.
    pub until: u64,
    /// The share that is asked to be closed. 0: none.
    pub closing_bps: u32,
    /// Time of the ledger that took the first request of the close that is still waiting: asking again doesn't change it. 0: none.
    pub close_since: u64,
    /// Time of the ledger that set `take` and `stop`.
    pub exits_since: u64,
    /// Time of the tick it opened at.
    pub opened: u64,
    /// Price and time of the last tick that closed it or a part of it.
    pub exit: i128,
    pub ended: u64,
    /// All USDC that went to its owner.
    pub paid: i128,
    /// All fees it paid.
    pub fees: i128,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Lp {
    pub shares: i128,
    /// Time of the last deposit.
    pub since: u64,
}

/// What somebody asked of a pool: a deposit has `usdc`, a withdrawal has `shares`, and the other one is 0.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Ask {
    /// Time of the ledger that took it. It settles at the first tick after that.
    pub asked: u64,
    pub usdc: i128,
    pub shares: i128,
    /// The fewest shares for the USDC, or the least USDC for the shares. Else everything goes back.
    pub least: i128,
}

#[contracttype]
#[derive(Clone)]
pub enum Key {
    Config,
    Keys,
    Stopped,
    NextId,
    Tickers,
    Market(Symbol),
    Book(Symbol),
    Pool(Symbol),
    Position(u64),
    /// Ids of a trader's orders and open positions.
    Active(Address),
    /// The newest ids of those that ended, newest first.
    Past(Address),
    Lp(Symbol, Address),
    Ask(Symbol, Address),
    Owed(Address),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Error {
    UnknownMarket = 1,
    /// No new positions, here or at all.
    Stopped = 2,
    BadStake = 3,
    BadLeverage = 4,
    /// Prices of an order that can't be: a limit order without a limit, a take profit on the wrong side of the stop loss.
    BadPrices = 5,
    TooMany = 6,
    /// The pool has no room for this size now.
    Full = 7,
    UnknownPosition = 8,
    /// It isn't in a state where this can be done.
    WrongState = 9,
    /// A close is waiting for its tick already.
    Closing = 10,
    BadShare = 11,
    /// Its tick can still come.
    TooEarly = 12,
    /// Its tick didn't come in time: `ask_again` or `cancel`.
    TooLate = 13,
    /// Not the first tick after the request.
    WrongTick = 14,
    /// Older than 30 s, or too far ahead.
    NotFresh = 15,
    UnknownReporter = 16,
    /// The same reporter twice in one tick.
    Repeat = 17,
    /// Until 15 s after a tick all reports have to be there.
    TwoTooEarly = 18,
    /// No two exchanges agree on this ticker.
    NoPrice = 19,
    /// The limit, the exit or the line isn't reached.
    NotReached = 20,
    /// The two ticks of a liquidation have to be 10 to 60 s apart.
    NotApart = 21,
    BadAmount = 22,
    /// A request to this pool is still waiting for its tick.
    AskedAlready = 23,
    /// Nothing was asked of this pool.
    NotAsked = 24,
    /// Shares can leave an hour after the last deposit.
    LpWait = 25,
    NothingOwed = 26,
    CannotReceive = 27,
    BadMarket = 28,
    /// No new keys are announced, or the list names others by now.
    NothingNew = 29,
}

#[contractevent(topics = ["mochlos", "trade_ask"])]
pub struct Asked {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub ticker: Symbol,
    pub long: bool,
    pub stake: i128,
    pub leverage: u32,
    pub limit: i128,
}

#[contractevent(topics = ["mochlos", "trade_open"])]
pub struct Opened {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub ticker: Symbol,
    pub long: bool,
    pub size: i128,
    pub entry: i128,
    pub at: u64,
}

/// An order that never opened; its stake went back.
#[contractevent(topics = ["mochlos", "trade_back"])]
pub struct GivenBack {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub why: Why,
    pub usdc: i128,
}

#[contractevent(topics = ["mochlos", "trade_close_ask"])]
pub struct CloseAsked {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub share_bps: u32,
}

/// A position or a part of it closed.
#[contractevent(topics = ["mochlos", "trade_close"])]
pub struct Closed {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub ticker: Symbol,
    pub why: Why,
    pub size: i128,
    pub price: i128,
    pub at: u64,
    pub profit: i128,
    pub fees: i128,
    pub usdc: i128,
}

#[contractevent(topics = ["mochlos", "trade_change"])]
pub struct Changed {
    #[topic]
    pub owner: Address,
    pub id: u64,
    pub stake: i128,
    pub take: i128,
    pub stop: i128,
}

/// A payout couldn't be sent and is owed to its owner.
#[contractevent(topics = ["mochlos", "trade_owed"])]
pub struct NowOwed {
    #[topic]
    pub owner: Address,
    pub usdc: i128,
}

#[contractevent(topics = ["mochlos", "trade_owed_paid"])]
pub struct OwedPaid {
    #[topic]
    pub owner: Address,
    pub usdc: i128,
}

/// A request to a ticker's pool: `usdc` for shares, or `shares` for USDC.
#[contractevent(topics = ["mochlos", "trade_pool_ask"])]
pub struct PoolAsked {
    #[topic]
    pub lp: Address,
    pub ticker: Symbol,
    pub usdc: i128,
    pub shares: i128,
    pub least: i128,
}

/// A request that came to nothing. The USDC went back, the shares never left.
#[contractevent(topics = ["mochlos", "trade_pool_back"])]
pub struct PoolBack {
    #[topic]
    pub lp: Address,
    pub ticker: Symbol,
    pub why: Why,
    pub usdc: i128,
    pub shares: i128,
}

#[contractevent(topics = ["mochlos", "trade_pool"])]
pub struct PoolMoved {
    #[topic]
    pub lp: Address,
    pub ticker: Symbol,
    pub usdc: i128,
    pub shares: i128,
}

#[contractevent(topics = ["mochlos", "trade_market"])]
pub struct MarketSet {
    #[topic]
    pub ticker: Symbol,
    pub market: Market,
}

/// Other keys were announced (`from`: when they can take over), or the announcement was dropped (`from` is 0).
#[contractevent(topics = ["mochlos", "trade_keys_next"])]
pub struct KeysAnnounced {
    pub next: Vec<Signer>,
    pub from: u64,
}

#[contractevent(topics = ["mochlos", "trade_keys"])]
pub struct KeysChanged {
    pub now: Vec<Signer>,
}

#[contractevent(topics = ["mochlos", "trade_stop"])]
pub struct StoppedNew {
    pub stopped: bool,
}
