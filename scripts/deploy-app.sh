#!/usr/bin/env bash
# Deploys the Mochlos contracts on top of the Blend instance from
# deploy-blend.sh: swap desk, three leverage funds and the capped-notes vault.
# Seeds desk inventory and the writer vault from the admin account (on testnet
# the only liquidity provider is us). Idempotent via deployments/testnet.json.
source "$(dirname "$0")/lib.sh"
admin=$(get admin); pool=$(get pool); oracle=$(get oracleAdapter)
USDC=$(get token_USDC); GOLD=$(get token_GOLD)
[ -f "$WASM_DIR/mochlos_fund.wasm" ] || (cd "$ROOT/contracts" && stellar contract build >/dev/null)

# ---- desk -------------------------------------------------------------------
if [ -z "$(get desk)" ]; then
  id=$(send "deploy swap desk (10 bps, 15 min max price age)" contract deploy --source-account "$ADMIN" \
    --wasm "$WASM_DIR/mochlos_desk.wasm" -- --owner "$admin" --oracle "$oracle" --fee_bps 10 --max_age 900)
  put desk "$id"
  for t in "$USDC" "$XLM_SAC" "$GOLD"; do invoke "desk add token" "$ADMIN" "$id" -- add_token --token "$t" >/dev/null; done
  invoke "desk inventory (us): 3000 USDC" "$ADMIN" "$id" -- deposit --token "$USDC" --amount 30000000000 >/dev/null
  invoke "desk inventory (us): 20000 XLM" "$ADMIN" "$id" -- deposit --token "$XLM_SAC" --amount 200000000000 >/dev/null
  invoke "desk inventory (us): 100 GOLD stand-in" "$ADMIN" "$id" -- deposit --token "$GOLD" --amount 1000000000 >/dev/null
fi
desk=$(get desk); echo "desk $desk"

# ---- funds ------------------------------------------------------------------
fund() { # key name symbol long collateral debt target lo hi ripcord
  local key=$1
  if [ -z "$(get "$key")" ]; then
    local cfg
    cfg=$(jq -nc --arg admin "$admin" --arg pool "$pool" --arg desk "$desk" --arg oracle "$oracle" --arg usdc "$USDC" \
      --arg name "$2" --arg symbol "$3" --argjson long "$4" --arg c "$5" --arg d "$6" \
      --arg target "$7" --arg lo "$8" --arg hi "$9" --arg rip "${10}" \
      '{admin:$admin,pool:$pool,desk:$desk,oracle:$oracle,usdc:$usdc,collateral:$c,debt:$d,long:$long,
        target:$target,band_lo:$lo,band_hi:$hi,ripcord:$rip,bounty_bps:10,max_age:900,name:$name,symbol:$symbol}')
    local id
    id=$(send "deploy fund $3" contract deploy --source-account "$ADMIN" --wasm "$WASM_DIR/mochlos_fund.wasm" -- --config "$cfg")
    put "$key" "$id"
  fi
  echo "$key $(get "$key")"
}
fund fund_XLM3L "Mochlos 3x XLM" XLM3L true "$XLM_SAC" "$USDC" 30000000 28500000 31500000 36000000
fund fund_XLM2S "Mochlos -2x XLM" XLM2S false "$USDC" "$XLM_SAC" 20000000 19000000 21000000 24000000
fund fund_GOLD2L "Mochlos 2x Gold" GOLD2L true "$GOLD" "$USDC" 20000000 19000000 21000000 24000000

# ---- notes + writer vault ---------------------------------------------------
if [ -z "$(get notes)" ]; then
  cfg=$(jq -nc --arg admin "$admin" --arg usdc "$USDC" \
    '{admin:$admin,usdc:$usdc,margin_bps:1000,max_age:900,min_tenor:600,max_tenor:5184000,max_leverage:"50000000"}')
  id=$(send "deploy capped notes + writer vault" contract deploy --source-account "$ADMIN" --wasm "$WASM_DIR/mochlos_notes.wasm" -- --config "$cfg" --first_id 1)
  put notes "$id"
  invoke "list market XLM (Reflector external, 50% vol floor)" "$ADMIN" "$id" -- set_market --market \
    "{\"id\":\"XLM\",\"feed\":\"$REFLECTOR_EXTERNAL\",\"ticker\":\"XLM\",\"vol_floor_bps\":5000,\"enabled\":true}" >/dev/null
  invoke "list market GOLD (Reflector FX XAU, 12% vol floor)" "$ADMIN" "$id" -- set_market --market \
    "{\"id\":\"GOLD\",\"feed\":\"$REFLECTOR_FX\",\"ticker\":\"XAU\",\"vol_floor_bps\":1200,\"enabled\":true}" >/dev/null
  invoke "writer vault deposit (us): 3000 USDC" "$ADMIN" "$id" -- deposit --lp "$admin" --usdc 30000000000 >/dev/null
fi
echo "notes $(get notes)"
view "$(get notes)" -- vault
