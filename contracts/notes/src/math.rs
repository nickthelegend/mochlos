//! Fixed-point math (18 decimals, "WAD") for pricing capped notes on chain:
//! ln, exp, sqrt, the normal CDF and Black-Scholes call/put spreads.

pub const WAD: i128 = 1_000_000_000_000_000_000;
pub const LN2: i128 = 693_147_180_559_945_309;
pub const SECONDS_PER_YEAR: i128 = 31_536_000;

pub fn mul(a: i128, b: i128) -> i128 {
    a * b / WAD
}

pub fn div(a: i128, b: i128) -> i128 {
    a * WAD / b
}

/// e^x.
pub fn exp(x: i128) -> i128 {
    if x < -42 * WAD {
        return 0;
    }
    assert!(x < 88 * WAD, "exp overflow");
    // x = k ln2 + r, |r| <= ln2 / 2
    let k = if x >= 0 { (x + LN2 / 2) / LN2 } else { (x - LN2 / 2) / LN2 };
    let r = x - k * LN2;
    let mut sum = WAD;
    let mut term = WAD;
    let mut n = 1;
    while n < 40 {
        term = term * r / WAD / n;
        if term == 0 {
            break;
        }
        sum += term;
        n += 1;
    }
    if k >= 0 {
        sum << k
    } else {
        sum >> (-k)
    }
}

/// Natural log, x > 0.
pub fn ln(x: i128) -> i128 {
    assert!(x > 0, "ln of non-positive");
    let mut m = x;
    let mut k: i128 = 0;
    while m >= 2 * WAD {
        m /= 2;
        k += 1;
    }
    while m < WAD {
        m *= 2;
        k -= 1;
    }
    // ln m = 2 atanh(z), z = (m-1)/(m+1) in [0, 1/3)
    let z = (m - WAD) * WAD / (m + WAD);
    let z2 = z * z / WAD;
    let mut term = z;
    let mut sum = 0;
    let mut n = 1;
    while term != 0 && n < 200 {
        sum += term / n;
        term = term * z2 / WAD;
        n += 2;
    }
    2 * sum + k * LN2
}

/// Square root of a WAD value.
pub fn sqrt(x: i128) -> i128 {
    assert!(x >= 0, "sqrt of negative");
    if x == 0 {
        return 0;
    }
    let n = (x as u128) * (WAD as u128);
    let mut r = 1u128 << ((128 - n.leading_zeros()) / 2 + 1);
    loop {
        let next = (r + n / r) / 2;
        if next >= r {
            break;
        }
        r = next;
    }
    r as i128
}

/// Standard normal CDF (Abramowitz & Stegun 7.1.26 for erf, |error| < 1.5e-7).
pub fn ncdf(x: i128) -> i128 {
    // beyond 10 sigma the tails are below 1e-23: saturate (also avoids overflow)
    if x > 10 * WAD {
        return WAD;
    }
    if x < -10 * WAD {
        return 0;
    }
    let y = x * 707_106_781_186_547_524 / WAD; // x / sqrt(2)
    let ay = y.abs();
    let t = div(WAD, WAD + mul(327_591_100_000_000_000, ay));
    let a1 = 254_829_592_000_000_000;
    let a2 = -284_496_736_000_000_000;
    let a3 = 1_421_413_741_000_000_000;
    let a4 = -1_453_152_027_000_000_000;
    let a5 = 1_061_405_429_000_000_000;
    let poly = mul(t, a1 + mul(t, a2 + mul(t, a3 + mul(t, a4 + mul(t, a5)))));
    let erf = WAD - mul(poly, exp(-mul(ay, ay)));
    let erf = if y < 0 { -erf } else { erf };
    (WAD + erf) / 2
}

/// Expected value of clamp(S_T/S_0 - 1, 0, cap) (up) or
/// clamp(1 - S_T/S_0, 0, cap) (down) for a driftless lognormal price with
/// annual volatility `vol` over `t` years, all WAD. This is a call (put)
/// spread divided by spot: the fair premium of a capped note per unit of
/// notional and leverage.
pub fn capped_move_value(vol: i128, t: i128, cap: i128, up: bool) -> i128 {
    let s = mul(vol, sqrt(t));
    assert!(s > 0, "zero variance");
    let half_var = mul(s, s) / 2;
    // at the money (K = S0)
    let d1a = div(half_var, s);
    let d2a = d1a - s;
    let v = if up {
        let k = WAD + cap;
        let d1b = div(-ln(k) + half_var, s);
        let d2b = d1b - s;
        let call_atm = ncdf(d1a) - ncdf(d2a);
        let call_k = ncdf(d1b) - mul(k, ncdf(d2b));
        call_atm - call_k
    } else {
        let k = WAD - cap;
        let d1b = div(-ln(k) + half_var, s);
        let d2b = d1b - s;
        let put_atm = ncdf(-d2a) - ncdf(-d1a);
        let put_k = mul(k, ncdf(-d2b)) - ncdf(-d1b);
        put_atm - put_k
    };
    v.max(0)
}

