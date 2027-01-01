// Walks the drill on testnet through everything a position can go through. The contracts, the keeper, the signatures and the
// USDC transfers are real; the prices are made up here and signed with test keys, and no exchange is asked anything.
//   npx tsx drill/run.ts            opens, closes, exits, a lone spike, liquidation, an 8% gap, orders that nobody fills, a crowd
//   npx tsx drill/run.ts fifty      only the part at 50x: a liquidation, a jump past the line, the most a position can win
//   npx tsx drill/run.ts crowd      only the last of these
//   npx tsx drill/run.ts burst      how many orders get into one ledger
//   npx tsx drill/run.ts flood      everybody gets out while small orders fill every ledger; an hour after a deposit
//   npx tsx drill/run.ts withdraw   an hour later: takes money out of the pool while positions are open
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { appendFileSync } from "node:fs";
import { firstTick, keypairSigner, lineOf, lowestOut, poolWorth, sharesFor, TESTNET, tokenBalance, Trade, TradeState, TradeWhy, type Tick, type TradeOrder, type TradePosition, usdcFor, worthAt } from "@mochlos/sdk";
import { signTick, TickBook } from "../../reporter/src/ticks.js";
import type { Exchange } from "../../reporter/src/sources.js";
import { REPO } from "../src/env.js";
import { CROWD, drill, floodAccounts, keys, measure, NAME, REPORTERS } from "./setup.js";

process.env.TRADE_KEEPER_KEYS = resolve(REPO, ".keeper/perps-drill-keeper.json");
const { follow, keeperAccounts, TradeKeeper } = await import("../src/trade-keeper.js");

const U = 10_000_000n, D = 10n ** 14n;
const contract = drill().trade!, k = keys();
const usdc = (x: bigint) => (Number(x) / 1e7).toFixed(4);
const T0 = Date.now();
const REPORT = resolve(REPO, `deployments/perps-drill-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.log`);
const say = (text: string) => (console.log(`${((Date.now() - T0) / 1000).toFixed(0).padStart(4)} s  ${text}`), appendFileSync(REPORT, `${new Date().toISOString().slice(0, 19)}Z ${text}\n`));
const nap = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
let bad = 0;
function check(what: string, ok: boolean, more = "") {
  if (!ok) bad++;
  say(`${ok ? "  ok  " : "WRONG "}${what}${more && `: ${more}`}`);
}
const near = (a: bigint, b: number, by = 0.001) => Math.abs(Number(a) / 1e7 - b) < by;

