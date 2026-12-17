# Shared helpers for the Mochlos testnet scripts (bash).
# Every transaction the scripts send is appended to deployments/testnet-txs.jsonl
# as {"label", "hash", "at"} so the README table can link each claim to stellar.expert.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEP="$ROOT/deployments/testnet.json"
TXLOG="$ROOT/deployments/testnet-txs.jsonl"
NET=testnet
ADMIN=${ADMIN:-mochlos-deployer}
ISSUER=${ISSUER:-mochlos-issuer}
WASM_DIR="$ROOT/target/wasm32v1-none/release"
BLEND_DIR="$ROOT/contracts/vendor/blend"
export STELLAR_NETWORK=$NET
[ -f "$DEP" ] || echo '{}' > "$DEP"

# reflector feeds on testnet
REFLECTOR_EXTERNAL=CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63
REFLECTOR_FX=CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W
# Circle's testnet USDC issuer and the native XLM SAC
USDC_ISSUER=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
XLM_SAC=CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC

get() { jq -r --arg k "$1" '.[$k] // empty' "$DEP"; }
put() { local t; t=$(mktemp); jq --arg k "$1" --arg v "$2" '.[$k]=$v' "$DEP" > "$t" && mv "$t" "$DEP"; }
addr() { stellar keys address "$1" 2>/dev/null; }

quiet() { grep -v -i -E 'dotenv|settings\]|^\s*\+|Add it to|^\s*$' || true; }

# log_tx <label> <stderr file>
log_tx() {
  local h
  h=$(grep -oE 'tx/[0-9a-f]{64}' "$2" | head -1 | cut -c4- || true)
  [ -n "$h" ] || h=$(grep -i 'hash' "$2" | grep -oE '[0-9a-f]{64}' | tail -1 || true)
  if [ -n "$h" ]; then
    printf '{"label":%s,"hash":"%s","at":"%s"}\n' "$(jq -Rn --arg s "$1" '$s')" "$h" "$(date -u +%FT%TZ)" >> "$TXLOG"
    echo "  tx $1: $h" >&2
  fi
}

# send <label> <stellar args...>: runs a sending stellar command, logs its tx, prints stdout
send() {
  local label=$1; shift
  local e; e=$(mktemp)
  local out
  if ! out=$(stellar "$@" 2>"$e"); then
    echo "FAILED: $label" >&2; quiet < "$e" >&2; rm -f "$e"; return 1
  fi
  log_tx "$label" "$e"; rm -f "$e"
  printf '%s\n' "$out" | quiet
}

# invoke <label> <source> <contract> -- fn args
invoke() {
  local label=$1 src=$2 id=$3; shift 3
  send "$label" contract invoke --network $NET --source-account "$src" --id "$id" "$@"
}

# view <contract> -- fn args (simulation only)
view() {
  local id=$1; shift
  stellar contract invoke --network $NET --source-account "$ADMIN" --send no --id "$id" "$@" 2>/dev/null
}
