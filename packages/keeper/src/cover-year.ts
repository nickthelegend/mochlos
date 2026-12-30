import { writeFileSync } from "node:fs";
import { replayCover } from "./cover.js";

const result = replayCover();
console.log(`365 starts from ${result.from} UTC, last exit ${result.to}. $1,000 held for 30 days, with or without a $1,000 short at ${result.leverage}x.`);
console.log("Losses in USD and counts over 5% and 10%. Good months are those when the shares rose. Means include fees.");
console.table(Object.entries(result.data).map(([ticker, r]) => ({
  ticker, alone: r.held.loss, covered: r.both.loss,
  "alone >5/10%": `${r.held.over5}/${r.held.over10}`, "both >5/10%": `${r.both.over5}/${r.both.over10}`,
  liquidated: r.liquidated, "then both avg": r.afterLine?.meanBoth ?? "—", "then losses": r.afterLine?.losses ?? "—", capped: r.capped,
  good: r.good, "gain avg": r.meanGain, "short avg": r.meanShort, "both avg": r.meanBoth,
})));
console.log("Worst covered month at every leverage (and how many of the 365 shorts ended early):");
console.table(Object.fromEntries(Object.entries(result.data).map(([ticker, r]) => [ticker, { alone: r.held.loss, ...Object.fromEntries(Object.entries(r.levels).map(([l, x]) => [`${l}x`, `${x.loss} (${x.ended})`])) }])));
writeFileSync(new URL("../../../apps/web/src/lib/cover-year.json", import.meta.url), JSON.stringify(result, null, 2) + "\n");
