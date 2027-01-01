#!/usr/bin/env bash
# Deploys Trade: long and short up to 20x on the stock feed's tickers. Idempotent.
# It deploys only the wasm that was tested: built from the contracts as they are in 50aff1d.
# Afterwards: commit deployments/, then `deploy/up.sh ticks …` and `deploy/up.sh trade-keeper …`. A tick is signed for this one contract.
source "$(dirname "$0")/lib.sh"
# its code is the source of commit 50aff1d, which `pnpm verify:code` builds into this folder
wasm="$ROOT/target/verify/trade-first/mochlos_trade.wasm"
admin=$(addr "$ADMIN")
# 200,000 test USDC, bought with packages/keeper/drill/pool-money.ts
deposit=${DEPOSIT:-2000000000000}
want=bcbeed3285d18bba42848993f247b8b6983b80c65d359ca7148ee73d8e1f1c36
same() { [ "$2" = "$want" ] || { echo "$1 is ${2:-missing}, not the tested $want" >&2; exit 1; }; }

if [ -z "$(get trade_v1)" ]; then
  same "$wasm" "$(shasum -a 256 "$wasm" | cut -d' ' -f1)"
  id=$(send "deploy Trade" contract deploy --source-account "$ADMIN" --wasm "$wasm" -- --admin "$admin" --usdc "$(get token_USDC)" --feed "$(get stockFeed)")
  [[ "$id" =~ ^C[A-Z2-7]{55}$ ]] || { echo "no contract address: $id" >&2; exit 1; }
  put trade_v1 "$id"
fi
trade=$(get trade_v1)
# what is on chain, before any money goes in
same "the code of $trade" "$(stellar contract fetch --network $NET --id "$trade" 2>/dev/null | shasum -a 256 | cut -d' ' -f1)"
echo "trade $trade"
bash "$ROOT/scripts/trade-markets.sh"
# with nothing open it is done in the same call; the first deposit has nobody else's price to fear, so it names no least amount
if [ "$(view "$trade" -- lp --lp "$admin" | jq -r .shares)" = 0 ]; then
  has=$(view "$(get token_USDC)" -- balance --id "$admin" | tr -d '"')
  ((has >= deposit)) || { echo "the admin has $((has / 10000000)) USDC, not $((deposit / 10000000))" >&2; exit 1; }
  invoke "Trade's pool: we deposit $((deposit / 10000000)) USDC" "$ADMIN" "$trade" -- ask_deposit --lp "$admin" --usdc "$deposit" --least 0 >/dev/null
fi
put ticks_v1 "https://mochlos-api.201-18-198-162.sslip.io/api/ticks"
view "$trade" -- pool
