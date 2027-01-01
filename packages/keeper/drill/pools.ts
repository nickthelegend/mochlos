// A pool for each market on testnet, from a visitor's side: real prices, a keeper, throwaway wallets with test USDC (their keys:
// .keeper/pools-proof-people.json, mode 600). Every transaction goes into deployments/pools-proof.jsonl.
//   npx tsx drill/pools.ts go         deposits into two pools, a trade in one of them, the hedge, both closed
//   npx tsx drill/pools.ts hold       a trade that stays open, so that money can leave its pool only at a signed price; `release` closes it
//   npx tsx drill/pools.ts withdraw   an hour after the deposits
//   npx tsx drill/pools.ts sees       how much one simulated call of `markets` and `mine` reads
// CONTRACT and TICKS: another copy than `trade_pools` and its ticks, such as the one in deployments/pools-proof.json. KEEPER: its health address.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { buyUsdc, firstTick, friendbot, hasUsdcTrustline, hedgeOf, keypairSigner, perpMarket, poolWorth, priceIn, TESTNET, Ticks, tokenBalance, TRADE, TradePools, TradeState, TradeWhy, usdcFor, worthAt, type TradeOrder, type TradePosition } from "@mochlos/sdk";
import { REPO, setting } from "../src/env.js";

const FILE = resolve(REPO, ".keeper/pools-proof-people.json"), OUT = resolve(REPO, "deployments/pools-proof.jsonl"), U = 10_000_000n;
mkdirSync(dirname(FILE), { recursive: true });
try {
  writeFileSync(FILE, JSON.stringify(Object.fromEntries(["lia", "ann"].map((n) => [n, Keypair.random().secret()]))) + "\n", { mode: 0o600, flag: "wx" });
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; // the wallets are there already
}
const secrets = JSON.parse(readFileSync(FILE, "utf8")) as Record<string, string>;
const d = TESTNET.d as Record<string, string>, contract = setting("CONTRACT") || d.trade_pools, url = setting("TICKS") || d.ticks_pools, health = setting("KEEPER") || url?.replace(/ticks$/, "keeper/health");
if (!contract || !url || !health) throw new Error("Which contract, and where are its ticks? Set CONTRACT and TICKS.");
const ticks = new Ticks(url), nap = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const usd = (x: bigint) => (Number(x) / 1e7).toFixed(4), price = (x: bigint) => (Number(x) / 1e14).toFixed(3);
const say = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)}Z ${s}`);
const note = (what: string, hash?: string) => {
  say(`${what}  ${hash ?? ""}`);
  appendFileSync(OUT, JSON.stringify({ at: new Date().toISOString().slice(0, 19) + "Z", what, ...(hash && { hash }) }) + "\n");
};
type Who = { t: TradePools; me: string };

async function person(name: string, least: bigint, xlm: string): Promise<Who> {
  const kp = Keypair.fromSecret(secrets[name]!), me = kp.publicKey(), signer = keypairSigner(kp, TESTNET.passphrase);
  if ((await fetch(`${TESTNET.horizonUrl}/accounts/${me}`)).status === 404) await friendbot(TESTNET, me);
  if (!(await hasUsdcTrustline(TESTNET, me)) || (await tokenBalance(TESTNET, d.token_USDC!, me)) < least) await buyUsdc(TESTNET, signer, xlm);
  say(`${name} ${me} has ${usd(await tokenBalance(TESTNET, d.token_USDC!, me))} USDC`);
  return { t: await TradePools.connect(TESTNET, signer, contract), me };
}
// what the keeper had sent before this run is no news
const told = new Set(health ? ((await (await fetch(health)).json()) as { last: { tx?: string }[] }).last.flatMap((x) => x.tx ?? []) : []);
/** What the keeper sent for this position, or for this person's request to a pool, since then. */
async function byKeeper(id: string, what: string, label: string, ticker?: string) {
  for (let i = 0; i < 15; i++, await nap(2)) {
    const { last } = (await (await fetch(health!)).json()) as { last: { id: string; what: string; ticker?: string; tx?: string; took?: number }[] };
    const x = last.find((y) => y.id === id && y.what === what && (!ticker || y.ticker === ticker) && y.tx && !told.has(y.tx));
    if (x) return told.add(x.tx!), note(`${label}, by the keeper${x.took ? ` ${x.took} s after the tick` : ""}`, x.tx);
  }
  throw new Error(`the keeper's "${what}" for ${id} isn't in its last ten`);
}
async function until(t: TradePools, id: bigint, ok: (p: TradePosition) => boolean, secs = 120) {
  for (const end = Date.now() + secs * 1000; ; await nap(1)) {
    const p = await t.position(id);
    if (ok(p)) return p;
    if (Date.now() > end) throw new Error(`position ${id} stayed ${TradeState[p.state]} ${TradeWhy[p.why]}`);
  }
}
async function opened(who: Who, o: TradeOrder, label: string) {
  const s = await who.t.open(who.me, o);
  note(`${label}: ordered, position ${s.result}`, s.txHash);
  const p = await until(who.t, s.result, (x) => x.state !== TradeState.Waiting);
  if (p.state !== TradeState.Open) throw new Error(`${label}: ${TradeState[p.state]} ${TradeWhy[p.why]}`);
  const tick = await ticks.at(firstTick(Number(p.asked))), said = tick && priceIn(tick, o.ticker, p.tolerance_bps);
  await byKeeper(String(p.id), "fill", `${label}: opened at ${price(p.entry)}, size ${usd(p.size)}, the exchanges said ${said ? price(said.price) : "?"}`);
  return p;
}
async function closed(who: Who, id: bigint, label: string) {
  const s = await who.t.close(id);
  note(`${label}: asked to close all of it`, s.txHash);
  const p = await until(who.t, id, (x) => x.state === TradeState.Closed);
  await byKeeper(String(id), "fill", `${label}: closed at ${price(p.exit)}, ${usd(p.paid)} of ${usd(p.put)} USDC back`);
  return p;
}
async function deposit(who: Who, ticker: string, usdc: bigint) {
  const s = await who.t.askDeposit(who.me, ticker, usdc, 0n);
  note(`${ticker} pool: deposit of ${usd(usdc)} USDC${s.result ? `, ${usd(s.result)} shares at once because nothing was open on ${ticker}` : " asked"}`, s.txHash);
  if (s.result) return;
  while (await who.t.ask(who.me, ticker)) await nap(2);
  await byKeeper(`${who.me} ${ticker}`, "settle", `${ticker} pool: deposit settled, ${usd((await who.t.lp(who.me, ticker)).shares)} shares`);
}
/** A pool as one line: the same line means that nothing in it has changed. */
const line = async (t: TradePools, ticker: string) => {
  const { pool: p } = await t.market(ticker);
  return `${usd(p.usdc)} USDC, ${usd(p.shares)} shares, ${usd(p.locked)} locked, ${usd(p.fees)} in fees`;
};

const A = "NVDA", B = "SPY";
const [what] = process.argv.slice(2);
if (what === "go") {
  const lia = await person("lia", 1_650n * U, "4500"), ann = await person("ann", 110n * U, "600");
  await deposit(lia, A, 1_000n * U);
  await deposit(lia, B, 500n * U);
  const [a, b] = [await line(lia.t, A), await line(lia.t, B)], rules = (await lia.t.market(A)).market;
  note(`${A} pool before the trade: ${a}`);
  note(`${B} pool before the trade: ${b}`);
  const top = perpMarket(A)!.maxLeverage;
  const long = await opened(ann, { ticker: A, long: true, stake: 100n * U, leverage: top * 100 }, `${A} long at ${top}x with 100 USDC`);
  note(`${A} pool with the trade open: ${await line(lia.t, A)}`);
  note(`${B} pool with the trade open: ${await line(lia.t, B)}, ${(await line(lia.t, B)) === b ? "unchanged" : "CHANGED"}`);

  // what the page's Hedge button does
  const see = async () => {
    for (;;) {
      const tick = await ticks.latest(), said = tick && priceIn(tick, A, rules.tolerance_bps);
      if (said) return { tick: tick!, said };
      await nap(3);
    }
  };
  const look = async () => {
    const { tick, said } = await see(), m = await lia.t.market(A), { shares } = await lia.t.lp(lia.me, A), own = await lia.t.positionsOf(lia.me);
    return { tick, said, m, shares, own, hedge: hedgeOf({ shares, pool: m.pool, market: m.market, book: m.book, own, price: said }) };
  };
  const side = (x: bigint) => `${x < 0n ? "short" : "long"} ${usd(x < 0n ? -x : x)}`;
  const { hedge: h } = await look();
  note(`lia's part of the ${A} pool makes them ${side(h.now.pool)} USD of ${A}`);
  if (h.do !== "open") throw new Error(`no hedge to open: ${JSON.stringify(h, (_, v) => (typeof v === "bigint" ? String(v) : v))}`);
  const hedge = await opened(lia, { ticker: A, long: h.long, stake: h.stake, leverage: h.leverage }, `hedge: ${A} ${h.long ? "long" : "short"} at ${h.leverage / 100}x with ${usd(h.stake)} USDC`);
  const after = (await look()).hedge;
  note(`after the hedge: pool ${side(after.now.pool)}, hedge ${side(after.now.own)}, together ${side(after.now.all)} USD`);

  // what she has in both, while the price moves: with the hedge, and what the pool's part alone would have done
  const start = await look(), value = (x: Awaited<ReturnType<typeof look>>) => {
    const pool = (x.shares * poolWorth(x.m.pool, [x.m], x.tick, x.tick.at, false)!) / x.m.pool.shares, p = x.own.find((y) => y.id === hedge.id)!;
    return { pool, hedge: worthAt(p, x.said.price, x.tick.at).left };
  };
  const was = value(start);
  let far = start;
  for (let i = 0; i < 40; i++) {
    await nap(10);
    const x = await look(), now = value(x), moved = (q: typeof x) => Math.abs(Number(q.said.price - start.said.price));
    if (i % 6 === 5) say(`${A} ${price(x.said.price)}: pool part ${usd(now.pool - was.pool)}, hedge ${usd(now.hedge - was.hedge)}, both ${usd(now.pool + now.hedge - was.pool - was.hedge)}`);
    if (moved(x) > moved(far)) far = x;
  }
  const now = value(far);
  note(`${A} from ${price(start.said.price)} to ${price(far.said.price)}: the part of the pool ${usd(now.pool - was.pool)}, the hedge ${usd(now.hedge - was.hedge)}, both together ${usd(now.pool + now.hedge - was.pool - was.hedge)} USDC`);

  await closed(ann, long.id, `${A} long at ${top}x`);
  await closed(lia, hedge.id, "hedge");
  note(`${A} pool after both closed: ${await line(lia.t, A)}`);
  note(`${B} pool after both closed: ${await line(lia.t, B)}, ${(await line(lia.t, B)) === b ? "unchanged" : "CHANGED"}`);
} else if (what === "hold") {
  await opened(await person("ann", 60n * U, "600"), { ticker: A, long: true, stake: 50n * U, leverage: 500 }, `${A} long at 5x with 50 USDC, to stay open`);
} else if (what === "release") {
  const ann = await person("ann", 0n, "0");
  for (const p of await ann.t.positionsOf(ann.me)) if (p.state === TradeState.Open) await closed(ann, p.id, `${p.ticker} long at ${p.leverage / 100}x`);
} else if (what === "withdraw") {
  const lia = await person("lia", 0n, "0");
  for (const ticker of [A, B]) {
    const { shares, since } = await lia.t.lp(lia.me, ticker), wait = Number(since) + TRADE.lpWait - Date.now() / 1000;
    if (!shares) continue;
    if (wait > 0) (say(`${ticker}: ${Math.ceil(wait / 60)} minutes to go`), await nap(wait + 6));
    const m = await lia.t.market(ticker), tick = m.pool.locked ? await ticks.latest() : undefined, worth = poolWorth(m.pool, [m], tick, Date.now() / 1000, false)!;
    const s = await lia.t.askWithdraw(lia.me, ticker, shares, (usdcFor(shares, m.pool, worth) * 99n) / 100n);
    note(`${ticker} pool: withdrawal of all ${usd(shares)} shares${s.result ? `, ${usd(s.result)} USDC at once` : " asked"}`, s.txHash);
    if (!s.result) {
      while (await lia.t.ask(lia.me, ticker)) await nap(2);
      await byKeeper(lia.me, "settle", `${ticker} pool: withdrawal paid out`, ticker);
    }
  }
  say(`lia has ${usd(await tokenBalance(TESTNET, d.token_USDC!, lia.me))} USDC, and is in ${(await lia.t.mine(lia.me)).length} pools`);
} else if (what === "sees") {
  const t = await TradePools.connect(TESTNET, undefined, contract), lia = Keypair.fromSecret(secrets.lia!).publicKey();
  const [desk, mine] = await Promise.all([t.desk(), t.mine(lia)]);
  say(`${desk.length} markets, each with its pool, in one call: ${usd(desk.reduce((a, m) => a + m.pool.usdc, 0n))} USDC; lia is in ${mine.map((m) => m.ticker).join(" and ") || "none"}`);
} else throw new Error("go, hold, release, withdraw or sees?");
