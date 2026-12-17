# For judges: verify Mochlos in one command

```bash
pnpm verify          # = bash scripts/verify.sh
```

It needs Rust with `wasm32v1-none`, Node 22+ and pnpm, but no keys. It runs four checks:

1. **Blend wasm.** The vendored Blend v2 wasm matches `SHA256SUMS`. These are the hashes Blend
   publishes in `blend-utils/testnet.contracts.json`.
2. **Contract tests.** `cargo test` runs the fund tests against **Blend's real pool, backstop, factory,
   emitter and comet wasm** in the Soroban host (see TESTING.md for counts).
3. **SDK unit tests.**
4. **Live testnet reads** (`packages/keeper/src/verify-live.ts`), which use no keys and send no
   transactions:
   - the pool is active and its oracle is our adapter;
   - the adapter returns exactly Reflector's XLM and XAU prices;
   - each fund reports NAV, leverage and price freshness;
   - the writer vault holds at least what it has locked.

To go further:

- `pnpm test:testnet` makes real transactions with fresh friendbot accounts. It buys USDC on the testnet
  DEX, mints and redeems every fund, and buys a 10-minute note, waits for Reflector's expiry slot and
  settles it. Expect about 25 minutes.
- `pnpm keeper --dry-run` shows what a keeper would do right now.
- `pnpm agent "explain the 3x fund"` runs the Haiku explainer. It needs `ANTHROPIC_API_KEY`;
  otherwise it prints "Setup required".
- `node scripts/tx-table.mjs` re-checks every recorded tx on Horizon and rewrites `docs/TRANSACTIONS.md`.

What to look at, in order:

1. `docs/feasibility.md`: why Mochlos runs its own Blend instance, and what is ours on testnet.
2. `contracts/fund/src/lib.rs`, the `increase` and `decrease_raw` functions: the flash loan → desk →
   collateral path.
3. `contracts/notes/src/math.rs`: the on-chain Black-Scholes spread and realised volatility.
4. The README's claims table: every claim links to its transaction.
