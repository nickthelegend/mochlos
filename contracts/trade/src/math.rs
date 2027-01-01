//! The arithmetic of a position. Every rounding goes to the pool. The same
//! rules stand in packages/sdk/src/trade.ts; both are tested on the same cases.

/// Seconds between two ticks.
pub const TICK: u64 = 10;
/// A tick counts for a request when it is more than this many seconds later than the ledger that took it: so much may the
/// network's clock and the reporters' differ.
pub const LEAD: u64 = 2;
/// How long after its tick a request can be filled.
pub const WINDOW: u64 = 30;
/// Oldest tick for everything that isn't a request.
pub const FRESH: u64 = 30;
/// A tick may be this much later than the ledger's time, which is that of the last ledger and always some seconds behind.
pub const AHEAD: u64 = 10;
/// A tick without one of its reports counts only this many seconds later; until then all of them have to be there.
pub const ALL_THREE: u64 = 15;

/// A close that has waited this long takes prices that lie up to `WIDE_BPS` apart. Nothing else ever does.
pub const WIDE_AFTER: u64 = 600;
pub const WIDE_BPS: u32 = 100;
/// A close that found no price for so long gets its stake back as it is.
pub const REFUND_AFTER: u64 = 7 * 86_400;

/// Other reporters' keys are announced this long before they count, so that everybody can close first.
pub const NOTICE: u64 = 86_400;

pub const BPS: i128 = 10_000;
/// Opening and closing, each: 0.05% of the size.
pub const FEE_BPS: i128 = 5;
/// Holding: 0.005% of the size per hour, in millionths.
pub const HOUR_PPM: i128 = 50;
/// A position is past its line when what is left of its stake is 0.5% of its size or less.
pub const LINE_BPS: i128 = 50;
/// The most a position can win: 5 times its stake, or half its size if that is less.
pub const MAX_WIN: i128 = 5;
/// Units have 14 decimals: size (7) * SCALE / price (14).
pub const SCALE: i128 = 1_000_000_000_000_000_000_000;

pub fn floor(a: i128, b: i128, c: i128) -> i128 {
    let r = a.checked_mul(b).expect("overflow");
    r.div_euclid(c)
}

pub fn ceil(a: i128, b: i128, c: i128) -> i128 {
    -floor(-a, b, c)
}

/// The only tick a request can fill at.
pub fn first_tick(asked: u64) -> u64 {
    ((asked + LEAD) / TICK + 1) * TICK
}

/// USD at the opening price; leverage in hundredths.
pub fn size_of(stake: i128, leverage: u32) -> i128 {
    floor(stake, leverage as i128, 100)
}

pub fn fee(size: i128) -> i128 {
    ceil(size, FEE_BPS, BPS)
}

/// What holding `size` for so many seconds costs.
pub fn hold_fee(size: i128, seconds: u64) -> i128 {
    ceil(size, HOUR_PPM * seconds as i128, 3_600_000_000)
}

pub fn max_win(stake: i128, size: i128) -> i128 {
    (stake * MAX_WIN).min(size / 2)
}

/// The price a position opens at: the tick's, made worse by the spread.
pub fn entry(price: i128, long: bool, spread_bps: u32) -> i128 {
    if long {
        ceil(price, BPS + spread_bps as i128, BPS)
    } else {
        floor(price, BPS - spread_bps as i128, BPS)
    }
}

/// Rounded so that the pool never pays for the rounding.
pub fn units_of(size: i128, entry: i128, long: bool) -> i128 {
    if long {
        floor(size, SCALE, entry)
    } else {
        ceil(size, SCALE, entry)
    }
}

/// Profit in USD, below zero for a loss. `None` when the numbers are too large to be true.
pub fn profit(long: bool, size: i128, units: i128, price: i128) -> Option<i128> {
    let worth = units.checked_mul(price)?;
    Some(if long { worth.div_euclid(SCALE) - size } else { size + (-worth).div_euclid(SCALE) })
}

/// Whether `price` is as good for the opener as `limit` or better. 0 accepts any.
pub fn within(limit: i128, price: i128, long: bool) -> bool {
    limit == 0 || if long { price <= limit } else { price >= limit }
}

/// Up to `bps` of the lower one apart.
pub fn close(a: i128, b: i128, bps: u32) -> bool {
    (a - b).abs() * BPS <= a.min(b) * bps as i128
}

/// What two or three prices agree on. A price counts when it lies within the tolerance of at least one other. Three that count
/// give the middle one, two give both.
pub fn agree(prices: &mut [i128], bps: u32) -> Option<(i128, i128)> {
    prices.sort_unstable();
    match *prices {
        [a, b] if close(a, b, bps) => Some((a, b)),
        [a, b, c] => match (close(a, b, bps), close(b, c, bps)) {
            (true, true) => Some((b, b)),
            (true, false) => Some((a, b)),
            (false, true) => Some((b, c)),
            (false, false) => None,
        },
        _ => None,
    }
}
