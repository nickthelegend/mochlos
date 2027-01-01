// Read-only checks against the live testnet deployment. No keys needed.
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { adapterOf, agrees, ContractHandle, Fund, funds, fromUnits, isShare, MochlosError, Notes, notesContracts, PERP_MARKETS, poolOf, price, PriceFeed, priceIn, RESTOCK_BELOW, StressLens, TESTNET, Ticks, tokenBalance, toUnits, Trade, TradePools, tradeRoom } from "@mochlos/sdk";

let fail = 0;
const ok = (cond: boolean, msg: string) => {
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
  if (!cond) fail++;
};

const d = TESTNET.d;
for (const home of [{ version: 2, assetId: "SPY" }, { version: 2, assetId: "XLM" }, { version: 1, assetId: "XLM" }] as const) {
  const id = poolOf(TESTNET, home);
  const pool = await ContractHandle.connect(TESTNET, id, {});
  const cfg = await pool.read<{ status: number; oracle: string }>("get_config");
  ok(cfg.status === 0, `Blend pool ${id} is active (status ${cfg.status})`);
  ok(cfg.oracle === adapterOf(TESTNET, home), `its oracle is our adapter without an admin ${cfg.oracle}`);
}

/** Reflector's testnet feed goes without a gold price for hours at times. Our contracts have to refuse then, so that is what is checked. */
const quiet = new Set<string>();
for (const id of ["SPY", "QQQ", "NVDA", "XLM", "BTC", "ETH", "GOLD"] as const) {
  const adapter = await ContractHandle.connect(TESTNET, adapterOf(TESTNET, { version: 2, assetId: id }), {});
  const token = d[`token_${id}`];
  const [mine, theirs] = await Promise.all([
    adapter.read<{ price: bigint } | undefined>("lastprice", { asset: { tag: "Stellar", values: [token] } }),
    (await PriceFeed.of(TESTNET, id)).last(),
  ]);
  if (!theirs && !isShare(id)) {
    quiet.add(id);
    ok(!mine, `Reflector has no price for ${id} right now, and our adapter makes none up`);
    continue;
  }
  ok(!!theirs && !!mine && BigInt(mine.price) === theirs.price, `adapter ${id} price = ${isShare(id) ? "the stock feed" : "Reflector"}'s ($${theirs ? price(theirs.price).toPrecision(6) : "?"})`);
}

