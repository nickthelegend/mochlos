#!/usr/bin/env bash
# Puts the web app online as a static page. It builds a committed checkout and uploads only what was built.
#   scripts/deploy-web.sh <vercel project> [--dry]     --dry builds and checks, and uploads nothing
# The page says which commit it is: <meta name="commit"> in its HTML, and /commit.txt.
set -euo pipefail
project=${1:?which Vercel project?}
site="https://$project.vercel.app"
cd "$(dirname "$0")/.."
[[ -z $(git status --porcelain) ]] || { echo "This checkout has changes. Commit them first."; exit 1; }
commit=$(git rev-parse HEAD)

pnpm install --frozen-lockfile --silent
rm -rf apps/web/dist
pnpm run build
out=$(mktemp -d)/$project
cp -R apps/web/dist "$out"
echo "$commit" > "$out/commit.txt"
# the routes and headers of vercel.json, without its build: this folder is the build
node --input-type=module - "$out" "$site" "$commit" <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
const [out, site, commit] = process.argv.slice(2);
const { rewrites, headers } = JSON.parse(readFileSync("vercel.json", "utf8"));
writeFileSync(`${out}/vercel.json`, JSON.stringify({ framework: null, buildCommand: null, installCommand: null, rewrites, headers }, null, 2));
const page = readFileSync(`${out}/index.html`, "utf8");
// a share picture needs its whole address
const next = page.replaceAll('content="/art/og.jpg"', `content="${site}/art/og.jpg"`).replace("</title>", `</title>\n    <meta name="commit" content="${commit}" />\n    <meta property="og:url" content="${site}/" />`);
if (next.split(`${site}/art/og.jpg`).length !== 3 || !next.includes('name="commit"')) throw new Error("index.html is not what this script expects");
writeFileSync(`${out}/index.html`, next);
JS

# nothing but the build may leave this computer
if find "$out" \( -name ".env*" -o -name "*.map" -o -name "*.ts" -o -name "*.tsx" \) | grep .; then echo "These files do not belong online."; exit 1; fi
if grep -rlE "sk-ant-|PRIVATE KEY|/Users/|/Volumes/|(^|[^A-Z0-9])S[A-Z2-7]{55}([^A-Z0-9]|$)" "$out"; then echo "These files hold a key or a path of this computer."; exit 1; fi
echo "$(find "$out" -type f | wc -l | tr -d ' ') files, $(du -sh "$out" | cut -f1), commit ${commit:0:7}: $out"
[[ ${2:-} == --dry ]] && exit 0
vercel deploy "$out" --prod --yes --project "$project"
