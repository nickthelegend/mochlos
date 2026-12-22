// Read-only checks against the live testnet deployment. No keys needed.
import { adapterOf, agrees, ContractHandle, DESK_ERRORS, Fund, funds, fromUnits, Notes, poolOf, price, Reflector, StressLens, TESTNET, toUnits } from "@mochlos/sdk";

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
// a buy takes its exposure out of the desk: the asset for a long fund, USDC for a short one
const desk = await ContractHandle.connect(TESTNET, d.v2_desk, DESK_ERRORS);
const short: string[] = [];
for (const f of funds(TESTNET).filter((x) => x.version === 2)) {
  const need = toUnits(100 * Math.abs(f.target));
  const token = f.long ? d[`token_${f.assetId}`] : d.token_USDC;
  const out = f.long ? await desk.read<bigint>("quote", { token_in: d.token_USDC, token_out: token, amount_in: need }) : need;
  if (out > (await desk.read<bigint>("reserve", { token }))) short.push(f.key);
}
ok(!short.length, short.length ? `the swap desk can't fill a $100 buy of ${short.join(", ")}: run pnpm restock:desk --send 4` : "the swap desk can fill a $100 buy of each of the six funds");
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
