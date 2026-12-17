# Blend v2 wasm (vendored, unmodified)

These are Blend Capital's own v2 contract binaries, fetched from Stellar testnet by wasm hash with
`stellar contract fetch --wasm-hash <hash> --network testnet` (see `scripts/fetch-blend-wasm.sh`).
Sources: https://github.com/blend-capital/blend-contracts-v2 (MIT, Copyright (c) 2026 Blend) for the
pool, factory, backstop and emitter; https://github.com/CometDEX/comet-contracts-v1 for comet and
cometFactory (see that repo for its license; we did not verify it). Hashes are listed in `SHA256SUMS` and match
Blend's own `testnet.contracts.json` in https://github.com/blend-capital/blend-utils.

Mochlos deploys its own instance of this code on testnet (factory, backstop, emitter, comet and one
pool) and uses the same files in its Rust tests. Nothing here is changed.
