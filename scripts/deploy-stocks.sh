#!/usr/bin/env bash
# Leveraged stocks and ETFs: test tokens for SPY, QQQ and NVDA, a Blend pool of their own, a swap desk, four funds with the
# same code as the others, and six stock markets on the notes contract.
#
# Prices: SPY, QQQ, NVDA, AAPL, TSLA and GLD from our stock feed (contracts/stock-feed: the median of what Kraken, Gate and
# Raydium show for the tokenized shares), the dollar from Reflector. The feed must have published before this runs: the
# adapter and set_market refuse a feed without a price. Idempotent via deployments/testnet.json.
source "$(dirname "$0")/lib.sh"
admin=$(get admin); issuer=$(get issuer); USDC=$(get token_USDC); feed=$(get stockFeed)
# the code that already runs for crypto, by its hash on testnet: nothing is built or uploaded again
code() { stellar contract info hash --network $NET --id "$(get "$1")" 2>/dev/null; }
once() { local key=$1; shift; if [ -z "$(get "$key")" ]; then "$@" >/dev/null; put "$key" done; fi; }

# ---- 1. test money and test tokens ----------------------------------------------
faucet() { # friendbot XLM from throwaways into the admin account
  local i
  for i in 1 2; do
    stellar keys generate "mochlos-faucet-$i" --network $NET --fund --overwrite >/dev/null 2>&1
    send "friendbot XLM to admin (stocks $i)" tx new payment --source-account "mochlos-faucet-$i" --destination "$admin" --asset native --amount 99900000000
  done
}
once stock_seed_xlm faucet
once stock_seed_usdc send "buy USDC on the testnet DEX with 14000 XLM" tx new path-payment-strict-send --source-account "$ADMIN" \
  --send-asset native --send-amount 140000000000 --destination "$admin" --dest-asset "USDC:$USDC_ISSUER" --dest-min 200000000000
token() { # ticker amount: a test token of ours, called tSPY so that nobody takes it for a share
  local key="token_$1" code="t$1"
  if [ -z "$(get "$key")" ]; then
    send "trustline $code" tx new change-trust --source-account "$ADMIN" --line "$code:$issuer" >/dev/null
    send "issue $code, a test token without any claim on a share" tx new payment --source-account "$ISSUER" --destination "$admin" --asset "$code:$issuer" --amount "$2" >/dev/null
    put "$key" "$(send "SAC $code" contract asset deploy --source-account "$ADMIN" --asset "$code:$issuer")"
  fi
  echo "$code $(get "$key")"
}
token SPY 2000000000    # 200
token QQQ 2000000000    # 200
token NVDA 10000000000  # 1,000
SPY=$(get token_SPY); QQQ=$(get token_QQQ); NVDA=$(get token_NVDA)
# Blend's backstop wants a stake for each pool before it may lend: more of our own MBLND:MBUSD LP
once stock_mblnd send "issue 500,000 MBLND for the stock pool's backstop" tx new payment --source-account "$ISSUER" --destination "$admin" --asset "MBLND:$issuer" --amount 5000000000000
once stock_comet_join invoke "comet join: 99.9 LP for the stock pool" "$ADMIN" "$(get comet)" -- join_pool --pool_amount_out 999000000 \
  --max_amounts_in '["5000000000000","125000000000"]' --user "$admin"
[ -n "$feed" ] || { echo "The tokens are ready. stockFeed is not in deployments/testnet.json yet, so nothing else is deployed." >&2; exit 1; }

# ---- 2. adapter, desk, pool ---------------------------------------------------------
if [ -z "$(get stock_adapter)" ]; then
  src() { printf '{"token":"%s","feed":"%s","symbol":"%s"}' "$1" "$2" "$3"; }
  put stock_adapter "$(send "deploy price adapter for the stock pool (USDC from Reflector; SPY, QQQ, NVDA from the stock feed)" contract deploy --source-account "$ADMIN" \
    --wasm-hash "$(code v2_adapter)" -- --sources "[$(src "$USDC" $REFLECTOR_EXTERNAL USDC),$(src "$SPY" "$feed" SPY),$(src "$QQQ" "$feed" QQQ),$(src "$NVDA" "$feed" NVDA)]")"
fi
oracle=$(get stock_adapter); echo "adapter $oracle"
if [ -z "$(get stock_desk)" ]; then
  put stock_desk "$(send "deploy swap desk for the stock funds" contract deploy --source-account "$ADMIN" --wasm-hash "$(code v2_desk)" \
    -- --owner "$admin" --oracle "$oracle" --fee_bps 10 --max_age 600)"
fi
desk=$(get stock_desk); echo "desk $desk"
stock() { # token name amount human
  once "stock_desk_token_$2" invoke "stock desk add $2" "$ADMIN" "$desk" -- add_token --token "$1"
  once "stock_desk_stock_$2" invoke "stock desk inventory (us): $4 $2" "$ADMIN" "$desk" -- deposit --token "$1" --amount "$3"
}
stock "$USDC" USDC 90000000000 9000
stock "$SPY" SPY 500000000 50
stock "$QQQ" QQQ 500000000 50
stock "$NVDA" NVDA 2500000000 250

