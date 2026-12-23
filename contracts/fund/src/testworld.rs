//! Test world: Blend's real v2 wasm (comet, emitter, factory, backstop, pool;
//! contracts/vendor/blend) inside the Soroban test host, with a long and an
//! inverse fund on top. Only the Reflector feed is a test stand-in, so tests can
//! move prices and the clock. Shared by the fund and the stress tests; each
//! provides `fund_api`.
use super::fund_api::{blend, Config, Error, Fund, FundClient};
use blend::Request;
use mochlos_common::testfeed::{TestFeed, TestFeedClient};
use mochlos_desk::{Desk, DeskClient};
use mochlos_oracle_adapter::{OracleAdapter, Source};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, String,
};

mod comet {
    soroban_sdk::contractimport!(file = "../vendor/blend/comet.wasm");
}
mod emitter {
    soroban_sdk::contractimport!(file = "../vendor/blend/emitter.wasm");
}
mod factory {
    soroban_sdk::contractimport!(file = "../vendor/blend/poolFactoryV2.wasm");
}
mod backstop {
    soroban_sdk::contractimport!(file = "../vendor/blend/backstopV2.wasm");
}

pub const T0: u64 = 1_800_000_000;
pub const XLM_P: i128 = 12_000_000_000_000; // $0.12
pub const USD_P: i128 = 100_000_000_000_000; // $1.00
pub const U: i128 = 10_000_000; // 1.0 with 7 decimals

pub fn err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

pub struct World {
    pub env: Env,
    pub admin: Address,
    pub feed: TestFeedClient<'static>,
    pub pool: blend::Client<'static>,
    pub desk: DeskClient<'static>,
    pub usdc: Address,
    pub xlm: Address,
    pub long: FundClient<'static>,
    pub short: FundClient<'static>,
}

pub fn reserve_cfg(cf: u32, lf: u32) -> blend::ReserveConfig {
    blend::ReserveConfig {
        index: 0,
        decimals: 7,
        c_factor: cf,
        l_factor: lf,
        util: 6_000_000,
        max_util: 9_500_000,
        r_base: 5_000,
        r_one: 300_000,
        r_two: 2_000_000,
        r_three: 10_000_000,
        reactivity: 50,
        supply_cap: i128::MAX,
        enabled: true,
    }
}

pub fn mint(env: &Env, token: &Address, to: &Address, amount: i128) {
    StellarAssetClient::new(env, token).mint(to, &amount);
}

/// Blend itself, before any pool: comet, emitter, factory and backstop, and the backstop money for one pool.
pub struct Chain {
    pub env: Env,
    pub admin: Address,
    pub usdc: Address,
    factory: Address,
    backstop: Address,
    comet: Address,
}

pub fn token(env: &Env, admin: &Address) -> Address {
    env.register_stellar_asset_contract_v2(admin.clone()).address()
}

pub fn chain() -> Chain {
    let env = Env::default();
    env.mock_all_auths_allowing_non_root_auth();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().set_timestamp(T0);
    env.ledger().set_sequence_number(1_000);
    env.ledger().set_min_persistent_entry_ttl(500_000);
    env.ledger().set_min_temp_entry_ttl(500_000);
    env.ledger().set_max_entry_ttl(3_000_000);

    let admin = Address::generate(&env);
    let blnd = token(&env, &admin);
    let busd = token(&env, &admin);
    let usdc = token(&env, &admin);

    // backstop LP (comet 80/20)
    mint(&env, &blnd, &admin, 5_000_000 * U);
    mint(&env, &busd, &admin, 125_000 * U);
    let comet_id = env.register(comet::WASM, ());
    let comet = comet::Client::new(&env, &comet_id);
    comet.init(
        &admin,
        &soroban_sdk::vec![&env, blnd.clone(), busd.clone()],
        &soroban_sdk::vec![&env, 8_000_000i128, 2_000_000i128],
        &soroban_sdk::vec![&env, 500_000 * U, 12_500 * U],
        &30_000,
    );

    // emitter, factory, backstop
    let backstop_id = Address::generate(&env);
    let emitter_id = env.register(emitter::WASM, ());
    emitter::Client::new(&env, &emitter_id).initialize(&blnd, &backstop_id, &comet_id);
    let pool_hash = env.deployer().upload_contract_wasm(blend::WASM);
    let factory_id = env.register(
        factory::WASM,
        (factory::PoolInitMeta { backstop: backstop_id.clone(), blnd_id: blnd.clone(), pool_hash },),
    );
    env.register_at(
        &backstop_id,
        backstop::WASM,
        (
            comet_id.clone(),
            emitter_id.clone(),
            blnd.clone(),
            busd.clone(),
            factory_id.clone(),
            soroban_sdk::Vec::<(Address, i128)>::new(&env),
        ),
    );
    Chain { env, admin, usdc, factory: factory_id, backstop: backstop_id, comet: comet_id }
}

