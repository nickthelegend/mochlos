#!/usr/bin/env bash
# Deploys Mochlos's own Blend v2 instance on Stellar testnet, wired to Reflector.
#
# Why our own instance (see docs/feasibility.md): Blend's official testnet
# factory deploys pools fine, but a pool can only borrow once its backstop
# holds enough BLND:USDC LP (calc_pool_backstop_threshold), roughly 210k
# official comet LP tokens on testnet, and testnet BLND can only be minted by
# Blend's emitter. So this script deploys Blend's own, unmodified v2 wasm
# (already uploaded to testnet; hashes in contracts/vendor/blend/SHA256SUMS):
# comet, emitter, pool factory, backstop and one pool. The backstop is funded
# with our own testnet tokens (MBLND, MBUSD). It exists only to satisfy the
# activation threshold; it insures nothing real.
#
# Idempotent: every step records its result in deployments/testnet.json.
source "$(dirname "$0")/lib.sh"

admin=$(addr "$ADMIN") || { stellar keys generate "$ADMIN" --network $NET --fund >/dev/null 2>&1; admin=$(addr "$ADMIN"); }
issuer=$(addr "$ISSUER") || { stellar keys generate "$ISSUER" --network $NET --fund >/dev/null 2>&1; issuer=$(addr "$ISSUER"); }
put admin "$admin"; put issuer "$issuer"
echo "admin  $admin"; echo "issuer $issuer"

hash_of() { grep " $1.wasm" "$BLEND_DIR/SHA256SUMS" | cut -d' ' -f1; }

# ---- 1. our testnet assets: backstop pair + gold stand-in --------------------
asset() { # code -> SAC id; issues 'amount' to admin
  local code=$1 amount=$2 key="token_$1"
  if [ -z "$(get "$key")" ]; then
    send "trustline $code" tx new change-trust --source-account "$ADMIN" --line "$code:$issuer" >/dev/null
    send "issue $code" tx new payment --source-account "$ISSUER" --destination "$admin" --asset "$code:$issuer" --amount "$amount" >/dev/null
    local id
    id=$(send "SAC $code" contract asset deploy --source-account "$ADMIN" --asset "$code:$issuer" 2>/dev/null || stellar contract id asset --asset "$code:$issuer" 2>/dev/null)
    put "$key" "$id"
  fi
  echo "$code $(get "$key")"
}
asset MBLND 10000000000000   # 1,000,000 MBLND
asset MBUSD 1000000000000    # 100,000 MBUSD
asset GOLD 100000000000      # 10,000 GOLD (stand-in, priced by Reflector XAU)
put token_XLM "$XLM_SAC"
if [ -z "$(get token_USDC)" ]; then
  put token_USDC "$(stellar contract id asset --asset "USDC:$USDC_ISSUER" 2>/dev/null)"
fi

# ---- 2. comet (backstop LP token): 80/20 MBLND/MBUSD -----------------------
if [ -z "$(get comet)" ]; then
  id=$(send "deploy comet" contract deploy --source-account "$ADMIN" --wasm-hash "$(hash_of comet)")
  put comet "$id"
  invoke "comet init 80/20 MBLND/MBUSD" "$ADMIN" "$id" -- init --controller "$admin" \
    --tokens "[\"$(get token_MBLND)\",\"$(get token_MBUSD)\"]" \
    --weights '["8000000","2000000"]' \
    --balances '["5000000000000","125000000000"]' \
    --swap_fee 30000 >/dev/null
fi
echo "comet $(get comet)"

# ---- 3. emitter, pool factory, backstop (addresses pre-computed by salt) -----
salt_backstop=$(get salt_backstop); [ -n "$salt_backstop" ] || { salt_backstop=$(openssl rand -hex 32); put salt_backstop "$salt_backstop"; }
salt_factory=$(get salt_factory); [ -n "$salt_factory" ] || { salt_factory=$(openssl rand -hex 32); put salt_factory "$salt_factory"; }
backstop=$(stellar contract id wasm --source-account "$ADMIN" --salt "$salt_backstop" 2>/dev/null)
factory=$(stellar contract id wasm --source-account "$ADMIN" --salt "$salt_factory" 2>/dev/null)

if [ -z "$(get emitter)" ]; then
  id=$(send "deploy emitter" contract deploy --source-account "$ADMIN" --wasm-hash "$(hash_of emitter)")
  put emitter "$id"
  invoke "emitter initialize" "$ADMIN" "$id" -- initialize --blnd_token "$(get token_MBLND)" \
    --backstop "$backstop" --backstop_token "$(get comet)" >/dev/null
fi
echo "emitter $(get emitter)"

