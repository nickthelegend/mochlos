#!/usr/bin/env bash
# Trade's settings per ticker: the most leverage, how far the exchanges may lie apart, the spread, and the limits as shares of the
# pool (one position, all of the ticker, longs minus shorts), all in hundredths of a percent and the leverage in hundredths.
# The numbers come from a recording of the three exchanges, every ten seconds on Dec 24 2026. All `total` together stay at 15000 or
# less: a position locks half its size at the most, so at least a quarter of the pool is free when a position opens. Sends only
# what differs from the contract. No change touches an open position. An order that waits keeps the tolerance and the spread it was
# sent with, and goes back in full when it no longer fits the limits or the most leverage.
source "$(dirname "$0")/lib.sh"
trade=$(get trade_v1)
have=$(view "$trade" -- markets | jq -c '[.[][0]]')
while read -r ticker lev tol spread largest total net; do
  [[ -z "$ticker" || "$ticker" = \#* ]] && continue
  m=$(jq -nc --arg t "$ticker" --argjson l "$lev" --argjson o "$tol" --argjson s "$spread" --argjson g "$largest" --argjson a "$total" --argjson n "$net" \
    '{largest_bps:$g,max_leverage:$l,net_bps:$n,spread_bps:$s,ticker:$t,tolerance_bps:$o,total_bps:$a}')
  [ "$(jq -c --arg t "$ticker" '.[] | select(.ticker == $t)' <<< "$have" | jq -cS .)" = "$(jq -cS . <<< "$m")" ] && continue
  invoke "Trade: $ticker up to $((lev / 100))x" "$ADMIN" "$trade" -- set_market --market "$m" </dev/null >/dev/null
done <<'EOF'
# ticker leverage tolerance spread largest total net
SPY  2000 25 0 1000 4500 2500
QQQ  2000 25 0 1000 3500 2000
GLD  2000 25 0 500 2000 1500
NVDA 1000 25 0 500 2000 1000
AAPL 1000 25 0 500 1500 1000
TSLA 1000 25 5 500 1500 1000
EOF
view "$trade" -- markets | jq -r '.[][0] | "\(.ticker) \(.max_leverage / 100)x, \(.tolerance_bps) bps apart, spread \(.spread_bps) bps, largest \(.largest_bps / 100)%, all \(.total_bps / 100)%, net \(.net_bps / 100)%"'
