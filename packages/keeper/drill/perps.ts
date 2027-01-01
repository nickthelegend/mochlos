// The second version of Trade on testnet, from a visitor's side: real ticks, our keeper on the server, throwaway wallets with test
// USDC (their keys: .keeper/perps-proof.json, mode 600). Every transaction goes into deployments/perps-proof.jsonl.
//   npx tsx drill/perps.ts go         a deposit, an ETF at 50x in two parts, a stock short with more margin, an exit, a limit order
//   npx tsx drill/perps.ts all        every one of the 40 markets at its most leverage, 2 USDC each, opened and closed
//   npx tsx drill/perps.ts withdraw   an hour after the deposit
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { buyUsdc, firstTick, friendbot, hasUsdcTrustline, keypairSigner, priceIn, TESTNET, Ticks, tokenBalance, Trade, TradeState, TradeWhy, type TradeOrder, type TradePosition } from "@mochlos/sdk";
import { REPO } from "../src/env.js";

const FILE = resolve(REPO, ".keeper/perps-proof.json"), OUT = resolve(REPO, "deployments/perps-proof.jsonl"), U = 10_000_000n;
mkdirSync(dirname(FILE), { recursive: true });
try {
  writeFileSync(FILE, JSON.stringify(Object.fromEntries(["ann", "ben", "lia"].map((n) => [n, Keypair.random().secret()]))) + "\n", { mode: 0o600, flag: "wx" });
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; // the wallets are there already
}
const secrets = JSON.parse(readFileSync(FILE, "utf8")) as Record<string, string>;
const d = TESTNET.d as Record<string, string>, ticks = new Ticks(d.ticks!), nap = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const usd = (x: bigint) => (Number(x) / 1e7).toFixed(4), price = (x: bigint) => (Number(x) / 1e14).toFixed(3);
const say = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)}Z ${s}`);
const note = (what: string, hash?: string) => {
  say(`${what}  ${hash ?? ""}`);
  if (hash) appendFileSync(OUT, JSON.stringify({ at: new Date().toISOString().slice(0, 19) + "Z", what, hash }) + "\n");
};

async function person(name: string, xlm: string): Promise<{ t: Trade; me: string }> {
  const kp = Keypair.fromSecret(secrets[name]!), me = kp.publicKey(), signer = keypairSigner(kp, TESTNET.passphrase);
  if ((await fetch(`${TESTNET.horizonUrl}/accounts/${me}`)).status === 404) await friendbot(TESTNET, me);
  if (!(await hasUsdcTrustline(TESTNET, me)) || (await tokenBalance(TESTNET, d.token_USDC!, me)) < 30n * U) await buyUsdc(TESTNET, signer, xlm);
  say(`${name} ${me} has ${usd(await tokenBalance(TESTNET, d.token_USDC!, me))} USDC`);
  return { t: await Trade.connect(TESTNET, signer), me };
}
/** What our keeper sent for this position or account since then. */
async function byKeeper(id: string, what: string, label: string) {
  const url = d.ticks!.replace(/ticks$/, "keeper/health");
  for (let i = 0; i < 15; i++, await nap(2)) {
    const { last } = (await (await fetch(url)).json()) as { last: { id: string; what: string; tx?: string; took?: number; at: string }[] };
    const x = last.find((y) => y.id === id && y.what === what && y.tx && !told.has(y.tx));
    if (x) return told.add(x.tx!), note(`${label}, by our keeper${x.took ? ` ${x.took} s after the tick` : ""}`, x.tx);
  }
  say(`the keeper's "${what}" for ${id} isn't in its last ten`);
}
const told = new Set<string>();
async function until(t: Trade, id: bigint, ok: (p: TradePosition) => boolean, secs = 90) {
  for (const end = Date.now() + secs * 1000; ; await nap(1)) {
    const p = await t.position(id);
    if (ok(p)) return p;
    if (Date.now() > end) throw new Error(`position ${id} stayed ${TradeState[p.state]} ${TradeWhy[p.why]}`);
  }
}
async function opened(who: { t: Trade; me: string }, o: TradeOrder, label: string) {
  const s = await who.t.open(who.me, o);
  note(`${label}: ordered, position ${s.result}`, s.txHash);
  const p = await until(who.t, s.result, (x) => x.state !== TradeState.Waiting);
  if (p.state !== TradeState.Open) throw new Error(`${label}: ${TradeState[p.state]} ${TradeWhy[p.why]}`);
  const tick = await ticks.at(firstTick(Number(p.asked))), said = tick && priceIn(tick, o.ticker, p.tolerance_bps);
  await byKeeper(String(p.id), "fill", `${label}: opened at ${price(p.entry)}, size ${usd(p.size)}, the exchanges said ${said ? price(said.price) : "?"}`);
  return p;
}
async function closed(who: { t: Trade }, id: bigint, share: number, label: string) {
  const s = await who.t.close(id, share);
  note(`${label}: asked to close ${share / 100}%`, s.txHash);
  const p = await until(who.t, id, (x) => x.closing_bps === 0);
  await byKeeper(String(id), "fill", `${label}: closed at ${price(p.exit)}, ${usd(p.paid)} USDC paid out so far`);
  return p;
}

const [what] = process.argv.slice(2);
if (what === "go") {
  const [ann, ben, lia] = [await person("ann", "120"), await person("ben", "120"), await person("lia", "400")];
  const into = await lia.t.askDeposit(lia.me, 200n * U, 0n);
  note(`pool deposit of 200 USDC${into.result ? `: ${usd(into.result)} shares at once, nothing was open` : ": asked"}`, into.txHash);
  if (!into.result) {
    while (await lia.t.ask(lia.me)) await nap(2);
    await byKeeper(lia.me, "settle", `pool deposit: ${usd((await lia.t.lp(lia.me)).shares)} shares`);
  }
  const etf = await opened(ann, { ticker: "SPY", long: true, stake: 20n * U, leverage: 5_000 }, "SPY long at 50x with 20 USDC");
  const stock = await opened(ben, { ticker: "NVDA", long: false, stake: 20n * U, leverage: 2_500 }, "NVDA short at 25x with 20 USDC");
  await closed(ann, etf.id, 5_000, "SPY long at 50x");
  await closed(ann, etf.id, 10_000, "SPY long at 50x");
  const more = await ben.t.add(stock.id, 5n * U);
  note(`NVDA short at 25x: 5 USDC more margin, ${usd((await ben.t.position(stock.id)).stake)} behind it now`, more.txHash);
  const limit = await ann.t.open(ann.me, { ticker: "AAPL", long: true, stake: 5n * U, leverage: 1_000, limit: (priceIn((await ticks.latest())!, "AAPL", 25)!.price * 95n) / 100n, rest: true });
  note(`AAPL limit order 5% under the market, 10x: order ${limit.result} waits`, limit.txHash);
  const off = await ann.t.cancel(limit.result);
  note(`AAPL limit order cancelled, ${usd((await ann.t.position(limit.result)).paid)} USDC back`, off.txHash);
  // both so close that the market reaches one of them soon
  const exit = await opened(ann, { ticker: "QQQ", long: true, stake: 10n * U, leverage: 5_000 }, "QQQ long at 50x with 10 USDC");
  const set = await ann.t.exits(exit.id, (exit.entry * 100_010n) / 100_000n, (exit.entry * 99_990n) / 100_000n);
  note("QQQ long at 50x: take profit 0.01% above and stop loss 0.01% below set", set.txHash);
  const out = await until(ann.t, exit.id, (x) => x.state === TradeState.Closed, 1_800);
  await byKeeper(String(exit.id), "trigger", `QQQ long at 50x: ${out.why === TradeWhy.Take ? "take profit" : "stop loss"} at ${price(out.exit)}`);
  await closed(ben, stock.id, 10_000, "NVDA short at 25x");
} else if (what === "all") {
  const ann = await person("ann", "120"), markets = (await ann.t.markets()).map(({ market }) => market), done: string[] = [];
  // ten positions are the most one account can have
  for (let i = 0; i < markets.length; i += 8) {
    const some: { id: bigint; label: string; ordered: string }[] = [];
    for (const [k, m] of markets.slice(i, i + 8).entries()) {
      const long = (i + k) % 2 === 0, label = `${m.ticker} ${long ? "long" : "short"} at ${m.max_leverage / 100}x`;
      const s = await ann.t.open(ann.me, { ticker: m.ticker, long, stake: 2n * U, leverage: m.max_leverage });
      some.push({ id: s.result, label, ordered: s.txHash });
    }
    for (const x of some) {
      const p = await until(ann.t, x.id, (y) => y.state !== TradeState.Waiting);
      if (p.state !== TradeState.Open) { say(`${x.label}: NOT OPENED, ${TradeState[p.state]} ${TradeWhy[p.why]}`); continue; }
      const asked = await ann.t.close(x.id), q = await until(ann.t, x.id, (y) => y.state === TradeState.Closed);
      done.push(x.label);
      note(`all markets: ${x.label}, position ${x.id}, opened at ${price(p.entry)}, closed at ${price(q.exit)}, ${usd(q.paid)} of 2 USDC back; its order`, x.ordered);
      note(`all markets: ${x.label}, asked to close`, asked.txHash);
    }
  }
  say(`${done.length} of ${markets.length} markets opened and closed`);
} else if (what === "withdraw") {
  const lia = await person("lia", "400"), { shares } = await lia.t.lp(lia.me);
  const asked = await lia.t.askWithdraw(lia.me, shares);
  note(`pool withdrawal of all ${usd(shares)} shares${asked.result ? `: ${usd(asked.result)} USDC at once` : ": asked"}`, asked.txHash);
  if (!asked.result) {
    while (await lia.t.ask(lia.me)) await nap(2);
    await byKeeper(lia.me, "settle", "pool withdrawal paid out");
  }
  say(`lia has ${usd(await tokenBalance(TESTNET, d.token_USDC!, lia.me))} USDC and ${usd((await lia.t.lp(lia.me)).shares)} shares`);
} else throw new Error("go, all or withdraw?");
