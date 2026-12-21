//! Mochlos lens: many contract reads in one simulation, so the app can paint
//! every fund, market and open note with a single RPC call.
//!
//! It holds nothing and may do nothing: no storage, no admin, no authority. A
//! call that needs somebody's signature fails here like it would anywhere else.
#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, Error, Symbol, Val, Vec};

#[contracttype]
#[derive(Clone, Debug)]
pub struct Call {
    pub contract: Address,
    pub func: Symbol,
    pub args: Vec<Val>,
}

#[contract]
pub struct Lens;

#[contractimpl]
impl Lens {
    /// Runs every call. A result is `[value]`, or `[]` when that call failed.
    pub fn read(env: Env, calls: Vec<Call>) -> Vec<Vec<Val>> {
        let mut out = Vec::new(&env);
        for c in calls.iter() {
            let mut one = Vec::new(&env);
            if let Ok(Ok(v)) = env.try_invoke_contract::<Val, Error>(&c.contract, &c.func, c.args) {
                one.push_back(v);
            }
            out.push_back(one);
        }
        out
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use mochlos_common::{
        testfeed::{TestFeed, TestFeedClient},
        Asset, PriceData,
    };
    use soroban_sdk::{symbol_short, testutils::Ledger, vec, IntoVal, TryFromVal};

    #[test]
    fn reads_many_and_survives_a_failing_call() {
        let env = Env::default();
        env.ledger().with_mut(|l| l.timestamp = 1_800_000_000);
        let feed = env.register(TestFeed, ());
        TestFeedClient::new(&env, &feed).set(&symbol_short!("XLM"), &12);
        let lens = LensClient::new(&env, &env.register(Lens, ()));
        let call = |func: Symbol, args: Vec<Val>| Call { contract: feed.clone(), func, args };
        let xlm: Val = Asset::Other(symbol_short!("XLM")).into_val(&env);
        let got = lens.read(&vec![
            &env,
            call(symbol_short!("decimals"), vec![&env]),
            call(symbol_short!("nope"), vec![&env]),
            call(symbol_short!("lastprice"), vec![&env, xlm]),
        ]);
        assert_eq!(got.len(), 3);
        assert_eq!(u32::try_from_val(&env, &got.get_unchecked(0).get_unchecked(0)).unwrap(), 14);
        assert!(got.get_unchecked(1).is_empty());
        let p = Option::<PriceData>::try_from_val(&env, &got.get_unchecked(2).get_unchecked(0)).unwrap().unwrap();
        assert_eq!(p.price, 12);
    }
}
