// Read-only checks against the live testnet deployment. No keys needed.
import { adapterOf, agrees, ContractHandle, Fund, funds, fromUnits, Notes, poolOf, price, Reflector, RESTOCK_BELOW, StressLens, TESTNET, tradeRoom } from "@mochlos/sdk";

let fail = 0;
const ok = (cond: boolean, msg: string) => {
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
  if (!cond) fail++;
};

const d = TESTNET.d;
for (const version of [2, 1] as const) {
  const id = poolOf(TESTNET, { version });
  const pool = await ContractHandle.connect(TESTNET, id, {});
  const cfg = await pool.read<{ status: number; oracle: string }>("get_config");
  ok(cfg.status === 0, `Blend pool ${id} is active (status ${cfg.status})`);
  ok(cfg.oracle === adapterOf(TESTNET, { version }), `its oracle is the Reflector adapter ${cfg.oracle}`);
}

const adapter = await ContractHandle.connect(TESTNET, d.v2_adapter, {});
for (const [id, token] of [["XLM", d.token_XLM], ["BTC", d.token_BTC], ["ETH", d.token_ETH], ["GOLD", d.token_GOLD]] as const) {
  const [mine, theirs] = await Promise.all([
    adapter.read<{ price: bigint }>("lastprice", { asset: { tag: "Stellar", values: [token] } }),
    (await Reflector.of(TESTNET, id)).last(),
  ]);
  ok(theirs !== null && BigInt(mine.price) === theirs.price, `adapter ${id} price = Reflector's ($${theirs ? price(theirs.price).toPrecision(6) : "?"})`);
}

for (const info of funds(TESTNET)) {
  const s = await (await Fund.connect(TESTNET, info)).snapshot();
  ok(s.nav >= 0n, `${info.key} ${info.id}: NAV $${fromUnits(s.nav).toFixed(2)}, leverage ${fromUnits(s.leverage).toFixed(3)}x, price fresh=${s.fresh}`);
}
// the app offers $25, $100 and $500 with one tap
for (const f of funds(TESTNET).filter((x) => x.version === 2)) {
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
const v = await (await Notes.connect(TESTNET)).vault();
ok(v.assets >= v.locked, `writer vault solvent: holds ${fromUnits(v.assets)} USDC, locked ${fromUnits(v.locked)} for ${v.open_notes} open notes`);
if (fail) {
  console.log(`${fail} check(s) failed`);
  process.exit(1);
}
