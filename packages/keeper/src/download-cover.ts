/** Refresh the frozen Gate sample separately from the offline replay. */
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { setTimeout as wait } from "node:timers/promises";

const to = Date.parse("2026-12-30T00:00Z") / 1000;
const from = to - 394 * 86400;
const source = "https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=<ticker>X_USDT&interval=1h";
const markets: Record<string, string[][]> = {};
for (const ticker of ["SPY","QQQ","GLD","NVDA","AAPL","TSLA"]) {
  const hours = new Map<number,string[]>();
  for (let start = from; start <= to; start += 900 * 3600) {
    const end = Math.min(start + 899 * 3600, to);
    const url = source.replace("<ticker>",ticker) + `&from=${start}&to=${end}`;
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await fetch(url,{signal: AbortSignal.timeout(30000)});
        if (!r.ok) throw new Error(`Gate returned ${r.status} for ${url}.`);
        for (const [at,,close,high,low,open] of await r.json() as string[][]) {
          if (+at >= start && +at <= end) hours.set(+at,[open,high,low,close]);
        }
        break;
      } catch (e) {
        if (attempt >= 5) throw e;
        await wait(attempt * 1000);
      }
    }
    await wait(150);
  }
  const rows: string[][] = [];
  for (let at = from; at <= to; at += 3600) {
    const row = hours.get(at);
    if (!row) throw new Error(`Gate has no ${ticker}x candle at ${at}.`);
    rows.push(row);
  }
  markets[ticker] = rows;
  console.log(ticker,rows.length);
}
writeFileSync(new URL("../fixtures/cover.json.gz",import.meta.url), gzipSync(JSON.stringify({source, fetched:new Date().toISOString(),from,to,columns:["open","high","low","close"],markets})));
