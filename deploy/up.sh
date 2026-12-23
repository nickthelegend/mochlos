#!/usr/bin/env bash
# Puts the chat on a server: builds a committed checkout into one file here, sends it, and starts it there.
#   deploy/up.sh ssh root@server          whatever reaches the server; it gets one command to run
# /opt/hk/mochlos/.env has to be there first (see compose.yaml).
set -euo pipefail
(($#)) || { echo "How do I reach the server?"; exit 1; }
cd "$(dirname "$0")/.."
[[ -z $(git status --porcelain) ]] || { echo "This checkout has changes. Commit them first."; exit 1; }
commit=$(git rev-parse HEAD)
pnpm install --frozen-lockfile --silent
pnpm --filter @mochlos/sdk run build > /dev/null
out=$(mktemp -d)
pnpm --silent --filter @mochlos/keeper run bundle
cp packages/keeper/dist/chat.mjs deploy/compose.yaml deploy/Dockerfile "$out"
echo "$commit" > "$out/COMMIT"
if grep -lE "sk-ant-api|PRIVATE KEY|/Users/|/Volumes/|(^|[^A-Z0-9])S[A-Z2-7]{55}([^A-Z0-9]|$)" "$out"/*; then echo "These files hold a key or a path of this computer."; exit 1; fi
echo "commit ${commit:0:7}, $(du -h "$out/chat.mjs" | cut -f1)"
# one build at a time on that server, and behind everybody else
tar -C "$out" -cf - . | "$@" 'set -e; cd /opt/hk/mochlos; test -s .env; mkdir -p app; tar -xf - -C app; cd app; flock /opt/hk/.build.lock nice -n 19 docker compose up -d --build --pull missing 2>&1 | tail -4; for i in $(seq 20); do [ "$(docker inspect -f "{{.State.Health.Status}}" mochlos-chat-1)" = healthy ] && break; sleep 3; done; docker ps --filter name=mochlos-chat-1 --format "{{.Names}} {{.Status}}"'