impl Chain {
    /// An active pool of our own on `oracle`, with a reserve for each (token, c_factor, l_factor).
    pub fn pool(&self, oracle: &Address, reserves: &[(&Address, u32, u32)]) -> blend::Client<'static> {
        let env = &self.env;
        let id = factory::Client::new(env, &self.factory).deploy(
            &self.admin,
            &String::from_str(env, "Mochlos test"),
            &BytesN::from_array(env, &[7; 32]),
            oracle,
            &1_000_000,
            &6,
            &0,
        );
        let pool = blend::Client::new(env, &id);
        for (t, cf, lf) in reserves {
            pool.queue_set_reserve(t, &reserve_cfg(*cf, *lf));
            pool.set_reserve(t);
        }
        let lp = comet::Client::new(env, &self.comet).balance(&self.admin);
        backstop::Client::new(env, &self.backstop).deposit(&self.admin, &id, &lp);
        pool.set_status(&0);
        pool
    }
}

pub fn world() -> World {
    let c = chain();
    let (env, admin, usdc) = (c.env.clone(), c.admin.clone(), c.usdc.clone());
    let xlm = token(&env, &admin);

    // Reflector stand-in + adapter
    let feed_id = env.register(TestFeed, ());
    let feed = TestFeedClient::new(&env, &feed_id);
    feed.set(&symbol_short!("XLM"), &XLM_P);
    feed.set(&symbol_short!("USDC"), &USD_P);
    let oracle = env.register(
        OracleAdapter,
        (soroban_sdk::vec![
            &env,
            Source { token: xlm.clone(), feed: feed_id.clone(), symbol: symbol_short!("XLM") },
            Source { token: usdc.clone(), feed: feed_id.clone(), symbol: symbol_short!("USDC") },
        ],),
    );

    let pool = c.pool(&oracle, &[(&usdc, 9_500_000, 10_000_000), (&xlm, 8_000_000, 8_500_000)]);
    let pool_id = pool.address.clone();

    // lenders
    mint(&env, &usdc, &admin, 1_000_000 * U);
    mint(&env, &xlm, &admin, 10_000_000 * U);
    pool.submit(
        &admin,
        &admin,
        &admin,
        &soroban_sdk::vec![
            &env,
            Request { address: usdc.clone(), amount: 500_000 * U, request_type: 0 },
            Request { address: xlm.clone(), amount: 5_000_000 * U, request_type: 0 },
        ],
    );

    // desk
    let desk_id = env.register(Desk, (admin.clone(), oracle.clone(), 10u32, 900u64));
    let desk = DeskClient::new(&env, &desk_id);
    desk.add_token(&usdc);
    desk.add_token(&xlm);
    desk.deposit(&usdc, &(400_000 * U));
    desk.deposit(&xlm, &(4_000_000 * U));

    let config = |long: bool| Config {
        admin: admin.clone(),
        pool: pool_id.clone(),
        desk: desk_id.clone(),
        oracle: oracle.clone(),
        usdc: usdc.clone(),
        collateral: if long { xlm.clone() } else { usdc.clone() },
        debt: if long { usdc.clone() } else { xlm.clone() },
        long,
        target: if long { 30_000_000 } else { 20_000_000 },
        band_lo: if long { 28_500_000 } else { 19_000_000 },
        band_hi: if long { 31_500_000 } else { 21_000_000 },
        ripcord: if long { 36_000_000 } else { 24_000_000 },
        bounty_bps: 10,
        crank_bps: 20,
        period: 600,
        min_drift_bps: 25,
        max_age: 900,
        name: String::from_str(&env, if long { "Mochlos 3x XLM" } else { "Mochlos -2x XLM" }),
        symbol: String::from_str(&env, if long { "XLM3L" } else { "XLM2S" }),
    };
    let long = FundClient::new(&env, &env.register(Fund, (config(true),)));
    let short = FundClient::new(&env, &env.register(Fund, (config(false),)));
    World { env, admin, feed, pool, desk, usdc, xlm, long, short }
}

impl World {
    pub fn user(&self, usdc: i128) -> Address {
        let u = Address::generate(&self.env);
        mint(&self.env, &self.usdc, &u, usdc);
        u
    }
    pub fn price(&self, p: i128) {
        self.feed.set(&symbol_short!("XLM"), &p);
        self.feed.set(&symbol_short!("USDC"), &USD_P);
    }
    pub fn later(&self, secs: u64) {
        let t = self.env.ledger().timestamp() + secs;
        self.env.ledger().set_timestamp(t);
        let s = self.env.ledger().sequence() + (secs / 5) as u32;
        self.env.ledger().set_sequence_number(s);
    }
    pub fn usdc_of(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usdc).balance(a)
    }
}
