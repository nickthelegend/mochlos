#!/usr/bin/env bash
# Puts the chat, one of our keepers or the signed ticks on a server: builds a committed checkout into one file here, sends it, and starts it there.
#   deploy/up.sh chat ssh root@server          whatever reaches the server; it gets one command to run
#   deploy/up.sh keeper ssh root@server
#   deploy/up.sh ticks ssh root@server         Trade's prices, then its keeper
#   deploy/up.sh trade-keeper ssh root@server
#   deploy/up.sh perps-ticks ssh root@server   the same two for Trade's second version, which has 40 markets
#   deploy/up.sh perps-keeper ssh root@server
#   deploy/up.sh pools-keeper ssh root@server  the keeper of Trade with a pool for each market, after perps-ticks
# The chat needs /opt/hk/mochlos/.env first (see chat/compose.yaml), the ticks the stock reporter's keys. The keepers need nothing.
set -euo pipefail
what=${1-} from=keeper file=${1-}
case $what in
  chat) at=/opt/hk/mochlos name=mochlos-chat-1 first='test -s .env' ;;
  keeper) at=/opt/hk/mochlos/keeper name=mochlos-keeper first='install -d -m 700 -o 1000 -g 1000 key' ;;
  ticks) at=/opt/hk/mochlos/ticks name=mochlos-ticks from=reporter first='test -s ../stock-reporter/keys/reporter.json && install -d -m 700 -o 1000 -g 1000 state' ;;
  trade-keeper) at=/opt/hk/mochlos/trade-keeper name=mochlos-trade-keeper first='install -d -m 700 -o 1000 -g 1000 keys' ;;
  perps-ticks) at=/opt/hk/mochlos/perps-ticks name=mochlos-perps-ticks from=reporter first='install -d -m 700 -o 1000 -g 1000 state keys' ;;
  perps-keeper) at=/opt/hk/mochlos/perps-keeper name=mochlos-perps-keeper file=trade-keeper first='install -d -m 700 -o 1000 -g 1000 keys' ;;
  pools-keeper) at=/opt/hk/mochlos/pools-keeper name=mochlos-pools-keeper file=trade-keeper first='install -d -m 700 -o 1000 -g 1000 keys' ;;
  *) echo "Which one: chat, keeper, ticks, trade-keeper, perps-ticks, perps-keeper or pools-keeper?"; exit 1 ;;
esac
shift
(($#)) || { echo "How do I reach the server?"; exit 1; }
cd "$(dirname "$0")/.."
[[ -z $(git status --porcelain) ]] || { echo "This checkout has changes. Commit them first."; exit 1; }
commit=$(git rev-parse HEAD)
pnpm install --frozen-lockfile --silent
pnpm --filter @mochlos/sdk run build > /dev/null
out=$(mktemp -d)
pnpm --silent --filter "@mochlos/$from" run bundle
cp "packages/$from/dist/$file.mjs" "deploy/$what/compose.yaml" "deploy/$what/Dockerfile" "$out"
echo "$commit" > "$out/COMMIT"
echo "COMMIT=$commit" > "$out/.env"
if grep -lE "sk-ant-api|PRIVATE KEY|/Users/|/Volumes/|(^|[^A-Z0-9])S[A-Z2-7]{55}([^A-Z0-9]|$)" "$out"/*; then echo "These files hold a key or a path of this computer."; exit 1; fi
echo "commit ${commit:0:7}, $(du -h "$out/$file.mjs" | cut -f1)"
# one build at a time on that server, and behind everybody else
tar -C "$out" -cf - . | "$@" "set -e; mkdir -p $at/app; cd $at; $first; tar -xf - -C app; cd app"'; flock /opt/hk/.build.lock nice -n 19 docker compose up -d --build --pull missing 2>&1 | tail -4; '"for i in \$(seq 70); do [ \"\$(docker inspect -f '{{.State.Health.Status}}' $name)\" = healthy ] && break; sleep 3; done; docker ps --filter name=$name --format '{{.Names}} {{.Status}}'"
