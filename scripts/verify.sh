#!/usr/bin/env bash
# One-command verification for judges: contract tests (Blend's real wasm in the
# Soroban host), SDK unit tests, and read-only checks against the live testnet
# deployment (every contract answers, the pool is active, prices are Reflector's).
set -euo pipefail
cd "$(dirname "$0")/.."
command -v cargo >/dev/null || { echo "The contract tests need Rust: https://rustup.rs. Then open a new terminal and run this again." >&2; exit 1; }
sums() { if command -v shasum >/dev/null; then shasum -a 256 -c "$1"; else sha256sum -c "$1"; fi; }
echo "== 1/4 Blend wasm matches the hashes Blend publishes"
(cd contracts/vendor/blend && sums SHA256SUMS)
echo "== 2/4 contract tests (cargo test; the first time it compiles for a minute or two)"
log="$(mktemp)"
if ! (cd contracts && cargo test -q >"$log" 2>&1); then
  tail -40 "$log"; rm -f "$log"; echo "FAIL: cargo test (output above)" >&2; exit 1
fi
grep -E "^test result: .* [1-9][0-9]* passed" "$log"
echo "== 3/4 SDK and server unit tests"
pnpm install --frozen-lockfile >/dev/null
if ! pnpm test >"$log" 2>&1; then
  tail -40 "$log"; rm -f "$log"; echo "FAIL: unit tests (output above)" >&2; exit 1
fi
grep -E "Tests " "$log"; rm -f "$log"
echo "== 4/4 live testnet reads (no keys, no transactions)"
pnpm --filter @mochlos/keeper exec tsx src/verify-live.ts