if [ -z "$(get poolFactory)" ]; then
  send "deploy pool factory" contract deploy --source-account "$ADMIN" --wasm-hash "$(hash_of poolFactoryV2)" --salt "$salt_factory" \
    -- --pool_init_meta "{\"backstop\":\"$backstop\",\"blnd_id\":\"$(get token_MBLND)\",\"pool_hash\":\"$(hash_of lendingPoolV2)\"}" >/dev/null
  put poolFactory "$factory"
fi
echo "poolFactory $(get poolFactory)"

if [ -z "$(get backstop)" ]; then
  send "deploy backstop" contract deploy --source-account "$ADMIN" --wasm-hash "$(hash_of backstopV2)" --salt "$salt_backstop" \
    -- --backstop_token "$(get comet)" --emitter "$(get emitter)" --blnd_token "$(get token_MBLND)" \
    --usdc_token "$(get token_MBUSD)" --pool_factory "$factory" --drop_list '[]' >/dev/null
  put backstop "$backstop"
fi
echo "backstop $(get backstop)"

# ---- 4. Reflector adapter (our contract, no admin) ---------------------------
if [ -z "$(get oracleAdapter)" ]; then
  id=$(send "deploy Reflector adapter" contract deploy --source-account "$ADMIN" --wasm "$WASM_DIR/mochlos_oracle_adapter.wasm" \
    -- --sources "[{\"token\":\"$XLM_SAC\",\"feed\":\"$REFLECTOR_EXTERNAL\",\"symbol\":\"XLM\"},{\"token\":\"$(get token_USDC)\",\"feed\":\"$REFLECTOR_EXTERNAL\",\"symbol\":\"USDC\"},{\"token\":\"$(get token_GOLD)\",\"feed\":\"$REFLECTOR_FX\",\"symbol\":\"XAU\"}]")
  put oracleAdapter "$id"
fi
echo "oracleAdapter $(get oracleAdapter)"

# ---- 5. the pool --------------------------------------------------------------
if [ -z "$(get pool)" ]; then
  id=$(invoke "factory deploy Mochlos pool" "$ADMIN" "$(get poolFactory)" -- deploy --admin "$admin" --name '"Mochlos"' \
    --salt "$(openssl rand -hex 32)" --oracle "$(get oracleAdapter)" --backstop_take_rate 1000000 --max_positions 6 --min_collateral 0 | tr -d '"')
  put pool "$id"
fi
pool=$(get pool); echo "pool $pool"

# reserve configs (7-decimal factors): XLM cf .80, USDC cf .95 lf 1.0, XLM lf .85, GOLD cf .80
reserve() { # token key cf lf util max_util r_base r_one r_two r_three
  local tok=$1 name=$2
  if [ -z "$(get "reserve_$name")" ]; then
    local cfg="{\"index\":0,\"decimals\":7,\"c_factor\":$3,\"l_factor\":$4,\"util\":$5,\"max_util\":$6,\"r_base\":$7,\"r_one\":$8,\"r_two\":$9,\"r_three\":${10},\"reactivity\":50,\"supply_cap\":\"170141183460469231731687303715884105727\",\"enabled\":true}"
    invoke "queue reserve $name" "$ADMIN" "$pool" -- queue_set_reserve --asset "$tok" --metadata "$cfg" >/dev/null
    invoke "set reserve $name" "$ADMIN" "$pool" -- set_reserve --asset "$tok" >/dev/null
    put "reserve_$name" set
  fi
}
reserve "$(get token_USDC)" USDC 9500000 10000000 8000000 9500000 5000 300000 2000000 10000000
reserve "$XLM_SAC" XLM 8000000 8500000 6000000 9500000 5000 300000 2000000 10000000
reserve "$(get token_GOLD)" GOLD 8000000 8500000 6000000 9500000 5000 300000 2000000 10000000

# ---- 6. backstop deposit + activate -------------------------------------------
if [ -z "$(get backstopFunded)" ]; then
  lp=$(view "$(get comet)" -- balance --id "$admin" | tr -d '"')
  invoke "backstop deposit (all MBLND:MBUSD LP)" "$ADMIN" "$(get backstop)" -- deposit --from "$admin" --pool_address "$pool" --amount "$lp" >/dev/null
  put backstopFunded "$lp"
fi
if [ "$(view "$pool" -- get_config | jq -r .status)" != "0" ]; then
  invoke "pool set_status active" "$ADMIN" "$pool" -- set_status --pool_status 0 >/dev/null
fi
echo "pool status $(view "$pool" -- get_config | jq -c .)"
echo "backstop $(view "$(get backstop)" -- pool_data --pool "$pool")"
