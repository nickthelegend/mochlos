#!/usr/bin/env bash
# Puts the chat or our keeper on a server: builds a committed checkout into one file here, sends it, and starts it there.
#   deploy/up.sh chat ssh root@server          whatever reaches the server; it gets one command to run
#   deploy/up.sh keeper ssh root@server
# The chat needs /opt/hk/mochlos/.env first (see chat/compose.yaml). The keeper needs nothing.
set -euo pipefail
what=${1-}
case $what in
  chat) at=/opt/hk/mochlos name=mochlos-chat-1 first='test -s .env' ;;
  keeper) at=/opt/hk/mochlos/keeper name=mochlos-keeper first='install -d -m 700 -o 1000 -g 1000 key' ;;
  *) echo "Which one, chat or keeper?"; exit 1 ;;
esac
shift
(($#)) || { echo "How do I reach the server?"; exit 1; }
cd "$(dirname "$0")/.."
[[ -z $(git status --porcelain) ]] || { echo "This checkout has changes. Commit them first."; exit 1; }
commit=$(git rev-parse HEAD)
pnpm install --frozen-lockfile --silent
pnpm --filter @mochlos/sdk run build > /dev/null
out=$(mktemp -d)
pnpm --silent --filter @mochlos/keeper run bundle
cp "packages/keeper/dist/$what.mjs" "deploy/$what/compose.yaml" "deploy/$what/Dockerfile" "$out"
echo "$commit" > "$out/COMMIT"
if grep -lE "sk-ant-api|PRIVATE KEY|/Users/|/Volumes/|(^|[^A-Z0-9])S[A-Z2-7]{55}([^A-Z0-9]|$)" "$out"/*; then echo "These files hold a key or a path of this computer."; exit 1; fi
echo "commit ${commit:0:7}, $(du -h "$out/$what.mjs" | cut -f1)"
# one build at a time on that server, and behind everybody else
tar -C "$out" -cf - . | "$@" "set -e; mkdir -p $at/app; cd $at; $first; tar -xf - -C app; cd app"'; flock /opt/hk/.build.lock nice -n 19 docker compose up -d --build --pull missing 2>&1 | tail -4; '"for i in \$(seq 70); do [ \"\$(docker inspect -f '{{.State.Health.Status}}' $name)\" = healthy ] && break; sleep 3; done; docker ps --filter name=$name --format '{{.Names}} {{.Status}}'"
