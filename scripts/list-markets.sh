#!/usr/bin/env bash
# Lists every market of packages/sdk/src/assets.ts on the notes contract: stocks and ETFs from our stock feed, the rest from
# Reflector. set_market refuses a feed that serves no price, so a market that is on chain had a live price when it was listed.
# Idempotent.
source "$(dirname "$0")/lib.sh"
notes=$(get notes)
[ -f "$ROOT/packages/sdk/dist/index.js" ] || pnpm --dir "$ROOT" --filter @mochlos/sdk run build >/dev/null
have=$(view "$notes" -- markets | jq -r '.[].id' | tr '\n' ' ')
node --input-type=module -e "
import { ASSETS, FEEDS } from '$ROOT/packages/sdk/dist/index.js';
for (const a of ASSETS) console.log([a.id, a.ticker, FEEDS[a.feed], a.volFloorBps, a.feed].join(' '));
" | while read -r id ticker feed vol from; do
  case " $have " in *" $id "*) continue ;; esac
  [ "$from" = stocks ] && whose="stock feed" || whose=Reflector
  invoke "list market $id ($whose $ticker, $((vol / 100))% vol floor)" "$ADMIN" "$notes" -- set_market --market \
    "{\"id\":\"$id\",\"feed\":\"$feed\",\"ticker\":\"$ticker\",\"vol_floor_bps\":$vol,\"enabled\":true}" </dev/null >/dev/null
done
view "$notes" -- markets | jq -r '"\(length) markets: \([.[].id] | join(", "))"'