// ---- the made-up price
/** What the three test reporters say, in dollars; undefined: they sign that they have nothing. */
let price: number | undefined = 700;
const book = new TickBook();
const server = createServer((q, r) => void book.answer(q, r)).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/ticks`;
const ticks = new Map<number, Tick>();
let making = true;
const maker = (async () => {
  while (making) {
    const at = (Math.floor(Date.now() / 10_000) + 1) * 10;
    await nap(at - Date.now() / 1000 + 1); // the real reporters need about a second for their exchanges
    const said = price === undefined ? {} : { SPY: BigInt(Math.round(price * 10_000)) * 10n ** 10n };
    const t = { at, reports: REPORTERS.map((r) => signTick(contract, k[r], r as unknown as Exchange, at, said)) } as unknown as Tick;
    ticks.set(at, t);
    book.add({ tick: t, left: {} });
  }
})();
const tickAt = async (at: number) => {
  while (!ticks.has(at)) await nap(0.2);
  return ticks.get(at)!;
};
/** The next tick shows this price. Comes back when it is out. */
async function next(usd: number | undefined) {
  price = usd;
  const at = (Math.floor(Date.now() / 10_000) + 1) * 10;
  const t = await tickAt(at);
  say(`tick ${at % 1000}: ${usd ?? "no price"}`);
  return t;
}

// ---- the keeper, exactly the one that will run on the server
const keeper = await TradeKeeper.start(contract, await keeperAccounts(8), (d) => {
  say(`      keeper: ${d.what} ${d.id} ${d.error ? `refused: ${d.error}` : `${d.what === "fill" ? TradeState[Number(d.outcome)] : d.what === "trigger" ? TradeWhy[Number(d.outcome)] : (d.outcome ?? "done")}${d.took ? ` ${d.took} s after the tick` : ""}`}`);
  if (d.took) took.set(`${d.what} ${d.id}`, d.took);
  if (d.what === "settle" && d.tx) settles.push({ tx: d.tx, got: BigInt(d.outcome!) });
  if (d.tx) void measure(d.what, d.tx).catch((e: Error) => say(`not measured: ${e.message}`));
});
const took = new Map<string, number>();
const settles: { tx: string; got: bigint }[] = [];
let listening: AbortController | undefined;
function wake() {
  listening = new AbortController();
  void follow(url, (t) => void keeper.tick(t), listening.signal).catch(() => {});
}
const sleep = () => listening?.abort();

// ---- people
const [ann, ben, cem, lp] = await Promise.all((["ann", "ben", "cem", "lp"] as const).map((p) => Trade.connect(TESTNET, keypairSigner(k[p], TESTNET.passphrase), contract)));
const look = ann!;
async function did<T>(label: string, sent: Promise<{ result: T; txHash: string }>): Promise<T> {
  const { result, txHash } = await sent;
  await measure(label, txHash);
  return result;
}
const open = async (who: Trade, label: string, o: Partial<TradeOrder> & Pick<TradeOrder, "long">) => {
  const id = await did("open", who.open(who.h.signerKey!, { ticker: "SPY", stake: 10n * U, leverage: 2000, ...o }));
  say(`order ${id}: ${label}`);
  return id;
};
async function until(id: bigint, what: string, ok: (p: TradePosition) => boolean, secs = 60) {
  for (const end = Date.now() + secs * 1000; ; await nap(1)) {
    const p = await look.position(id);
    if (ok(p)) return p;
    if (Date.now() > end) throw new Error(`position ${id} never got to "${what}": ${TradeState[p.state]} ${TradeWhy[p.why]}`);
  }
}
async function settled(what: string, secs = 60) {
  for (const end = Date.now() + secs * 1000; await look.ask(k.lp.publicKey()); await nap(1)) if (Date.now() > end) throw new Error(`${what} was never settled`);
}
/** Our keeper settled a request to the pool, and the SDK's own arithmetic gives the same, to the last digit, with that tick. */
async function toTheUnit(what: string, sent: Promise<{ result: bigint; txHash: string }>) {
  const who = k.lp.publicKey(), [pool, markets, had] = await Promise.all([look.pool(), look.markets(), settles.length]);
  const { txHash } = await sent;
  const asked = await measure(what, txHash), t = await tickAt(firstTick(Date.parse(asked.at) / 1000));
  const a = await look.ask(who);
  await settled(what);
  while (settles.length === had) await nap(0.2);
  const { tx, got } = settles.at(-1)!, now = Date.parse((await measure("settle", tx)).at) / 1000, into = !!a && a.usdc > 0n;
  const worth = poolWorth(pool, markets, t, now, into)!, should = into ? sharesFor(a!.usdc, pool, worth) : usdcFor(a!.shares, pool, worth);
  check(`${what}: to the unit`, got === should, `${got} from the contract, ${should} from the SDK, in units of 0.0000001, at tick ${t.at % 1000}`);
  return { ledger: asked.ledger, got };
}
const isOpen = (p: TradePosition) => p.state === TradeState.Open;
const ended = (p: TradePosition) => p.state >= TradeState.Closed;
async function sums(when: string) {
  const [pool, has] = await Promise.all([look.pool(), tokenBalance(TESTNET, TESTNET.d.token_USDC, contract)]);
  check(`every USDC in one place ${when}`, has === pool.usdc + pool.stakes + pool.waiting + pool.owed && pool.locked <= pool.usdc, `${usdc(has)} = pool ${usdc(pool.usdc)} (${usdc(pool.locked)} locked) + stakes ${usdc(pool.stakes)} + orders ${usdc(pool.waiting)} + owed ${usdc(pool.owed)}`);
  return pool;
}
const refusedWith = async (what: string, call: Promise<unknown>) => {
  const e = await call.then(() => undefined, (e: Error) => e);
  check(`${what} is refused`, !!e, e?.message);
};

/** Ends what is left of an earlier try. */
const cleared = (names: readonly (keyof typeof k)[]) => Promise.all(names.map(async (name) => {
  const c = await Trade.connect(TESTNET, keypairSigner(k[name], TESTNET.passphrase), contract), left = await look.positionsOf(k[name].publicKey());
  for (const p of left) await (p.state === TradeState.Resting ? did("cancel", c.cancel(p.id)) : did("close", c.close(p.id)));
  for (const p of left) await until(p.id, "over", ended, 90);
  if (left.length) say(`${name}'s ${left.length} from before are over`);
  return c;
}));

