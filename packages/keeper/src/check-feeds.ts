// Checks every Reflector feed Mochlos lists (and the ones it leaves out) over
// the history Reflector testnet still serves. Read only, no keys:
//   pnpm check:feeds
import { ASSETS, ContractHandle, price, REFLECTOR, TESTNET, UNLISTED_FEEDS } from "@mochlos/sdk";

const HOURS = 22;
const now = Math.floor(Date.now() / 300_000) * 300 - 300;
const rows = [...ASSETS.map((a) => ({ id: a.id, ticker: a.ticker, feed: a.feed, note: "listed" })), ...UNLISTED_FEEDS.map((u) => ({ id: "-", ticker: u.ticker, feed: u.feed, note: `not listed: ${u.reason}` }))];
const listed = new Set((await (await ContractHandle.connect(TESTNET, TESTNET.d.notes, {})).read<{ id: string; enabled: boolean }[]>("markets")).filter((m) => m.enabled).map((m) => m.id));

let bad = 0;
const out = await Promise.all(
  rows.map(async (r) => {
    const h = await ContractHandle.connect(TESTNET, REFLECTOR[r.feed], {});
    const pts = await Promise.all(
      Array.from({ length: HOURS }, (_, i) =>
        h.read<{ price: bigint } | undefined>("price", { asset: { tag: "Other", values: [r.ticker] }, timestamp: BigInt(now - i * 3600) }).catch(() => undefined),
      ),
    );
    const p = pts.filter((x): x is { price: bigint } => !!x).map((x) => price(x.price));
    const onChain = listed.has(r.id);
    if (r.note === "listed" && (p.length < HOURS - 2 || new Set(p).size < 2 || !onChain)) bad++;
    return {
      market: r.id,
      feed: `${r.feed} ${r.ticker}`,
      served: `${p.length}/${HOURS}`,
      "values seen": new Set(p).size,
      last: p.length ? p[0].toPrecision(6) : "-",
      range: p.length ? `${((Math.max(...p) / Math.min(...p) - 1) * 100).toFixed(2)}%` : "-",
      "notes contract": onChain ? "live" : "-",
      note: r.note,
    };
  }),
);
console.log(`Reflector testnet, one sample an hour over the last ${HOURS} hours (it keeps about a day)`);
console.table(out);
if (bad) {
  console.log(`${bad} listed feed(s) failed: not served, not moving, or not on the notes contract`);
  process.exit(1);
}
console.log(`${ASSETS.length} listed feeds are served, move, and are live markets on ${TESTNET.d.notes}`);
