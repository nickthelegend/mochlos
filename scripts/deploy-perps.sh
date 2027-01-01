#!/usr/bin/env bash
# Deploys the second version of Trade: 40 markets, up to 50x, five reporters. Idempotent. The first version stays as it is
# (`trade_v1`, `ticks_v1` in deployments/testnet.json), with its own tick server, its own keeper and its own pool.
# Before: `deploy/up.sh perps-ticks` makes the reporters' keys on the server; their public halves stand below.
# Afterwards: commit deployments/, then `deploy/up.sh perps-ticks …` and `deploy/up.sh perps-keeper …`. A tick is signed for this one contract.
source "$(dirname "$0")/lib.sh"
admin=$(addr "$ADMIN")
# test USDC, bought with packages/keeper/drill/pool-money.ts
deposit=${DEPOSIT:-3000000000000}
# built from a clean commit with `pnpm verify:code`, which builds them into this folder
built=${BUILT:-$ROOT/target/verify/now}
declare -a names=(KRAKEN GATE HYPERLIQUID ASTER RAYDIUM)
declare -a keys=(
  GCRE26RPP2OW2RVEFR2KEQMHVVLEWSAPBDC5WP2KEGIOMAIIK7YCUKAI
  GBPKWHDFODLFD3PREJBH3OAYNJOLWNADWI2X5IZ4DOCZEDYM47WFGG3C
  GBW42EZOBSGTJKDZ43RBA64NIBSQ2BY3E3A5F2DTAU675KRVU6DXUV3Z
  GDTRWPVTD6UYLCGOHAFFWNDRND2VM2K3MJVMPK6ATIYEAHGUM45ADBSC
  GD4S2ZUXD3VVQBYIAY7XU352SC2UZURSZ5LZRS7TXCNAGSXRTJHPT6FB
)
# a G… address holds 32 bytes after its first
hex() { python3 -c 'import base64,sys; print(base64.b32decode(sys.argv[1])[1:33].hex())' "$1"; }
deploy() { # <key in testnet.json> <label> <wasm> args...
  local key=$1 label=$2 wasm=$built/$3.wasm id
  shift 3
  [ -n "$(get "$key")" ] && return
  id=$(send "$label" contract deploy --network $NET --source-account "$ADMIN" --wasm "$wasm" -- "$@")
  [[ "$id" =~ ^C[A-Z2-7]{55}$ ]] || { echo "no contract address: $id" >&2; exit 1; }
  [ "$(stellar contract fetch --network $NET --id "$id" 2>/dev/null | shasum -a 256 | cut -d' ' -f1)" = "$(shasum -a 256 "$wasm" | cut -d' ' -f1)" ] || { echo "$id holds other code than $wasm" >&2; exit 1; }
  put "$key" "$id"
}

if [ -z "$(get trade_v1)" ]; then
  put trade_v1 "$(get trade)"
  put ticks_v1 "$(get ticks)"
  put trade ""
fi
list="[$(for i in "${!names[@]}"; do printf '%s["%s","%s"]' "$([ "$i" = 0 ] || echo ,)" "${names[$i]}" "$(hex "${keys[$i]}")"; done)]"
deploy reporters "deploy the list of reporters" mochlos_reporters --admin "$admin" --reporters "$list"
deploy trade "deploy Trade, 40 markets" mochlos_trade --admin "$admin" --usdc "$(get token_USDC)" --feed "$(get reporters)"
trade=$(get trade)
echo "trade $trade"
put ticks "https://mochlos-api.201-18-198-162.sslip.io/api/perps/ticks"
node "$ROOT/scripts/sync-deployment.mjs"
bash "$ROOT/scripts/perps-markets.sh"
# with nothing open it is done in the same call; the first deposit has nobody else's price to fear, so it names no least amount
if [ "$(view "$trade" -- lp --lp "$admin" | jq -r .shares)" = 0 ]; then
  has=$(view "$(get token_USDC)" -- balance --id "$admin" | tr -d '"')
  ((has >= deposit)) || { echo "the admin has $((has / 10000000)) USDC, not $((deposit / 10000000))" >&2; exit 1; }
  invoke "Trade's pool: we deposit $((deposit / 10000000)) USDC" "$ADMIN" "$trade" -- ask_deposit --lp "$admin" --usdc "$deposit" --least 0 >/dev/null
fi
view "$trade" -- pool
