//! When two or three prices count as one, and which one is stored.

/// What the reports agreed on.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Agreed {
    pub price: i128,
    /// All three were there and each lies within 1% of the other two.
    pub all: bool,
}

/// Within 1% of each other, measured on the lower one. Both must be positive.
pub fn close(a: i128, b: i128) -> bool {
    (a - b).abs() * 100 <= a.min(b)
}

/// A report counts when it lies within 1% of at least one other. The result is the median of those that count: the
/// middle one of three, halfway between two. Fewer than two that count: `None`.
///
/// Because it is the median, one wrong reporter can never pull the result past the honest two while both of them count.
/// Next to a single honest one it can pull it by half a percent.
pub fn agree(prices: &mut [i128]) -> Option<Agreed> {
    prices.sort_unstable();
    match *prices {
        [a, b] if close(a, b) => Some(Agreed { price: between(a, b), all: false }),
        [a, b, c] => match (close(a, b), close(b, c)) {
            (true, true) => Some(Agreed { price: b, all: close(a, c) }),
            (true, false) => Some(Agreed { price: between(a, b), all: false }),
            (false, true) => Some(Agreed { price: between(b, c), all: false }),
            (false, false) => None,
        },
        _ => None,
    }
}

/// More than 15% away from the last stored price.
pub fn jumps(last: i128, now: i128) -> bool {
    (now - last).abs() * 100 > last * 15
}

fn between(low: i128, high: i128) -> i128 {
    low + (high - low) / 2
}
