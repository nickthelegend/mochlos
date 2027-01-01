#!/usr/bin/env bash
# Deploys Trade with a pool for each of the 40 markets, next to the one that is live. That one isn't touched. Idempotent.
#   scripts/deploy-pools.sh          listens to the same five reporters (`reporters`): `trade_pools` in deployments/testnet.json.
#                                    Its ticks come from our server once that signs for it too: deploy/up.sh perps-ticks, then pools-keeper.
#   scripts/deploy-pools.sh proof    a copy of the same code with reporters' keys of its own, made on this computer, in
#                                    deployments/pools-proof.json: for a run at real prices before the server signs for the other one.
# Built from a clean commit with `pnpm verify:code`. Test USDC: packages/keeper/drill/pool-money.ts
source "$(dirname "$0")/lib.sh"
built=${BUILT:-$ROOT/target/verify/now} what=${1:-live} keeper=$ROOT/packages/keeper label=""
usdc=$(get token_USDC) admin=$(addr "$ADMIN")
hex() { python3 -c 'import base64,sys; print(base64.b32decode(sys.argv[1])[1:33].hex())' "$1"; }
deploy() { # <key in the file> <label> <wasm> args...
  local key=$1 label=$2 wasm=$built/$3.wasm id
  shift 3
  [ -n "$(get "$key")" ] && return
  id=$(send "$label" contract deploy --network $NET --source-account "$ADMIN" --wasm "$wasm" -- "$@")
  [[ "$id" =~ ^C[A-Z2-7]{55}$ ]] || { echo "no contract address: $id" >&2; exit 1; }
  [ "$(stellar contract fetch --network $NET --id "$id" 2>/dev/null | shasum -a 256 | cut -d' ' -f1)" = "$(shasum -a 256 "$wasm" | cut -d' ' -f1)" ] || { echo "$id holds other code than $wasm" >&2; exit 1; }
  put "$key" "$id"
}

case $what in
  live) ;;
  proof)
    DEP=$ROOT/deployments/pools-proof.json label="proof copy: "
    [ -f "$DEP" ] || echo '{"what":"a copy of trade_pools with reporter keys of its own, for our run at real prices"}' > "$DEP"
    # only the public halves come out of this
    keys=$(cd "$ROOT/packages/reporter" && PERPS_KEYS=${PERPS_KEYS:-$ROOT/.keeper/pools-proof-reporters.json} npx tsx src/perps-ticks-cli.ts keys)
    list="[$(jq -r 'to_entries[] | "\(.key) \(.value)"' <<< "$keys" | while read -r name key; do printf '["%s","%s"],' "$name" "$(hex "$key")"; done | sed 's/,$//')]"
    deploy reporters "${label}the list of reporters" mochlos_reporters --admin "$admin" --reporters "$list"
    ;;
  *) echo "live or proof?" >&2; exit 1 ;;
esac
deploy trade_pools "${label}deploy Trade, a pool for each market" mochlos_trade --admin "$admin" --usdc "$usdc" --feed "$(get reporters)"
trade=$(get trade_pools)
echo "trade_pools $trade"
if [ "$what" = live ]; then
  put ticks_pools "https://mochlos-api.201-18-198-162.sslip.io/api/perps/pools/ticks"
  node "$ROOT/scripts/sync-deployment.mjs"
fi

have=$(view "$trade" -- markets)
while read -r m; do
  t=$(jq -r .ticker <<< "$m")
  [ "$(jq -cS --arg t "$t" '.[][0] | select(.ticker == $t)' <<< "$have")" = "$(jq -cS . <<< "$m")" ] && continue
  invoke "${label}$t up to $(jq -r '.max_leverage / 100' <<< "$m")x, with its own pool" "$ADMIN" "$trade" -- set_market --market "$m" </dev/null >/dev/null
done <<< "$(cd "$keeper" && npx tsx src/perps-markets.ts own)"

# with nothing open it is done in the same call; a first deposit has nobody else's price to fear, so it names no least amount
seeds=$(cd "$keeper" && npx tsx src/perps-markets.ts seeds)
have=$(view "$trade" -- markets)
empty() { [ "$(jq -r --arg t "$1" '.[] | select(.[0].ticker == $t) | .[2].shares' <<< "$have")" = 0 ]; }
need=0
while read -r t units; do if empty "$t"; then need=$((need + units)); fi; done <<< "$seeds"
has=$(view "$usdc" -- balance --id "$admin" | tr -d '"')
((has >= need)) || { echo "the admin has $((has / 10000000)) USDC, the pools need $((need / 10000000))" >&2; exit 1; }
while read -r t units; do
  empty "$t" || continue
  invoke "${label}$t pool: we deposit $((units / 10000000)) USDC" "$ADMIN" "$trade" -- ask_deposit --lp "$admin" --ticker "$t" --usdc "$units" --least 0 </dev/null >/dev/null
done <<< "$seeds"
view "$trade" -- markets | jq -r '.[] | "\(.[0].ticker) \(.[0].max_leverage / 100)x, pool \(.[2].usdc | tonumber / 1e7) USDC, one position up to \(.[0].largest_bps / 100)% of it, net \(.[0].net_bps / 100)%"'