/** What 50x does: the line is about 1.4% away, and a jump past it costs the trader the stake and the pool the rest. */
async function fifty() {
  say("50x. ann long, ben short, 10 USDC each: 500 USDC of SPY");
  const p = await until(await open(ann!, "ann long 50x", { long: true, leverage: 5_000 }), "open", isOpen);
  const line = Number(lineOf(p, Date.now() / 1000)) / 1e14;
  check("it is open at 700 with 500 USDC of size", p.entry === 700n * D && p.size === 500n * U, `fee ${usdc(p.fees)}, ${usdc(p.max_win)} locked for its win, its line at ${line.toFixed(2)}, ${((1 - line / 700) * 100).toFixed(2)}% away`);
  await refusedWith("more than 50x", ann!.open(k.ann.publicKey(), { ticker: "SPY", long: true, stake: 10n * U, leverage: 5_001 }));
  await next(691);
  await next(691);
  check("691 is not past its line", isOpen(await look.position(p.id)));
  const before = await sums("before the liquidation");
  await next(689), await next(689);
  const q = await until(p.id, "liquidated", ended), should = worthAt(p, 689n * D, Number(q.opened)).left;
  check("two ticks at 689 liquidated it", q.state === TradeState.Liquidated && near(q.paid, Number(should) / 1e7, 0.01), `${usdc(q.paid)} of 10 USDC back`);
  say(`the pool went from ${usdc(before.usdc)} to ${usdc((await sums("after it")).usdc)} USDC`);

  await next(700);
  const s = await until(await open(ben!, "ben short 50x", { long: false, leverage: 5_000 }), "open", isOpen), held = await sums("before the jump");
  await next(721), await next(721);
  const gone = await until(s.id, "liquidated", ended);
  check("a jump of 3% between two ticks took ben's stake and nothing more", gone.state === TradeState.Liquidated && gone.paid === 0n);
  const now = await sums("after the jump");
  check("the pool kept the stake", now.usdc > held.usdc, `${usdc(now.usdc - held.usdc)} USDC more`);

  await next(700);
  const w = await until(await open(ann!, "ann long 50x again", { long: true, leverage: 5_000 }), "open", isOpen);
  await next(784);
  const won = await until(w.id, "closed at the most it can win", ended);
  check("12% up pays five times the stake and no more", won.why === TradeWhy.MaxWin && near(won.paid, 10 + 50 - 0.5, 0.02), `${usdc(won.paid)} USDC for 10`);
  await sums("after the win");
  await next(700);
}

