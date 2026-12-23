//! With all 200 notes open every call still has to fit into one Stellar transaction: a full vault that couldn't settle would
//! stay full.
//!
//! Measured on the built contract, not on the Rust code, so the file has to be there first:
//! `stellar contract build --package mochlos-notes`, then `cargo test -p mochlos-notes --lib -- --ignored`.
extern crate std;
use super::owed_test::*;
use super::*;
use soroban_sdk::{testutils::Ledger, xdr::ToXdr};

/// Testnet's limits on Dec 23 2026 (`stellar network settings`).
const INSTRUCTIONS: i64 = 400_000_000;
const MEMORY: i64 = 41_943_040;
const ENTRY: usize = 65_536;

#[test]
#[ignore = "needs the built wasm"]
fn a_full_vault_still_fits_into_a_transaction() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/wasm32v1-none/release/mochlos_notes.wasm");
    let wasm = std::fs::read(path).expect("build the contract first");
    let w = world_of(Some(&wasm));
    let owner = w.owner(1);
    w.mint(&owner, 100_000 * U);
    w.mint(&w.lp, 100_000 * U);
    w.notes.deposit(&w.lp, &(50_000 * U));
    let notes: std::vec::Vec<Note> = (0..199).map(|_| w.buy(&owner, 100)).collect();

    let look = |what: &str| {
        let r = w.env.cost_estimate().resources();
        std::println!("{what:>28}: {:>6.1}M instructions, {:>5.1} MB", r.instructions as f64 / 1e6, r.mem_bytes as f64 / 1e6);
        assert!(r.instructions * 2 < INSTRUCTIONS, "{what} takes more than half of a transaction");
        assert!(r.mem_bytes * 2 < MEMORY, "{what} takes more than half of the memory");
    };
    w.buy(&owner, 100);
    assert_eq!(w.notes.vault().open_notes, MAX_OPEN);
    look("vault");
    w.notes.open_notes();
    look("open_notes");
    w.notes.deposit(&w.lp, &U);
    look("deposit");
    w.notes.withdraw(&w.lp, &U);
    look("withdraw");

    let size = w.env.as_contract(&w.notes.address, || open(&w.env).to_xdr(&w.env).len() as usize);
    std::println!("{:>28}: {size} bytes of {ENTRY}", "the list of 200");
    assert!(size * 2 < ENTRY);

    w.at(notes[0].expiry, XAU * 120 / 100);
    w.notes.settle(&notes[0].id);
    look("settle, one of 200");
    w.notes.buy(&owner, &G, &true, &30_000_000, &1_000, &(100 * U), &3_600, &(1_000 * U));
    look("buy, the 200th");
    let one_more = w.notes.try_buy(&owner, &G, &true, &30_000_000, &1_000, &(100 * U), &3_600, &(1_000 * U));
    assert_eq!(one_more, Err(Ok(err(Error::VaultFull))));

    // no price at all for a week
    let last = w.notes.open_notes().last().unwrap();
    let n = w.notes.note(&last);
    w.env.ledger().set_timestamp(n.expiry + REFUND_AFTER);
    w.notes.refund(&last);
    look("refund, one of 200");
}
