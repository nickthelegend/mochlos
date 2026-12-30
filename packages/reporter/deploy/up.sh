#!/usr/bin/env bash
# Puts the three reporters on a server: builds a committed checkout into one file here, sends it, and starts it there.
#   packages/reporter/deploy/up.sh ssh root@server          whatever reaches the server; it gets one command to run
set -euo pipefail
(($#)) || { echo "How do I reach the server?"; exit 1; }
cd "$(dirname "$0")/../../.."
[[ -z $(git status --porcelain) ]] || { echo "This checkout has changes. Commit them first."; exit 1; }
commit=$(git rev-parse HEAD)
pnpm install --frozen-lockfile --silent
pnpm --filter @mochlos/sdk run build > /dev/null
pnpm --silent --filter @mochlos/reporter run bundle
out=$(mktemp -d)
cp packages/reporter/dist/reporter.mjs packages/reporter/deploy/compose.yaml packages/reporter/deploy/Dockerfile "$out"
echo "COMMIT=$commit" > "$out/.env"
if grep -lE "PRIVATE KEY|/Users/|/Volumes/|(^|[^A-Z0-9])S[A-Z2-7]{55}([^A-Z0-9]|$)" "$out"/*; then echo "These files hold a key or a path of this computer."; exit 1; fi
echo "commit ${commit:0:7}, $(du -h "$out/reporter.mjs" | cut -f1)"
at=/opt/hk/mochlos/stock-reporter
# one build at a time on that server, behind everybody else, and never on a full disk
COPYFILE_DISABLE=1 tar -C "$out" -cf - . | "$@" "set -e; mkdir -p $at/app; cd $at; install -d -m 700 -o 1000 -g 1000 keys state; tar -xf - -C app; cd app
[ \$(df --output=avail -BM / | tail -1 | tr -dc 0-9) -gt 8704 ] || { echo 'Less than 8.5 GB of disk is free there.'; exit 1; }
flock /opt/hk/.build.lock nice -n 19 docker compose up -d --build --pull missing 2>&1 | tail -4
for i in \$(seq 40); do [ \"\$(docker inspect -f '{{.State.Health.Status}}' mochlos-stock-reporter)\" = healthy ] && break; sleep 3; done
docker ps --filter name=mochlos-stock-reporter --format '{{.Names}} {{.Status}}'"
rm -rf "$out"