async function crowded() {
  say("9. forty small orders are due at one tick, and then a liquidation and a large order");
  const crowd = await cleared(CROWD);
  const v = await open(ann!, "ann long 20x", { long: true });
  await until(v, "open", isOpen);
  await Promise.all(crowd.map(async (c, i) => {
    for (let n = 0; n < 10; n++) await did("open", c.open(k[CROWD[i]!].publicKey(), { ticker: "SPY", long: true, stake: U, leverage: 200, limit: 670n * D, rest: true }));
  }));
  const small = Array.from({ length: 40 }, (_, i) => v + 1n + BigInt(i));
  say(`orders ${small[0]} to ${small.at(-1)}: long 2x at 670 or better, 1 USDC each`);
  const ledgers = new Set((await look.positionsAt(small)).map((p) => p.asked)).size;
  check("several people's orders got into the same ledger", ledgers < 20, `40 orders in ${ledgers} ledgers`);
  await next(665);
  const w = await open(ben!, "ben long 10x, 200 times as large as one of them", { long: true, stake: 40n * U, leverage: 1000 });
  await next(665);
  const [pv, pw] = await Promise.all([until(v, "liquidated", ended), until(w, "open", isOpen)]);
  const before9 = (await look.positionsAt(small)).filter(isOpen).length;
  check("the liquidation didn't wait", pv.state === TradeState.Liquidated && took.get(`liquidate ${v}`)! < 15, `${took.get(`liquidate ${v}`)} s after its second tick`);
  check("the large order didn't either", pw.state === TradeState.Open && took.get(`fill ${w}`)! < 15, `${took.get(`fill ${w}`)} s after its tick, when ${before9} of the 40 were open`);
  let left = 40;
  for (const end = Date.now() + 240_000; left && Date.now() < end; ) {
    await nap(5);
    left = (await look.positionsAt(small)).filter((p) => !isOpen(p)).length;
  }
  check("all forty opened after that", left === 0, `${((Date.now() - T0) / 1000).toFixed(0)} s into the drill`);
  await sums("at the end");
}

/**
 * Two dozen accounts send small orders into every ledger. How many get in, and does anybody who wants out have to wait for it?
 * `out`: also the exits, and the two requests of somebody in the pool.
 */
async function flooded(out: boolean) {
  say(`10. ${out ? "everybody gets out while" : "how many orders fit into a ledger when"} two dozen accounts send small orders into every ledger`);
  await cleared([...CROWD, "ann", "ben", "cem"]);
  const accounts = await floodAccounts();
  const again = new Map<string, number>();
  /** Counts how often a call had to be sent again because others were quicker. */
  const as = async (kp: (typeof accounts)[number], name: string) => {
    const s = keypairSigner(kp, TESTNET.passphrase);
    s.onAgain = () => void again.set(name, (again.get(name) ?? 0) + 1);
    return Trade.connect(TESTNET, s, contract);
  };
  const all = await Promise.all(accounts.map((a) => as(a, "flood")));
  const hashes: string[] = [];
  let going = true, lost = 0;
  const small = async (t: Trade) => {
    const me = t.h.signerKey!, mine = (await look.positionsOf(me)).filter((p) => p.state === TradeState.Resting).map((p) => p.id);
    for (let i = 0; going; i++) {
      if (mine.length > 8) await t.cancel(mine.shift()!).catch(() => {});
      await t.open(me, { ticker: "SPY", long: true, stake: U, leverage: 200, limit: 100n * D, rest: true }).then(
        (s) => (mine.push(s.result), hashes.push(s.txHash)),
        (e: Error) => (lost++, lost < 4 && say(`      a small order: ${e.message}`)),
      );
      if (!out && i === 3) return;
    }
  };
  const people = out && { ann: await as(k.ann, "ann"), ben: await as(k.ben, "ben"), cem: await as(k.cem, "cem"), lp: await as(k.lp, "lp") };
  const ids = people && {
    close: await open(people.ann, "ann long 20x, to close", { long: true }),
    stop: await open(people.ann, "ann long 20x, to stop", { long: true }),
    line: await open(people.ben, "ben long 20x, to liquidate", { long: true }),
    limit: await open(people.cem, "cem long 20x at 600 or better, to cancel", { long: true, limit: 600n * D, rest: true }),
  };
  if (ids) for (const id of [ids.close, ids.stop, ids.line]) await until(id, "open", isOpen);
  const flood = all.map(small);
  if (people && ids) {
    await nap(12);
    const timed = async <T>(what: string, sent: () => Promise<{ result: T; txHash: string }>) => {
      const from = Date.now(), { txHash, result } = await sent(), secs = (Date.now() - from) / 1000;
      const { ledger } = await measure(what, txHash);
      exits.push({ what, ledger, secs });
      return result;
    };
    await timed("exits", () => people.ann.exits(ids.stop, 0n, 690n * D));
    await timed("add", () => people.ann.add(ids.close, U));
    await timed("close", () => people.ann.close(ids.close));
    await timed("cancel", () => people.cem.cancel(ids.limit));
    const who = k.lp.publicKey(), shares = (await look.lp(who)).shares;
    check("the close went through", (await until(ids.close, "closed", ended)).why === TradeWhy.Asked);
    // shares stay for an hour after a deposit
    if (Date.now() / 1000 > Number((await look.lp(who)).since) + 3_600) {
      for (const [what, ask] of [["ask_withdraw", () => people.lp.askWithdraw(who, shares / 10n, 1n)], ["ask_deposit", () => people.lp.askDeposit(who, 50n * U, 1n)]] as const) {
        const from = Date.now();
        let secs = 0;
        const { ledger } = await toTheUnit(what, ask().then((s) => ((secs = (Date.now() - from) / 1000), s)));
        exits.push({ what, ledger, secs });
      }
      check("the pool gave and took in the middle of it", (await look.lp(who)).shares > shares - shares / 10n);
    } else say("      the pool's money has to stay for another while: no withdrawal and no deposit this time");
    await next(689);
    check("the stop too", (await until(ids.stop, "stopped", ended)).why === TradeWhy.Stop);
    await next(665), await next(665);
    check("the liquidation too", (await until(ids.line, "liquidated", ended)).state === TradeState.Liquidated);
  }
  if (out) going = false;
  await Promise.all(flood);
  const perLedger = new Map<number, number>();
  for (const h of hashes) {
    const { ledger } = await measure("open", h);
    perLedger.set(ledger, (perLedger.get(ledger) ?? 0) + 1);
  }
  const counts = [...perLedger].sort(([a], [b]) => a - b).map(([, n]) => n);
  say(`${hashes.length} small orders in ${counts.length} ledgers: ${counts.join(" ")}; the most in one ledger ${Math.max(...counts)}; sent again ${again.get("flood") ?? 0} times, given up ${lost}`);
  for (const e of exits) say(`      ${e.what}: in ${e.secs.toFixed(1)} s, with ${perLedger.get(e.ledger) ?? 0} small orders in the same ledger`);
  if (people) check("nobody who wanted out had to send anything twice", !["ann", "ben", "cem", "lp"].some((p) => again.has(p)), JSON.stringify(Object.fromEntries(again)));
  await sums("after the flood");
}
const exits: { what: string; ledger: number; secs: number }[] = [];

