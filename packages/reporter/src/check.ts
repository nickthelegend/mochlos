/**
 * Checks the stored prices from outside. Nothing here trusts our server or its log.
 *
 *   pnpm --filter @mochlos/reporter check            the last hour
 *   pnpm --filter @mochlos/reporter check 6          the last six hours (the public testnet server keeps a week)
 *
 * It reads every round from the ledger with the three signed reports inside, checks each signature against the reporters'
 * keys, works the median out again, and holds what "Kraken" and "Gate" signed against those exchanges' own five-minute
 * candles. Candles are made of trades and the reports of the best offers, so a small distance is normal. It also says how
 * long after a slot's beginning its price was seen and stored.
 */
import { Keypair, rpc, scValToNative, StrKey, type xdr } from "@stellar/stellar-sdk";
import deployment from "../../../deployments/testnet.json" with { type: "json" };
import { Feed, message, SLOT, type Prices } from "./feed.js";
import { agree } from "./rule.js";
import { EXCHANGES, TICKERS, type Exchange, type Ticker } from "./sources.js";

const hours = Number(process.argv[2] ?? 1);
if (!(hours > 0 && hours <= 160)) throw new Error("hours: from 1 to 160");
const id = process.env.STOCK_FEED || (deployment as Record<string, string>).stockFeed;
if (!id) throw new Error("There is no stockFeed in deployments/testnet.json yet.");
const feed = new Feed(id);
const num = (p: bigint) => Number(p) / 1e14;

interface Signed { by: Exchange; at: bigint; prices: Prices; sig: Uint8Array }
interface Round { slot: number; hash: string; /** when its ledger closed */ closed: number; reports: Signed[]; stored: Prices }

async function rounds(): Promise<Round[]> {
  const { sequence } = await feed.server.getLatestLedger();
  const out: Round[] = [];
  let page: { startLedger: number } | { cursor: string } = { startLedger: Math.max(1, sequence - Math.ceil((hours * 3600) / 5)) };
  for (;;) {
    const r = await feed.server.getEvents({ ...page, filters: [{ type: "contract", contractIds: [id] }], limit: 200 } as rpc.Api.GetEventsRequest);
    for (const e of r.events) {
      const [, what, slot] = e.topic.map((t) => scValToNative(t) as unknown);
      if (what !== "stock_prices") continue;
      const got = await feed.server.getTransaction(e.txHash);
      if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`${e.txHash} isn't on the ledger any more`);
      out.push({ slot: Number(slot), hash: e.txHash, closed: got.createdAt, reports: reportsIn(got.envelopeXdr), stored: (scValToNative(e.value) as { prices: Prices }).prices });
    }
    if (r.latestLedger <= Number(BigInt(r.cursor.split("-")[0]!) >> 32n)) return out;
    if (!r.events.length && "cursor" in page && page.cursor === r.cursor) return out;
    page = { cursor: r.cursor };
  }
}

/** The signed reports, out of the transaction itself. */
function reportsIn(envelope: xdr.TransactionEnvelope): Signed[] {
  const find = (o: unknown): xdr.ScVal[] | undefined => {
    if (!o || typeof o !== "object") return undefined;
    if ("functionName" in o && "args" in o) return (o as { args: xdr.ScVal[] }).args;
    for (const v of Object.values(o)) {
      const got = find(v);
      if (got) return got;
    }
    return undefined;
  };
  return scValToNative(find(envelope)![0]!) as Signed[];
}