for (const info of funds(TESTNET)) {
  const s = await (await Fund.connect(TESTNET, info)).snapshot();
  if (quiet.has(info.assetId)) {
    const no = await (await Fund.connect(TESTNET, info)).h.cost("mint", { to: TESTNET.readAccount, usdc_in: toUnits(20), min_shares: 0n }).catch((e: MochlosError) => e);
    ok(!s.fresh && no instanceof MochlosError && no.code === 1, `${info.key} ${info.id}: waits for a price, and refuses a buy until then (${no instanceof Error ? no.message : "it took one"})`);
    continue;
  }
  ok(s.nav >= 0n, `${info.key} ${info.id}: NAV $${fromUnits(s.nav).toFixed(2)}, leverage ${fromUnits(s.leverage).toFixed(3)}x, price fresh=${s.fresh}`);
}
// the app offers $25, $100 and $500 with one tap
for (const f of funds(TESTNET).filter((x) => x.version === 2 && !quiet.has(x.assetId))) {
  const { buy, limit } = await tradeRoom(TESTNET, f);
  const most = Math.floor(fromUnits(buy));
  // one send of the restock script adds about $350 of room
  const fix = limit === "desk" && f.assetId === "XLM" && f.long ? `. Restock the desk: pnpm restock:desk --send ${Math.ceil((RESTOCK_BELOW - most) / 350)}` : "";
  ok(most >= 100, `${f.key} takes a buy of up to $${most.toLocaleString("en-US")} (${limit === "desk" ? "the swap desk's stock" : "what Blend can lend"})${most >= 100 ? "" : fix}`);
  if (most >= 100 && most < RESTOCK_BELOW) console.log(`WARN ${f.key} is running low: under $${RESTOCK_BELOW.toLocaleString("en-US")}${fix}`);
}
const lens = await StressLens.connect(TESTNET);
const f0 = funds(TESTNET)[0];
const [setup, tape] = await Promise.all([lens.setup(f0.id), lens.tape(f0.id)]);
const same = agrees(setup, tape, 600, await lens.replay(f0.id, 600, { end: Number(tape.at(-1)!.timestamp), step: 900, points: 88 }));
ok(same, `stress replay in TypeScript = the contract's, all ${tape.length} points of ${f0.key} at 6x`);
for (const id of notesContracts(TESTNET)) {
  const n = await Notes.connect(TESTNET, undefined, id);
  const [v, owed] = await Promise.all([n.vault(), n.owedTotal()]);
  ok(v.assets >= v.locked, `${id === TESTNET.d.notes ? "writer vault" : "first writer vault"} solvent: holds ${fromUnits(v.assets)} USDC, locked ${fromUnits(v.locked)} for ${v.open_notes} open notes${owed ? `, and ${fromUnits(owed)} it owes to owners` : ""}`);
}
for (const [id, url, name, many] of [[d.trade, d.ticks, "Trade", PERP_MARKETS.length], [d.trade_v1, d.ticks_v1, "the first Trade", 6]] as const) {
  const trade = await Trade.connect(TESTNET, undefined, id);
  const [p, markets, keys] = await Promise.all([trade.pool(), trade.markets(), trade.keys()]);
  const holds = await tokenBalance(TESTNET, d.token_USDC, id);
  ok(holds >= p.usdc + p.stakes + p.waiting + p.owed && p.locked <= p.usdc, `${name} holds ${fromUnits(holds).toFixed(2)} USDC for its pool, every stake and every order; ${fromUnits(p.locked).toFixed(2)} of the pool's ${fromUnits(p.usdc).toFixed(2)} is locked for wins`);
  ok(markets.length === many, `it takes ${markets.map(({ market: m }) => `${m.ticker} ${m.max_leverage / 100}x`).join(", ")}`);
  const tick = await new Ticks(url).latest();
  // the contract says which bytes were signed and by which keys, so nothing here has to be believed
  const signed: string[] = [];
  for (const r of tick?.reports ?? []) {
    const bytes = await trade.h.read<Uint8Array>("message", { at: BigInt(tick!.at), prices: Object.keys(r.prices).sort().map((t) => [t, r.prices[t]]) });
    const by = keys.now.find((k) => k.name === r.by);
    if (by && Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(Buffer.from(by.key))).verify(Buffer.from(bytes), Buffer.from(r.sig, "hex"))) signed.push(r.by);
  }
  ok(signed.length === keys.now.length, tick ? `its newest tick is ${Math.round(Date.now() / 1000 - tick.at)} s old, signed by ${signed.join(", ") || "nobody the contract knows"}` : "no tick in the last 30 seconds: nothing opens, closes or is liquidated");
  if (!tick) continue;
  const open = markets.filter(({ market: m }) => priceIn(tick, m.ticker, m.tolerance_bps));
  ok(open.length >= markets.length * 0.8, `it has a price for ${open.length} of ${markets.length} markets`);
}
if (d.trade_pools) {
  const trade = await TradePools.connect(TESTNET), [desk, holds] = await Promise.all([trade.desk(), tokenBalance(TESTNET, d.token_USDC, d.trade_pools)]);
  const inside = desk.reduce((a, { pool: p }) => a + p.usdc + p.stakes + p.waiting, 0n), all = desk.reduce((a, { pool: p }) => a + p.usdc, 0n);
  ok(holds >= inside && desk.every(({ pool: p }) => p.locked <= p.usdc), `Trade with a pool for each market holds ${fromUnits(holds).toFixed(2)} USDC for its ${desk.length} pools (${fromUnits(all).toFixed(2)}), every stake and every order; no pool has more locked than it has`);
  ok(desk.length === PERP_MARKETS.length && desk.every(({ pool: p }) => p.usdc > 0n), `each of its ${desk.length} markets has a pool with money in it, the smallest ${fromUnits(desk.reduce((a, { pool: p }) => (p.usdc < a ? p.usdc : a), all)).toFixed(2)} USDC`);
}
if (fail) {
  console.log(`${fail} check(s) failed`);
  process.exit(1);
}
