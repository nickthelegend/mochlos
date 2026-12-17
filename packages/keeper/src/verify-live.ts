// Read-only checks against the live testnet deployment. No keys needed.
import { ContractHandle, Fund, funds, fromUnits, Notes, price, Reflector, TESTNET } from "@mochlos/sdk";

let fail = 0;
const ok = (cond: boolean, msg: string) => {
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
  if (!cond) fail++;
};

const d = TESTNET.d;
const pool = await ContractHandle.connect(TESTNET, d.pool, {});
const cfg = await pool.read<{ status: number; oracle: string }>("get_config");
ok(cfg.status === 0, `Blend pool ${d.pool} is active (status ${cfg.status})`);
ok(cfg.oracle === d.oracleAdapter, `pool oracle is the Reflector adapter ${d.oracleAdapter}`);

const adapter = await ContractHandle.connect(TESTNET, d.oracleAdapter, {});
const xlmViaPool = await adapter.read<{ price: bigint }>("lastprice", { asset: { tag: "Stellar", values: [d.token_XLM] } });
const xlm = await (await Reflector.xlm(TESTNET)).last();
ok(xlm !== null && BigInt(xlmViaPool.price) === xlm.price, `adapter XLM price = Reflector XLM price ($${xlm ? price(xlm.price).toFixed(5) : "?"})`);
const gold = await (await Reflector.gold(TESTNET)).last();
const goldViaPool = await adapter.read<{ price: bigint }>("lastprice", { asset: { tag: "Stellar", values: [d.token_GOLD] } });
ok(gold !== null && BigInt(goldViaPool.price) === gold.price, `adapter GOLD price = Reflector XAU price ($${gold ? price(gold.price).toFixed(2) : "?"})`);

for (const info of funds(TESTNET)) {
  const s = await (await Fund.connect(TESTNET, info)).snapshot();
  ok(s.nav >= 0n, `${info.key} ${info.id}: NAV $${fromUnits(s.nav).toFixed(2)}, leverage ${fromUnits(s.leverage).toFixed(3)}x, price fresh=${s.fresh}`);
}
const v = await (await Notes.connect(TESTNET)).vault();
ok(v.assets >= v.locked, `writer vault solvent: holds ${fromUnits(v.assets)} USDC, locked ${fromUnits(v.locked)} for ${v.open_notes} open notes`);
if (fail) {
  console.log(`${fail} check(s) failed`);
  process.exit(1);
}
