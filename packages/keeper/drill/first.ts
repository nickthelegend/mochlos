// One small position on the real trade contract on testnet, from opening to close, and a limit order that is cancelled. Real
// ticks, our keeper on the server, a throwaway wallet with test USDC (its key: .keeper/trade-first.json, mode 600).
//   npx tsx drill/first.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { buyUsdc, firstTick, friendbot, hasUsdcTrustline, keypairSigner, mostNow, priceIn, TESTNET, Ticks, tokenBalance, Trade, TradeState, TradeWhy, worthAt, type TradePosition } from "@mochlos/sdk";
import { REPO } from "../src/env.js";

const FILE = resolve(REPO, ".keeper/trade-first.json"), U = 10_000_000n;
mkdirSync(dirname(FILE), { recursive: true });
if (!existsSync(FILE)) writeFileSync(FILE, JSON.stringify(Keypair.random().secret()) + "\n", { mode: 0o600, flag: "wx" });
const kp = Keypair.fromSecret(JSON.parse(readFileSync(FILE, "utf8")) as string), me = kp.publicKey(), signer = keypairSigner(kp, TESTNET.passphrase);
if ((await fetch(`${TESTNET.horizonUrl}/accounts/${me}`)).status === 404) await friendbot(TESTNET, me);
if (!(await hasUsdcTrustline(TESTNET, me))) await buyUsdc(TESTNET, signer, "50");

const d = TESTNET.d as Record<string, string>, t = await Trade.connect(TESTNET, signer), ticks = new Ticks(d.ticks!);
const usdc = (x: bigint) => (Number(x) / 1e7).toFixed(4), say = (s: string) => console.log(`${new Date().toISOString().slice(0, 19)}Z ${s}`);
const until = async (id: bigint, ok: (p: TradePosition) => boolean) => {
  for (const end = Date.now() + 60_000; ; await new Promise((r) => setTimeout(r, 1000))) {
    const p = await t.position(id);
    if (ok(p)) return p;
    if (Date.now() > end) throw new Error(`position ${id} stayed ${TradeState[p.state]} ${TradeWhy[p.why]}`);
  }
};
say(`trade ${d.trade}, wallet ${me} with ${usdc(await tokenBalance(TESTNET, d.token_USDC!, me))} USDC`);
const [pool, markets] = await Promise.all([t.pool(), t.markets()]);
for (const { market, book } of markets) {
  const [long, short] = [true, false].map((side) => mostNow(pool, market, book, side, market.max_leverage));
  say(`${market.ticker} up to ${market.max_leverage / 100}x, fits now: long ${usdc(long!.stake)}, short ${usdc(short!.stake)} USDC`);
}

const opened = await t.open(me, { ticker: "SPY", long: true, stake: 10n * U, leverage: 2_000 });
say(`position ${opened.result}: 10 USDC long SPY at 20x  ${opened.txHash}`);
const p = await until(opened.result, (x) => x.state === TradeState.Open);
const at = priceIn((await ticks.at(firstTick(Number(p.asked))))!, "SPY", p.tolerance_bps)!;
say(`open at ${Number(p.entry) / 1e14}, the three exchanges said ${Number(at.price) / 1e14} at its tick`);
const now = await ticks.latest();
if (now) say(`worth ${usdc(worthAt(p, priceIn(now, "SPY", p.tolerance_bps)!.toClose(true), now.at).left)} USDC right after`);
const closing = await t.close(opened.result);
say(`asked to close  ${closing.txHash}`);
const q = await until(opened.result, (x) => x.state === TradeState.Closed);
say(`closed at ${Number(q.exit) / 1e14}: ${usdc(q.paid)} USDC back, ${usdc(q.fees)} of it was fees`);

const limit = await t.open(me, { ticker: "QQQ", long: false, stake: 5n * U, leverage: 1_000, limit: p.entry * 10n, rest: true });
say(`order ${limit.result}: 5 USDC short QQQ at 10x, only far above today's price  ${limit.txHash}`);
const off = await t.cancel(limit.result), back = await t.position(limit.result);
say(`cancelled, ${usdc(back.paid)} USDC back  ${off.txHash}`);
const { last } = (await (await fetch(new URL("/api/trade-keeper/health", d.ticks!))).json()) as { last: { id: string; what: string; tx?: string; took?: number }[] };
for (const x of last.filter((x) => x.id === String(opened.result)).reverse()) say(`our keeper: ${x.what} after ${x.took} s  ${x.tx}`);
