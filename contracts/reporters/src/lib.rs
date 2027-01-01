//! Who signs the prices of Mochlos Trade: for every exchange that is read, its name and the public key of its reporter.
//!
//! The admin can write a new list. Trade doesn't take it over by itself: anybody announces it there, it counts a day later at
//! the earliest, and only if it still stands here then.
#![no_std]

use soroban_sdk::{contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address, BytesN, Env, Symbol, Vec};

/// Two have to agree on a price, so one could be missing. Every report is checked in each transaction, so they can't be many.
const COUNT: core::ops::RangeInclusive<u32> = 3..=7;
const DAY: u32 = 17_280;

/// The same fields as in the stock feed, so that Trade can read either one.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reporter {
    /// The exchange it reads.
    pub name: Symbol,
    /// Its ed25519 public key.
    pub key: BytesN<32>,
    /// Always 0 here.
    pub last: u64,
}

#[contracttype]
enum Key {
    Admin,
    Reporters,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Error {
    /// Fewer than three or more than seven.
    BadCount = 1,
    /// Two of them share a name or a key.
    SameReporter = 2,
}

#[contractevent(topics = ["mochlos", "reporters"])]
pub struct Listed {
    pub reporters: Vec<Reporter>,
}

#[contract]
pub struct Reporters;

#[contractimpl]
impl Reporters {
    pub fn __constructor(env: Env, admin: Address, reporters: Vec<(Symbol, BytesN<32>)>) {
        env.storage().instance().set(&Key::Admin, &admin);
        write(&env, reporters);
    }

    pub fn reporters(env: Env) -> Vec<Reporter> {
        env.storage().instance().get(&Key::Reporters).unwrap()
    }

    pub fn admin(env: Env) -> Address {
        env.storage().instance().get(&Key::Admin).unwrap()
    }

    /// A new list in place of the old one.
    pub fn set_reporters(env: Env, reporters: Vec<(Symbol, BytesN<32>)>) {
        Self::admin(env.clone()).require_auth();
        write(&env, reporters);
    }
}

fn write(env: &Env, reporters: Vec<(Symbol, BytesN<32>)>) {
    if !COUNT.contains(&reporters.len()) {
        panic_with_error!(env, Error::BadCount);
    }
    let mut all: Vec<Reporter> = Vec::new(env);
    for (name, key) in reporters.iter() {
        if all.iter().any(|x| x.name == name || x.key == key) {
            panic_with_error!(env, Error::SameReporter);
        }
        all.push_back(Reporter { name, key, last: 0 });
    }
    env.storage().instance().set(&Key::Reporters, &all);
    env.storage().instance().extend_ttl(DAY, 31 * DAY);
    Listed { reporters: all }.publish(env);
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{symbol_short, testutils::Address as _, IntoVal};

    fn some(env: &Env, n: u8) -> Vec<(Symbol, BytesN<32>)> {
        let names = [symbol_short!("KRAKEN"), symbol_short!("GATE"), symbol_short!("ASTER"), symbol_short!("RAYDIUM"), symbol_short!("E"), symbol_short!("F"), symbol_short!("G"), symbol_short!("H")];
        Vec::from_iter(env, (0..n).map(|i| (names[i as usize].clone(), BytesN::from_array(env, &[i + 1; 32]))))
    }

    #[test]
    fn keeps_a_list_that_only_the_admin_changes() {
        let env = Env::default();
        let admin = Address::generate(&env);
        let c = ReportersClient::new(&env, &env.register(Reporters, (admin.clone(), some(&env, 5))));
        assert_eq!((c.reporters().len(), c.admin()), (5, admin.clone()));
        assert!(c.try_set_reporters(&some(&env, 3)).is_err(), "nobody signed");
        env.mock_all_auths();
        c.set_reporters(&some(&env, 3));
        assert_eq!(env.auths()[0].0, admin);
        assert_eq!(c.reporters().get(2).unwrap(), Reporter { name: symbol_short!("ASTER"), key: BytesN::from_array(&env, &[3; 32]), last: 0 });
    }

    #[test]
    fn refuses_twins_and_too_few_or_too_many() {
        let env = Env::default();
        env.mock_all_auths();
        let c = ReportersClient::new(&env, &env.register(Reporters, (Address::generate(&env), some(&env, 3))));
        for n in [0, 2, 8] {
            assert_eq!(c.try_set_reporters(&some(&env, n)).err().unwrap().unwrap(), Error::BadCount.into());
        }
        let mut twin = some(&env, 3);
        twin.set(2, (symbol_short!("ASTER"), BytesN::from_array(&env, &[1; 32])));
        assert_eq!(c.try_set_reporters(&twin).err().unwrap().unwrap(), Error::SameReporter.into());
        twin.set(2, (symbol_short!("GATE"), BytesN::from_array(&env, &[9; 32])));
        assert_eq!(c.try_set_reporters(&twin).err().unwrap().unwrap(), Error::SameReporter.into());
        assert_eq!(c.reporters().len(), 3);
        let _: soroban_sdk::Val = c.admin().into_val(&env);
    }
}
