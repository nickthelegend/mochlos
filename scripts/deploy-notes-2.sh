#!/usr/bin/env bash
# Deploys the second notes contract beside the first. The first one stays, as `notes_old`, until its notes are settled.
# Note numbers start at 1001, so that no number means two notes. Idempotent.
source "$(dirname "$0")/lib.sh"
wasm="$WASM_DIR/mochlos_notes.wasm"
admin=$(addr "$ADMIN")
usdc=$(get token_USDC)
deposit=${DEPOSIT:-30000000000}

if [ -z "$(get notes_old)" ]; then
  stellar contract info interface --wasm "$wasm" 2>/dev/null | grep -q "fn refund" || { echo "build the contract first: $wasm" >&2; exit 1; }
  cfg=$(jq -nc --arg admin "$admin" --arg usdc "$usdc" \
    '{admin:$admin,usdc:$usdc,margin_bps:1000,max_age:900,min_tenor:600,max_tenor:5184000,max_leverage:"50000000"}')
  id=$(send "deploy the second notes contract + writer vault" contract deploy --source-account "$ADMIN" --wasm "$wasm" -- --config "$cfg" --first_id 1001)
  [[ "$id" =~ ^C[A-Z2-7]{55}$ ]] || { echo "no contract address: $id" >&2; exit 1; }
  put notes_old "$(get notes)"
  put notes "$id"
fi
notes=$(get notes)
echo "notes $notes, notes_old $(get notes_old)"
bash "$ROOT/scripts/list-markets.sh"
if [ "$(view "$notes" -- lp_shares --lp "$admin" | tr -d '"')" = 0 ]; then
  invoke "second writer vault: we deposit $((deposit / 10000000)) USDC" "$ADMIN" "$notes" -- deposit --lp "$admin" --usdc "$deposit" >/dev/null
fi
view "$notes" -- vault