say(`${NAME}. trade ${contract}, feed ${drill().feed}`);
try {
  if (process.argv[2] === "withdraw") {
    wake();
    const t = await next(700), who = k.lp.publicKey(), before = await sums("before the withdrawal");
    const mine = await look.lp(who);
    const half = mine.shares / 2n, fair = usdcFor(half, before, poolWorth(before, await look.markets(), t, t.at, false)!);
    // the price moves on while it waits
    price = 714;
    await toTheUnit("a withdrawal with positions open", lp!.askWithdraw(who, half, (fair * 97n) / 100n));
    const after = await sums("after the withdrawal");
    say(`${usdc(before.usdc - after.usdc)} USDC for half of ${usdc(mine.shares)} shares, with ${usdc(before.locked)} USDC locked behind open positions`);
    check("half of the shares are gone", (await look.lp(who)).shares === mine.shares - half);

    // one that nobody can fill: the shares stay
    const rest = await look.lp(who);
    await did("ask_withdraw", lp!.askWithdraw(who, rest.shares, before.usdc));
    await settled("a withdrawal that wants too much for its shares");
    check("it came back, with every share", (await look.lp(who)).shares === rest.shares && (await look.pool()).usdc === after.usdc);

    // one that nobody settles in time: only its owner may take the lowest value for it, or ask again
    sleep();
    const part = rest.shares / 4n;
    await did("ask_withdraw", lp!.askWithdraw(who, part, 1n));
    await nap(45);
    const lowest = lowestOut(part, await look.pool(), await look.markets());
    await refusedWith("a stranger taking the lowest value for somebody else", ann!.settleAsk(who));
    check("nothing moved", (await look.lp(who)).shares === rest.shares && !!(await look.ask(who)));
    wake();
    await next(714), await next(714);
    check("our keeper leaves it alone", !!(await look.ask(who)));
    const got = await did("settle, the lowest value", lp!.settleAsk(who));
    check("its owner took what the page would have shown", got === lowest, `${usdc(got)} USDC`);
    await sums("at the end");
  } else if (process.argv[2] === "fifty") {
    if ((await look.pool()).shares === 0n) await did("ask_deposit, nothing open", lp!.askDeposit(k.lp.publicKey(), 1_500n * U, 0n));
    wake();
    await next(700);
    await fifty();
  } else if (process.argv[2] === "crowd") {
    wake();
    await next(700);
    await crowded();
  } else if (process.argv[2] === "burst" || process.argv[2] === "flood") {
    wake();
    await next(700);
    await flooded(process.argv[2] === "flood");
  } else {
    const who = k.lp.publicKey();
    if ((await look.pool()).shares === 0n) await did("ask_deposit, nothing open", lp!.askDeposit(who, 1_500n * U, 0n));
    await sums("after the first deposit");
    wake();
    await next(700);

    await fifty();

    say("1. long and short at 20x");
    const a = await open(ann!, "ann long 20x", { long: true }), b = await open(ben!, "ben short 20x", { long: false });
    const [pa, pb] = [await until(a, "open", isOpen), await until(b, "open", isOpen)];
    check("both opened at the tick's price", pa.entry === 700n * D && pb.entry === 700n * D, `sizes ${usdc(pa.size)}, 5 times the stake locked: ${usdc(pa.max_win)}`);
    await sums("with both open");

    say("2. take profit and stop loss");
    const c = await open(cem!, "cem long 10x, take profit 706", { long: true, leverage: 1000, take: 706n * D });
    const e = await open(cem!, "cem short 10x, stop loss 706", { long: false, leverage: 1000, stop: 706n * D });
    await Promise.all([until(c, "open", isOpen), until(e, "open", isOpen)]);
    const seen = await next(700), pool = await look.pool(), books = await look.markets(), mine = await look.lp(who);
    const fair = sharesFor(100n * U, pool, poolWorth(pool, books, seen, seen.at, true)!);
    check("a deposit only waits, with positions open", (await did("ask_deposit, positions open", lp!.askDeposit(who, 100n * U, (fair * 99n) / 100n))) === 0n);
    check("its USDC is held apart", (await look.pool()).usdc === pool.usdc);
    await settled("the deposit");
    const got = (await look.lp(who)).shares - mine.shares;
    check("it got what the page would have shown", near(got, Number(fair) / 1e7, 0.01), `${usdc(got)} shares for 100 USDC`);
    await sums("after the deposit");
    await next(707);
    const [pc, pe] = [await until(c, "ended", ended), await until(e, "ended", ended)];
    check("take profit paid its own price", pc.why === TradeWhy.Take && pc.exit === 706n * D && near(pc.paid, 10 - 0.1 + (100 * 6) / 700), `${usdc(pc.paid)} USDC back, fees ${usdc(pc.fees)}`);
    check("stop loss closed at the tick", pe.why === TradeWhy.Stop && pe.exit === 707n * D, `${usdc(pe.paid)} USDC back`);

    say("3. half of ann's is closed, and she puts 1 USDC more behind the rest");
    await did("close", ann!.close(a, 5_000));
    const half = await until(a, "half", (p) => p.closing_bps === 0 && p.paid > 0n);
    check("half is left", half.size === 100n * U, `paid ${usdc(half.paid)} at ${Number(half.exit) / 1e14}`);
    await did("add", ann!.add(a, U));
    await did("exits", ann!.exits(a, 0n, 0n));

    say("4. one tick alone past ben's line, then two");
    const calm = await next(711), spike = await next(735);
    await next(711);
    await refusedWith("liquidating with the spike twice", ben!.liquidate(b, spike, spike, who));
    await refusedWith("liquidating with the spike and the tick before it", ben!.liquidate(b, calm, spike, who));
    // long enough that this spike can't be the first of the two ticks below
    for (let i = 0; i < 6; i++) await next(711);
    check("the spike liquidated nobody", isOpen(await look.position(b)));
    await next(735), await next(735);
    const lb = await until(b, "liquidated", ended);
    check("two ticks did", lb.state === TradeState.Liquidated, `${usdc(lb.paid)} USDC of the stake left at ${Number(lb.exit) / 1e14}`);
    await sums("after the liquidation");

    say("5. cem long and short at 20x, then the price falls by 8% between two ticks");
    await next(711);
    const l = await open(cem!, "cem long 20x", { long: true }), s = await open(cem!, "cem short 20x", { long: false });
    await Promise.all([until(l, "open", isOpen), until(s, "open", isOpen)]);
    const before = await sums("before the gap");
    await next(711 * 0.92), await next(711 * 0.92);
    const pl = await until(l, "liquidated", ended), pann = await until(a, "liquidated", ended);
    await did("close", cem!.close(s));
    const ps = await until(s, "closed", ended);
    check("the long lost its stake and nothing more", pl.state === TradeState.Liquidated && pl.paid === 0n);
    check("so did ann's rest", pann.state === TradeState.Liquidated, `${usdc(pann.paid - half.paid)} USDC left of it`);
    check("the short was paid in full", near(ps.paid, 10 - 0.2 + 200 * 0.08), `${usdc(ps.paid)} USDC for a stake of 10`);
    const after = await sums("after the gap");
    say(`the gap cost the pool ${usdc(before.usdc - after.usdc)} USDC`);

    say("6. an order and a close while the exchanges show nothing");
    const f = await open(ann!, "ann long 5x, stays open", { long: true, leverage: 500 }), g = await open(ben!, "ben short 5x, stays open", { long: false, leverage: 500 });
    await Promise.all([until(f, "open", isOpen), until(g, "open", isOpen)]);
    const had = await tokenBalance(TESTNET, TESTNET.d.token_USDC, k.cem.publicKey());
    await next(undefined);
    const n = await open(cem!, "cem long 20x, without a price", { long: true });
    await did("close", ann!.close(f, 2_000));
    const pn = await until(n, "given back", ended, 90);
    check("the keeper gave the order back in full", pn.state === TradeState.Back && pn.why === TradeWhy.NoTick && (await tokenBalance(TESTNET, TESTNET.d.token_USDC, k.cem.publicKey())) === had);
    check("the close still waits", (await look.position(f)).closing_bps === 2_000);
    await next(700);
    await until(f, "closed in part", (p) => p.closing_bps === 0, 90);
    check("it closed when there were prices again", true);

    say("7. an order while no keeper is awake: its owner takes it back");
    sleep();
    const o = await open(cem!, "cem long 20x, nobody fills it", { long: true });
    await refusedWith("taking it back while its tick can still come", cem!.cancel(o));
    await nap(45);
    await did("cancel", cem!.cancel(o));
    const po = await look.position(o);
    check("the stake is back in full", po.state === TradeState.Back && po.paid === po.put);
    wake();

    say("8. a limit order");
    const m = await open(cem!, "cem long 10x at 695 or better", { long: true, leverage: 1000, limit: 695n * D, rest: true });
    await next(700), await next(700);
    check("it waits", (await look.position(m)).state === TradeState.Resting);
    await next(694);
    const pm = await until(m, "open", isOpen);
    check("it opened at the tick after the one that reached it", pm.entry === 694n * D);
    await did("close", cem!.close(m));
    await until(m, "closed", ended);
    await next(700);
    await sums("with two positions left open for the withdrawal");

    await crowded();
  }
} catch (e) {
  bad++;
  // without our computer's folder names
  say(`STOPPED: ${(e as Error).stack?.replaceAll(new URL("../../..", import.meta.url).href, "")}`);
}
await nap(3);
making = false;
sleep();
await maker;
server.closeAllConnections();
server.close();
say(bad ? `${bad} went wrong` : "everything as it should be");
process.exit(bad ? 1 : 0);
