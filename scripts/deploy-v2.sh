#!/usr/bin/env bash
# Second set of Mochlos contracts: a new Reflector adapter (adds BTC and ETH),
# swap desk and Blend pool, six leverage funds with crank bounties, and the
# read-only stress contract. The first set stays live and keeps redeeming.
#
# Same Blend instance (factory, backstop) as deploy-blend.sh. BTC and ETH are
# stand-in assets we issue on testnet, priced by the real Reflector feed; XLM and
# USDC are the real testnet assets. Idempotent via deployments/testnet.json.
source "$(dirname "$0")/lib.sh"
admin=$(get admin); issuer=$(get issuer)
USDC=$(get token_USDC); GOLD=$(get token_GOLD)
[ -f "$WASM_DIR/mochlos_stress.wasm" ] || (cd "$ROOT/contracts" && stellar contract build >/dev/null)

once() { # key label command...: run once, remember it in testnet.json
  local key=$1; shift
  if [ -z "$(get "$key")" ]; then "$@" >/dev/null; put "$key" done; fi
}

# ---- 1. test money: friendbot XLM, USDC from the testnet DEX, stand-ins -------
fund_xlm() { # n throwaway friendbot accounts, swept into the admin account
  local i
  for i in $(seq 1 "$1"); do
    stellar keys generate "mochlos-faucet-$i" --network $NET --fund --overwrite >/dev/null 2>&1
    send "friendbot XLM to admin ($i)" tx new payment --source-account "mochlos-faucet-$i" --destination "$admin" --asset native --amount 99900000000
  done
}
once seed_v2_xlm fund_xlm 4
once seed_v2_usdc send "buy USDC on the testnet DEX with 7000 XLM" tx new path-payment-strict-send --source-account "$ADMIN" \
  --send-asset native --send-amount 70000000000 --destination "$admin" --dest-asset "USDC:$USDC_ISSUER" --dest-min 100000000000
asset() { # code amount: issue a stand-in asset to the admin
  local code=$1 amount=$2 key="token_$1"
  if [ -z "$(get "$key")" ]; then
    send "trustline $code" tx new change-trust --source-account "$ADMIN" --line "$code:$issuer" >/dev/null
    send "issue $code stand-in" tx new payment --source-account "$ISSUER" --destination "$admin" --asset "$code:$issuer" --amount "$amount" >/dev/null
    put "$key" "$(send "SAC $code" contract asset deploy --source-account "$ADMIN" --asset "$code:$issuer")"
  fi
  echo "$code $(get "$key")"
}
asset BTC 1000000000    # 100 BTC stand-in
asset ETH 10000000000   # 1,000 ETH stand-in
BTC=$(get token_BTC); ETH=$(get token_ETH)

# ---- 2. adapter, desk, pool ---------------------------------------------------
if [ -z "$(get v2_adapter)" ]; then
  src() { printf '{"token":"%s","feed":"%s","symbol":"%s"}' "$1" "$2" "$3"; }
  put v2_adapter "$(send "deploy Reflector adapter v2 (XLM, USDC, XAU, BTC, ETH)" contract deploy --source-account "$ADMIN" \
    --wasm "$WASM_DIR/mochlos_oracle_adapter.wasm" -- --sources "[$(src "$XLM_SAC" $REFLECTOR_EXTERNAL XLM),$(src "$USDC" $REFLECTOR_EXTERNAL USDC),$(src "$GOLD" $REFLECTOR_FX XAU),$(src "$BTC" $REFLECTOR_EXTERNAL BTC),$(src "$ETH" $REFLECTOR_EXTERNAL ETH)]")"
fi
oracle=$(get v2_adapter); echo "adapter $oracle"

if [ -z "$(get v2_desk)" ]; then
  put v2_desk "$(send "deploy swap desk v2" contract deploy --source-account "$ADMIN" --wasm "$WASM_DIR/mochlos_desk.wasm" \
    -- --owner "$admin" --oracle "$oracle" --fee_bps 10 --max_age 900)"
fi
desk=$(get v2_desk); echo "desk $desk"
stock() { # token name amount human
  once "v2_desk_token_$2" invoke "desk v2 add $2" "$ADMIN" "$desk" -- add_token --token "$1"
  once "v2_desk_stock_$2" invoke "desk v2 inventory (us): $4 $2" "$ADMIN" "$desk" -- deposit --token "$1" --amount "$3"
}
stock "$USDC" USDC 60000000000 6000
stock "$XLM_SAC" XLM 200000000000 20000
stock "$GOLD" GOLD 1000000000 100
stock "$BTC" BTC 50000000 5
stock "$ETH" ETH 1000000000 100

if [ -z "$(get v2_pool)" ]; then
  put v2_pool "$(invoke "factory deploy Mochlos pool v2" "$ADMIN" "$(get poolFactory)" -- deploy --admin "$admin" --name '"Mochlos v2"' \
    --salt "$(openssl rand -hex 32)" --oracle "$oracle" --backstop_take_rate 1000000 --max_positions 6 --min_collateral 0 | tr -d '"')"
