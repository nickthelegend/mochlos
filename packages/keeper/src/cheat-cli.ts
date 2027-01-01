// What /checks does, in a terminal: seven attempts on the live Trade contract from an account made for this, each a real testnet
// transaction, and what the contract answered. No keys of ours, nothing to set up:
//   pnpm check:trades             all seven; pnpm check:trades old forged: only those
//   pnpm check:trades --target    opens a small 2x long for others to go for, from an account whose key is kept nowhere
// It ends with an error when an attempt went through, or couldn't be made.
import { Keypair } from "@stellar/stellar-sdk";
import { buyUsdc, Cheater, CHEATS, friendbot, keypairSigner, TESTNET, Ticks, Trade, TradeState, txUrl, type Cheat } from "@mochlos/sdk";

const args = process.argv.slice(2);

async function target() {
  const kp = Keypair.random(), signer = keypairSigner(kp, TESTNET.passphrase);
  await friendbot(TESTNET, kp.publicKey());
  await buyUsdc(TESTNET, signer, "300");
  const t = await Trade.connect(TESTNET, signer);
  const { result: id, txHash } = await t.open(kp.publicKey(), { ticker: "SPY", long: true, stake: 200_000_000n, leverage: 200 });
  console.log(`#${id}: 20 USDC long SPY at 2x, asked for in ${txUrl(TESTNET, txHash)}`);
  // our keeper fills it at the next price, or anybody else's
  for (let i = 0; i < 30; i++) {
    const p = await t.position(id);
    if (p.state !== TradeState.Waiting) return console.log(p.state === TradeState.Open ? `open at $${(Number(p.entry) / 1e14).toFixed(2)}` : `it didn't open: state ${p.state}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  console.log("Nobody has filled it yet.");
}

async function attempts(which: Cheat[]) {
  const me = await Cheater.start(TESTNET, new Ticks(TESTNET.d.ticks));
  console.log(`A stranger's account: ${me.address}\n`);
  let bad = 0;
  for (const cheat of which) {
    try {
      const a = await me.attempt(cheat);
      if (!a.refused || a.untouched === false) bad++;
      const on = a.target ? ` on #${a.target.id}, ${a.target.ticker} ${a.target.long ? "long" : "short"}` : "";
      const why = a.why ? `${a.why.name}${a.why.code ? ` #${a.why.code}` : ""}. ${a.why.says}` : "testnet doesn't say why";
      console.log(`${cheat.padEnd(9)} ${a.call}${on}: ${a.refused ? `refused, ${why}` : "IT WENT THROUGH"}`);
      console.log(`${" ".repeat(10)}${txUrl(TESTNET, a.hash)}`);
    } catch (e) {
      bad++;
      console.log(`${cheat.padEnd(9)} couldn't be tried: ${(e as Error).message}`);
    }
  }
  console.log(bad ? `\n${bad} of ${which.length} need a look` : `\nall ${which.length} refused`);
  process.exitCode = bad ? 1 : 0;
}

const asked = args.filter((a): a is Cheat => (CHEATS as readonly string[]).includes(a));
if (args.includes("--target")) await target();
else if (args.length && asked.length !== args.length) {
  console.error(`Known attempts: ${CHEATS.join(", ")}`);
  process.exitCode = 2;
} else await attempts(asked.length ? asked : [...CHEATS]);
