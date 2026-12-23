#!/usr/bin/env bash
# After the chat and the keeper went up. It asks no question, so it costs nothing.
#   deploy/check.sh https://mochlos-stellar.vercel.app https://mochlos-api.201-18-198-162.sslip.io
set -euo pipefail
page=${1:?the page} server=${2:?the server} bad=0
# "no question" is not a question: a server that would answer says 400, one that refuses the sender says 403
try() {
  local got
  got=$(curl -s -o /dev/null -w '%{http_code}' -m 20 "${@:3}" || true)
  if [[ $got == "$2" ]]; then echo "ok     $1"; else echo "WRONG  $1: $got instead of $2"; bad=1; fi
}
post=(-X POST -H 'content-type: application/json' -d 'no question')
address='x-vercel-forwarded-for: 203.0.113.7'
try "the page reaches the chat" 400 "${post[@]}" -H "origin: $page" "$page/api/agent"
try "an address made up by the visitor is replaced by Vercel" 400 "${post[@]}" -H "origin: $page" -H 'x-vercel-forwarded-for: somebody' "$page/api/agent"
try "another site is refused" 403 "${post[@]}" -H 'origin: https://example.com' "$page/api/agent"
try "past Vercel, a made-up address is refused" 403 "${post[@]}" -H "origin: $page" -H "$address" "$server/api/agent"
try "past Vercel, a made-up secret is refused" 403 "${post[@]}" -H "origin: $page" -H "$address" -H 'x-mochlos-gate: guess' "$server/api/agent"
# Traefik knows no other path here, and answers 503 by itself
try "nothing else is served" 503 "$server/api/keeper/check"
try "our keeper is at work" 200 "$server/api/keeper/health"
curl -s -m 20 "$page/api/agent/health"
echo
curl -s -m 20 "$server/api/keeper/health"
echo
exit $bad