if [ -z "$(get stock_pool)" ]; then
  put stock_pool "$(invoke "factory deploy the stock pool" "$ADMIN" "$(get poolFactory)" -- deploy --admin "$admin" --name '"Mochlos stocks"' \
    --salt "$(openssl rand -hex 32)" --oracle "$oracle" --backstop_take_rate 1000000 --max_positions 6 --min_collateral 0 | tr -d '"')"
fi
pool=$(get stock_pool); echo "pool $pool"
reserve() { # token name cf lf util
  local cfg="{\"index\":0,\"decimals\":7,\"c_factor\":$3,\"l_factor\":$4,\"util\":$5,\"max_util\":9500000,\"r_base\":5000,\"r_one\":300000,\"r_two\":2000000,\"r_three\":10000000,\"reactivity\":50,\"supply_cap\":\"170141183460469231731687303715884105727\",\"enabled\":true}"
  once "stock_reserve_queue_$2" invoke "stock pool queue reserve $2" "$ADMIN" "$pool" -- queue_set_reserve --asset "$1" --metadata "$cfg"
  once "stock_reserve_$2" invoke "stock pool set reserve $2" "$ADMIN" "$pool" -- set_reserve --asset "$1"
}
reserve "$USDC" USDC 9500000 10000000 8000000
reserve "$SPY" SPY 8000000 8500000 6000000
reserve "$QQQ" QQQ 8000000 8500000 6000000
reserve "$NVDA" NVDA 8000000 8500000 6000000

once stock_backstop invoke "backstop deposit for the stock pool" "$ADMIN" "$(get backstop)" -- deposit --from "$admin" --pool_address "$pool" --amount 999000000
[ "$(view "$pool" -- get_config | jq -r .status)" = "0" ] || invoke "stock pool set_status active" "$ADMIN" "$pool" -- set_status --pool_status 0 >/dev/null
lend() { printf '{"address":"%s","amount":"%s","request_type":0}' "$1" "$2"; }
once stock_lend invoke "lend to the stock pool (us): 9000 USDC, 100 SPY, 100 QQQ, 500 NVDA" "$ADMIN" "$pool" -- submit --from "$admin" --spender "$admin" --to "$admin" \
  --requests "[$(lend "$USDC" 90000000000),$(lend "$SPY" 1000000000),$(lend "$QQQ" 1000000000),$(lend "$NVDA" 5000000000)]"

[ "${1:-}" = pool ] && { echo "Stopped after the pool, as asked. The funds are not deployed."; exit 0; }

# ---- 3. the funds ---------------------------------------------------------------------
# They act on a price for ten minutes, until the second one in a row is missing: our feed publishes nothing when its sources
# disagree. Levelled at once outside the band, and inside it once a day, as leveraged ETFs are: every trade costs the holders 0.3%.
fund() { # key name long collateral debt target lo hi ripcord
  local key="stock_fund_$1"
  if [ -z "$(get "$key")" ]; then
    local cfg
    cfg=$(jq -nc --arg admin "$admin" --arg pool "$pool" --arg desk "$desk" --arg oracle "$oracle" --arg usdc "$USDC" \
      --arg symbol "$1" --arg name "$2" --argjson long "$3" --arg c "$4" --arg d "$5" \
      --arg target "$6" --arg lo "$7" --arg hi "$8" --arg rip "$9" \
      '{admin:$admin,pool:$pool,desk:$desk,oracle:$oracle,usdc:$usdc,collateral:$c,debt:$d,long:$long,
        target:$target,band_lo:$lo,band_hi:$hi,ripcord:$rip,bounty_bps:10,crank_bps:20,period:86400,min_drift_bps:50,
        max_age:600,name:$name,symbol:$symbol}')
    put "$key" "$(send "deploy fund $1" contract deploy --source-account "$ADMIN" --wasm-hash "$(code v2_fund_XLM3L)" -- --config "$cfg")"
  fi
  once "stock_seed_$1" invoke "seed $1 (us): 200 USDC" "$ADMIN" "$(get "$key")" -- mint --to "$admin" --usdc_in 2000000000 --min_shares 0
  echo "$1 $(get "$key") $(view "$(get "$key")" -- snapshot | jq -c '{nav,leverage,fresh}')"
}
L3="30000000 28500000 31500000 36000000"; L2="20000000 19000000 21000000 24000000"
fund SPY3L "Mochlos 3x SPY" true "$SPY" "$USDC" $L3
fund QQQ3L "Mochlos 3x QQQ" true "$QQQ" "$USDC" $L3
fund NVDA3L "Mochlos 3x NVDA" true "$NVDA" "$USDC" $L3
fund QQQ2S "Mochlos -2x QQQ" false "$USDC" "$QQQ" $L2
node "$ROOT/scripts/sync-deployment.mjs"

# ---- 4. six stock markets for notes ------------------------------------------------------
pnpm --dir "$ROOT" --filter @mochlos/sdk run build >/dev/null
bash "$ROOT/scripts/list-markets.sh"