fi
pool=$(get v2_pool); echo "pool $pool"
reserve() { # token name cf lf util
  local cfg="{\"index\":0,\"decimals\":7,\"c_factor\":$3,\"l_factor\":$4,\"util\":$5,\"max_util\":9500000,\"r_base\":5000,\"r_one\":300000,\"r_two\":2000000,\"r_three\":10000000,\"reactivity\":50,\"supply_cap\":\"170141183460469231731687303715884105727\",\"enabled\":true}"
  once "v2_reserve_queue_$2" invoke "pool v2 queue reserve $2" "$ADMIN" "$pool" -- queue_set_reserve --asset "$1" --metadata "$cfg"
  once "v2_reserve_$2" invoke "pool v2 set reserve $2" "$ADMIN" "$pool" -- set_reserve --asset "$1"
}
reserve "$USDC" USDC 9500000 10000000 8000000
reserve "$XLM_SAC" XLM 8000000 8500000 6000000
reserve "$GOLD" GOLD 8000000 8500000 6000000
reserve "$BTC" BTC 8000000 8500000 6000000
reserve "$ETH" ETH 8000000 8500000 6000000

# the backstop needs a second stake of our own MBLND:MBUSD LP before the pool may lend
once v2_comet_join invoke "comet join: 99.9 LP for pool v2" "$ADMIN" "$(get comet)" -- join_pool --pool_amount_out 999000000 \
  --max_amounts_in '["5000000000000","125000000000"]' --user "$admin"
once v2_backstop invoke "backstop deposit for pool v2" "$ADMIN" "$(get backstop)" -- deposit --from "$admin" --pool_address "$pool" --amount 999000000
[ "$(view "$pool" -- get_config | jq -r .status)" = "0" ] || invoke "pool v2 set_status active" "$ADMIN" "$pool" -- set_status --pool_status 0 >/dev/null
lend() { printf '{"address":"%s","amount":"%s","request_type":0}' "$1" "$2"; }
once v2_lend invoke "lend to pool v2 (us): 8000 USDC, 12000 XLM, 20 GOLD, 5 BTC, 100 ETH" "$ADMIN" "$pool" -- submit --from "$admin" --spender "$admin" --to "$admin" \
  --requests "[$(lend "$USDC" 80000000000),$(lend "$XLM_SAC" 120000000000),$(lend "$GOLD" 200000000),$(lend "$BTC" 50000000),$(lend "$ETH" 1000000000)]"

# ---- 3. funds with crank bounties ----------------------------------------------
fund() { # key name long collateral debt target lo hi ripcord
  local key="v2_fund_$1"
  if [ -z "$(get "$key")" ]; then
    local cfg
    cfg=$(jq -nc --arg admin "$admin" --arg pool "$pool" --arg desk "$desk" --arg oracle "$oracle" --arg usdc "$USDC" \
      --arg symbol "$1" --arg name "$2" --argjson long "$3" --arg c "$4" --arg d "$5" \
      --arg target "$6" --arg lo "$7" --arg hi "$8" --arg rip "$9" \
      '{admin:$admin,pool:$pool,desk:$desk,oracle:$oracle,usdc:$usdc,collateral:$c,debt:$d,long:$long,
        target:$target,band_lo:$lo,band_hi:$hi,ripcord:$rip,bounty_bps:10,crank_bps:20,period:600,min_drift_bps:50,
        max_age:900,name:$name,symbol:$symbol}')
    put "$key" "$(send "deploy fund $1 v2" contract deploy --source-account "$ADMIN" --wasm "$WASM_DIR/mochlos_fund.wasm" -- --config "$cfg")"
  fi
  once "v2_seed_$1" invoke "seed $1 v2 (us): 200 USDC" "$ADMIN" "$(get "$key")" -- mint --to "$admin" --usdc_in 2000000000 --min_shares 0
  echo "$1 $(get "$key") $(view "$(get "$key")" -- snapshot | jq -c '{nav,leverage,fresh}')"
}
L3="30000000 28500000 31500000 36000000"; L2="20000000 19000000 21000000 24000000"
fund XLM3L "Mochlos 3x XLM" true "$XLM_SAC" "$USDC" $L3
fund XLM2S "Mochlos -2x XLM" false "$USDC" "$XLM_SAC" $L2
fund BTC3L "Mochlos 3x BTC" true "$BTC" "$USDC" $L3
fund BTC2S "Mochlos -2x BTC" false "$USDC" "$BTC" $L2
fund ETH3L "Mochlos 3x ETH" true "$ETH" "$USDC" $L3
fund GOLD2L "Mochlos 2x Gold" true "$GOLD" "$USDC" $L2

# ---- 4. stress replay ------------------------------------------------------------
if [ -z "$(get stress)" ]; then
  put stress "$(send "deploy stress replay" contract deploy --source-account "$ADMIN" --wasm "$WASM_DIR/mochlos_stress.wasm")"
fi
echo "stress $(get stress)"

# ---- 5. lens: many reads in one simulation -----------------------------------------
if [ -z "$(get lens)" ]; then
  [ -f "$WASM_DIR/mochlos_lens.wasm" ] || (cd "$ROOT/contracts" && stellar contract build --package mochlos-lens >/dev/null)
  put lens "$(send "deploy lens" contract deploy --source-account "$ADMIN" --wasm "$WASM_DIR/mochlos_lens.wasm")"
fi
echo "lens $(get lens)"
node "$ROOT/scripts/sync-deployment.mjs"
