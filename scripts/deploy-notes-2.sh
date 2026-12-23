#!/usr/bin/env bash
# Deploys the second notes contract beside the first. The first one stays, as `notes_old`, until its notes are settled.
# Note numbers start at 1001, so that no number means two notes. Idempotent.
# It deploys only the wasm whose tests are in deployments/notes-2-build.log: built from a clean checkout of 932bf5d.
source "$(dirname "$0")/lib.sh"
wasm="$WASM_DIR/mochlos_notes.wasm"
admin=$(addr "$ADMIN")
usdc=$(get token_USDC)
deposit=${DEPOSIT:-30000000000}
want=55f9b0b157d3313553b7a171743437c732177ff60a9886a6e15fdd2e9dacb133
same() { [ "$2" = "$want" ] || { echo "$1 is ${2:-missing}, not the tested $want" >&2; exit 1; }; }

if [ -z "$(get notes_old)" ]; then
  same "$wasm" "$(shasum -a 256 "$wasm" | cut -d' ' -f1)"
  cfg=$(jq -nc --arg admin "$admin" --arg usdc "$usdc" \
    '{admin:$admin,usdc:$usdc,margin_bps:1000,max_age:900,min_tenor:600,max_tenor:5184000,max_leverage:"50000000"}')
  id=$(send "deploy the second notes contract + writer vault" contract deploy --source-account "$ADMIN" --wasm "$wasm" -- --config "$cfg" --first_id 1001)
  [[ "$id" =~ ^C[A-Z2-7]{55}$ ]] || { echo "no contract address: $id" >&2; exit 1; }
  put notes_old "$(get notes)"
  put notes "$id"
fi
notes=$(get notes)
# what is on chain, before any money goes in
same "the code of $notes" "$(stellar contract fetch --network $NET --id "$notes" 2>/dev/null | shasum -a 256 | cut -d' ' -f1)"
echo "notes $notes, notes_old $(get notes_old)"
bash "$ROOT/scripts/list-markets.sh"
if [ "$(view "$notes" -- lp_shares --lp "$admin" | tr -d '"')" = 0 ]; then
  invoke "second writer vault: we deposit $((deposit / 10000000)) USDC" "$ADMIN" "$notes" -- deposit --lp "$admin" --usdc "$deposit" >/dev/null
fi
view "$notes" -- vault