/** Low and high of an exchange's own trades around a slot: the candle that ends there and the one that starts there. */
type Range = (slot: number) => [number, number] | undefined;
async function candles(e: "KRAKEN" | "GATE", t: Ticker): Promise<Range> {
  const bars = new Map<number, [number, number]>();
  if (e === "KRAKEN") {
    const d = (await (await fetch(`https://api.kraken.com/0/public/OHLC?pair=${t}xUSD&interval=5&asset_class=tokenized_asset`)).json()) as { result: Record<string, (number | string)[][]> };
    for (const c of d.result[`${t}xUSD`]!) bars.set(Number(c[0]), [Number(c[3]), Number(c[2])]);
  } else {
    const n = Math.min(999, Math.ceil((hours * 3600) / SLOT) + 2);
    const d = (await (await fetch(`https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${t}X_USDT&interval=5m&limit=${n}`)).json()) as string[][];
    const usdt = (await (await fetch("https://api.exchange.coinbase.com/products/USDT-USD/ticker")).json()) as { price: string };
    for (const c of d) bars.set(Number(c[0]), [Number(c[4]) * Number(usdt.price), Number(c[3]) * Number(usdt.price)]);
  }
  return (slot) => {
    const near = [bars.get(slot - SLOT), bars.get(slot)].filter((x) => x !== undefined);
    return near.length ? [Math.min(...near.map((x) => x[0])), Math.max(...near.map((x) => x[1]))] : undefined;
  };
}

const keys = new Map((await feed.read<{ name: Exchange; key: Uint8Array }[]>("reporters")).map((r) => [r.name, Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(Buffer.from(r.key)))]));
const all = await rounds();
if (!all.length) throw new Error(`no price was stored in the last ${hours} h`);
let wrong = 0;
const bad = (text: string) => (wrong++, console.log(`WRONG ${text}`));
for (const r of all) {
  for (const s of r.reports) if (!keys.get(s.by)?.verify(message(id, Number(s.at), s.prices), Buffer.from(s.sig))) bad(`${r.hash}: ${s.by}'s signature isn't by its key of today`);
  for (const t of TICKERS) {
    if (r.stored[t] === undefined) continue;
    const got = agree(r.reports.flatMap((s) => (s.prices[t] === undefined ? [] : [s.prices[t]])));
    if (got?.price !== r.stored[t]) bad(`${r.hash}: ${t} is stored as ${num(r.stored[t])}, the reports give ${got && num(got.price)}`);
  }
}
const slots = [...new Set(all.map((r) => r.slot))].sort((a, b) => a - b);
const span = (slots.at(-1)! - slots[0]!) / SLOT + 1;
console.log(`${all.length} transactions, ${slots.length} of ${span} slots, ${new Date(slots[0]! * 1000).toISOString()} to ${new Date(slots.at(-1)! * 1000).toISOString()}`);
console.log(`every signature and every median: ${wrong ? `${wrong} WRONG` : "right"}\n`);
console.log("       prices   apart, most   " + (["KRAKEN", "GATE"] as const).map((e) => `outside ${e}'s own candles, most`.padEnd(36)).join(""));
for (const t of TICKERS) {
  const mine = all.filter((r) => r.stored[t] !== undefined);
  const apart = Math.max(0, ...mine.map((r) => { const p = r.reports.flatMap((s) => (s.prices[t] === undefined ? [] : [num(s.prices[t])])); return Math.max(...p) / Math.min(...p) - 1; }));
  const cells = [];
  for (const e of ["KRAKEN", "GATE"] as const) {
    const range = await candles(e, t);
    const off = mine.flatMap((r) => {
      const p = r.reports.find((s) => s.by === e)?.prices[t], c = range(r.slot);
      return p === undefined || !c ? [] : [Math.max(0, num(p) / c[1] - 1, 1 - num(p) / c[0])];
    });
    cells.push((off.length ? `${(Math.max(...off) * 100).toFixed(2)}% (${off.length} checked)` : "no candles").padEnd(36));
  }
  console.log(`${t.padEnd(6)} ${String(mine.length).padStart(6)}   ${(apart * 100).toFixed(2)}%         ${cells.join("")}`);
}
const middleOf = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)];
const late = (what: string, n: number[]) => console.log(`${what} after the slot began: usually ${middleOf(n)} s, at worst ${Math.max(...n)} s`);
console.log();
late("prices seen", all.flatMap((r) => r.reports.map((s) => Number(s.at) - r.slot)));
late("price stored", all.map((r) => r.closed - r.slot));
const used = Object.fromEntries(EXCHANGES.map((e) => [e, all.filter((r) => r.reports.some((s) => s.by === e)).length]));
console.log(`reports used: ${EXCHANGES.map((e) => `${e} ${used[e]}`).join(", ")}`);
process.exit(wrong ? 1 : 0);
