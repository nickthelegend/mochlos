#!/usr/bin/env bash
# Deploys the stock feed to testnet and writes its address to deployments/testnet.json as stockFeed.
#   contracts/stock-feed/deploy.sh '<what the reporter prints with --keys>'
# The deployer is a throwaway account without any rights. The feed's admin is the same one as everywhere in Mochlos; it can
# add a ticker or replace a reporter, and it can't set a price.
source "$(dirname "$0")/../../scripts/lib.sh"
WHO=${STOCK_DEPLOYER:-mochlos-stock-deployer}
reporters=${1:?"the reporters: [[\"KRAKEN\",\"<public key, hex>\"],...]"}
[ -z "$(get stockFeed)" ] || { echo "stockFeed is $(get stockFeed) already"; exit 1; }
addr "$WHO" >/dev/null || stellar keys generate "$WHO" --network $NET --fund >/dev/null 2>&1
[ -f "$WASM_DIR/mochlos_stock_feed.wasm" ] || (cd "$ROOT/contracts" && stellar contract build --package mochlos-stock-feed >/dev/null)
id=$(send "deploy the stock feed: Kraken, Gate, Raydium" contract deploy --network $NET --source-account "$WHO" \
  --wasm "$WASM_DIR/mochlos_stock_feed.wasm" -- --admin "$(get admin)" --reporters "$reporters" \
  --tickers '["SPY","QQQ","NVDA","AAPL","TSLA","GLD"]')
[[ $id =~ ^C[A-Z2-7]{55}$ ]] || { echo "no address came back: $id"; exit 1; }
put stockFeed "$id"
echo "stockFeed $id"
