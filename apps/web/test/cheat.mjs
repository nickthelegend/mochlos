/**
 * /cheat as a visitor finds it: the one button pressed seven times on a desktop, then on a phone, then with our price server
 * out of reach, where the page has to say so and may not say "Refused". Every hash it shows is looked up on Horizon, which
 * must know it as a failed transaction of the account made in that tab.
 *
 *   pnpm start            in one terminal
 *   pnpm test:cheat       in another; needs Google Chrome. BASE, SHOTS (a folder)
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://localhost:5260";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const EXPECTED = ["NotFresh #15", "NoPrice #19", "Crypto, InvalidInput", "Crypto, InvalidInput", "NotReached #20", "Auth, InvalidAction", "BadLeverage #4"];

const browser = await chromium.launch({ channel: "chrome", headless: true, timeout: 30_000 });
const errors = [];
const visitor = async (width, height) => {
  const p = await (await browser.newContext({ viewport: { width, height } })).newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  return p;
};
const button = (p, text) => p.locator(".cheat-say > .btn:not([disabled])", { hasText: text });
const picture = async (p, name) => SHOTS && (await p.screenshot({ path: `${SHOTS}/cheat-${name}.png` }));
const onHorizon = async (hash) => {
  for (let i = 0; i < 10; i++) {
    const r = await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}`);
    if (r.ok) return r.json();
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  throw new Error(`Horizon doesn't know ${hash}`);
};

async function walk(p, name, times) {
  await p.goto(`${BASE}/cheat`, { waitUntil: "load" });
  await p.getByRole("radio", { name: "Say the price split" }).waitFor();
  if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("The attempts overflow.");
  await p.locator(".lev-tag.is-blue").waitFor({ timeout: 60_000 });
  await p.waitForTimeout(800);
  await picture(p, `${name}-0`);
  const from = new Set();
  for (let i = 0; i < times; i++) {
    const t = Date.now();
    await button(p, i ? "Try the next" : "Try it").click();
    if (i === 1) await p.waitForTimeout(700).then(() => picture(p, `${name}-busy`));
    const said = p.locator(".cheat-why .num");
    await button(p, i === EXPECTED.length - 1 ? "Start again" : "Try the next").waitFor({ timeout: 90_000 });
    const word = await p.locator(".cheat-word").last().innerText(), code = await said.innerText();
    if (word !== "Refused." || code !== EXPECTED[i]) throw new Error(`press ${i + 1}: "${word}" ${code}, expected ${EXPECTED[i]}`);
    const hash = (await p.locator(".cheat-ways li.on .tx-link").getAttribute("href")).match(/[0-9a-f]{64}/)[0];
    const tx = await onHorizon(hash);
    if (tx.successful) throw new Error(`${hash} went through`);
    from.add(tx.source_account);
    console.log(`${((Date.now() - t) / 1000).toFixed(0).padStart(4)} s  ${name} ${code}: "${(await p.locator(".cheat-why b").innerText()).replace(/\s+/g, " ")}" ${hash}`);
    await p.waitForTimeout(700);
    await picture(p, `${name}-${i + 1}`);
  }
  if (from.size !== 1) throw new Error(`expected one account for the visit, saw ${from.size}`);
}

let failed;
try {
  await walk(await visitor(1440, 900), "1440", EXPECTED.length);
  await walk(await visitor(390, 844), "390", 4);

  const p = await visitor(1440, 900);
  await p.route("**/api/ticks/**", (r) => r.abort());
  await p.goto(`${BASE}/cheat`, { waitUntil: "load" });
  await button(p, "Try it").click();
  await p.locator(".cheat-say .error-line").waitFor({ timeout: 90_000 });
  if (await p.locator(".cheat-word", { hasText: "Refused" }).count()) throw new Error("it said Refused without a transaction");
  const said = await p.locator(".cheat-say .error-line").innerText();
  if (!said.startsWith("No signed prices")) throw new Error(`without prices it said "${said}"`);
  console.log(`      without prices: "${said}"`);
  await picture(p, "1440-no-prices");
} catch (e) {
  failed = e;
}
await browser.close();
if (errors.length) console.log("page errors:", errors);
if (failed || errors.length) {
  console.error(failed ?? "page errors");
  process.exit(1);
}
console.log("every press was refused, in a ledger");
