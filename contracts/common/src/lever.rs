//! The lever: pure rebalance math, shared by the fund contract (which trades
//! on it) and the stress contract (which replays it over Reflector's price
//! history). One implementation, so the stress test shows what the fund does.
use crate::{mul_div_floor, BPS, SCALAR_7};

/// Leverage rules of one fund. Leverages are magnitudes with 7 decimals.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Rules {
    pub target: i128,
    pub band_lo: i128,
    pub band_hi: i128,
    pub ripcord: i128,
    /// Seconds after which a small drift may be re-centred too.
    pub period: u64,
    /// Smallest drift from target (bps of target) worth a scheduled re-centre.
    pub min_drift_bps: u32,
}

/// Why a crank is open.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Due {
    /// Past the ripcord: emergency delever.
    Ripcord,
    /// Leverage left the band.
    Band,
    /// Inside the band, but drifted and the period has passed.
    Schedule,
}

/// |exposure| / NAV with 7 decimals; 0 when there is no equity left.
pub fn leverage(exposure: i128, nav: i128) -> i128 {
    if nav > 0 {
        mul_div_floor(exposure, SCALAR_7, nav)
    } else {
        0
    }
}

/// Distance of `lev` from target, in bps of target.
pub fn drift_bps(lev: i128, target: i128) -> i128 {
    (lev - target).abs() * BPS / target
}

/// Whether anyone may crank the fund now, and why.
pub fn due(lev: i128, since_last: u64, r: &Rules) -> Option<Due> {
    if lev >= r.ripcord {
        return Some(Due::Ripcord);
    }
    if lev < r.band_lo || lev > r.band_hi {
        return Some(Due::Band);
    }
    if since_last >= r.period && drift_bps(lev, r.target) >= r.min_drift_bps as i128 {
        return Some(Due::Schedule);
    }
    None
}

/// The trade that brings `exposure` back to `target` x `nav`:
/// (grow?, USD value to trade).
pub fn gap(exposure: i128, nav: i128, target: i128) -> (bool, i128) {
    let want = mul_div_floor(nav, target, SCALAR_7);
    if exposure < want {
        (true, want - exposure)
    } else {
        (false, exposure - want)
    }
}

/// Caller's cut of a crank that trades `traded` USD.
pub fn cut(traded: i128, crank_bps: u32) -> i128 {
    mul_div_floor(traded, crank_bps as i128, BPS)
}

/// Swap output at the oracle price minus a fee (the desk's formula).
pub fn swap_out(amount_in: i128, p_in: i128, p_out: i128, fee_bps: u32) -> i128 {
    let gross = mul_div_floor(amount_in, p_in, p_out);
    mul_div_floor(gross, BPS - fee_bps as i128, BPS)
}