/// Annualised realised volatility from prices (newest first) and their
/// timestamps: sqrt(sum(log return^2) / sum(dt) * seconds per year).
/// Returns None with fewer than 3 points.
pub fn realised_vol(prices: &[(i128, u64)]) -> Option<i128> {
    if prices.len() < 3 {
        return None;
    }
    let mut sum_sq: i128 = 0;
    let mut sum_dt: i128 = 0;
    for i in 0..prices.len() - 1 {
        let (p_new, t_new) = prices[i];
        let (p_old, t_old) = prices[i + 1];
        if p_new <= 0 || p_old <= 0 || t_new <= t_old {
            continue;
        }
        let r = ln(p_new * WAD / p_old);
        sum_sq += mul(r, r);
        sum_dt += (t_new - t_old) as i128;
    }
    if sum_dt == 0 {
        return None;
    }
    // variance per second (WAD) * seconds per year
    let var_year = sum_sq * SECONDS_PER_YEAR / sum_dt;
    Some(sqrt(var_year))
}

#[cfg(test)]
mod tests {
    extern crate std;
    use super::*;

    fn close(a: i128, b: i128, tol: i128) -> bool {
        (a - b).abs() <= tol
    }

    #[test]
    fn exp_and_ln_round_trip() {
        assert!(close(exp(WAD), 2_718_281_828_459_045_235, 1_000));
        assert!(close(exp(-2 * WAD), 135_335_283_236_612_691, 1_000));
        assert!(close(ln(2 * WAD), LN2, 1_000));
        assert!(close(ln(WAD / 10), -2_302_585_092_994_045_684, 10_000));
        assert!(close(ln(exp(3 * WAD / 2)), 3 * WAD / 2, 10_000));
        assert!(close(sqrt(2 * WAD), 1_414_213_562_373_095_048, 2));
    }

    #[test]
    fn normal_cdf_matches_tables() {
        assert!(close(ncdf(0), WAD / 2, 1_000_000_000));
        assert!(close(ncdf(WAD), 841_344_746_068_542_948, 200_000_000_000)); // 1.5e-7
        assert!(close(ncdf(-196 * WAD / 100), 24_997_895_148_220_435, 200_000_000_000));
    }

    #[test]
    fn capped_call_spread_matches_black_scholes() {
        // vol 60%, 30 days, +30% cap. Reference (Black-Scholes, r=0, Python
        // math.erf): C(K=1)/S = 0.0685394, C(K=1.3)/S = 0.0054105,
        // spread = 0.0631289
        let t = 30 * WAD / 365;
        let v = capped_move_value(600_000_000_000_000_000, t, 300_000_000_000_000_000, true);
        assert!(close(v, 63_128_888_705_248_190, 1_000_000_000_000), "v {}", v);
        // the spread is worth less than the cap and more than zero
        assert!(v < 300_000_000_000_000_000 && v > 0);
        // down spread with the same cap is positive too
        let d = capped_move_value(600_000_000_000_000_000, t, 300_000_000_000_000_000, false);
        assert!(d > 0 && d < 300_000_000_000_000_000);
    }

    #[test]
    fn realised_vol_from_oracle_history() {
        // a price that alternates +1% / -1% every 300 s
        let mut v = std::vec::Vec::new();
        let mut p = 100 * WAD / 1_000_000;
        for i in 0..21u64 {
            v.push((p, 1_800_000_000 - i * 300));
            p = if i % 2 == 0 { p * 101 / 100 } else { p * 100 / 101 };
        }
        let vol = realised_vol(&v).unwrap();
        // ln(1.01) = 0.00995 per 300 s -> 0.00995 * sqrt(105120) = 3.226 (322.6%)
        assert!(close(vol, 3_226_000_000_000_000_000, 5_000_000_000_000_000), "vol {}", vol);
    }
}
