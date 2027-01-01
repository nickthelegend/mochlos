#!/usr/bin/env bash
# The settings of Trade's 40 markets, from the SDK's list (packages/sdk/src/markets.ts, reasons in docs/MARKETS.md): sends what
# differs from the contract and nothing else. No change touches an open position. An order that waits keeps the tolerance and the
# spread it was sent with, and goes back in full when it no longer fits.
source "$(dirname "$0")/lib.sh"
trade=$(get trade)
have=$(view "$trade" -- markets | jq -c '[.[][0]]')
want=$(cd "$ROOT/packages/keeper" && npx tsx src/perps-markets.ts)
while read -r m; do
  t=$(jq -r .ticker <<< "$m")
  [ "$(jq -cS --arg t "$t" '.[] | select(.ticker == $t)' <<< "$have")" = "$(jq -cS . <<< "$m")" ] && continue
  invoke "Trade: $t up to $(jq -r '.max_leverage / 100' <<< "$m")x" "$ADMIN" "$trade" -- set_market --market "$m" </dev/null >/dev/null
done <<< "$want"
view "$trade" -- markets | jq -r '.[][0] | "\(.ticker) \(.max_leverage / 100)x, \(.tolerance_bps) bps apart, spread \(.spread_bps) bps, largest \(.largest_bps / 100)%, all \(.total_bps / 100)%, net \(.net_bps / 100)%"'
