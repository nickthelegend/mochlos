/**
 * Two new visitors on a page with a pool for each market (VITE_TRADE=pools). One puts test USDC into a market's pool, the other
 * goes long on that market, and the first one presses Hedge. Then both close. Real testnet transactions from wallets the page
 * makes; their keys stay in those browsers and go with them. The deposit stays in: it can't leave for an hour.
 *
 *   BASE, SHOTS (a folder), TICKER=NVDA, LEV=25
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://localhost:5260", SHOTS = process.env.SHOTS, ID = process.env.TICKER ?? "NVDA", LEV = process.env.LEV ?? "25";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, timeout: 30_000 });
const errors = [], txs = [];
let t = Date.now();
const lap = (what) => {
  console.log(`${((Date.now() - t) / 1000).toFixed(0).padStart(4)} s  ${what}`);
  t = Date.now();
};
const one = async () => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  return page;
};
const words = async (l) => (await l.innerText()).replace(/\s+/g, " ").trim();
const receipt = async (box, label) => {
  const href = await box.locator('a[href*="/tx/"]').first().getAttribute("href");
  txs.push({ label, hash: href.match(/[0-9a-f]{64}/)[0] });
  return txs.at(-1).hash;
};
/** The same screen on a desktop and on a phone. */
const picture = async (page, name) => {
  if (!SHOTS) return;
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
    await page.screenshot({ path: `${SHOTS}/${name}-${width}-whole.png`, fullPage: true });
  }
};

let failed;
try {
  const lp = await one();
  await lp.goto(`${BASE}/earn`, { waitUntil: "domcontentloaded" });
  await lp.locator("[data-pool-row]").first().waitFor({ timeout: 60_000 });
  await lp.locator(`[data-pool-row="${ID}"]`).or(lp.getByRole("button", { name: /^All \d+ pools/ })).first().click();
  if (!lp.url().endsWith(ID)) await lp.locator(`[data-pool-row="${ID}"]`).click();
  await lp.waitForURL(`**/earn/${ID}`);
  const act = lp.locator("[data-pool-act]:not([disabled])");
  await act.filter({ hasText: "Start with test money" }).click({ timeout: 30_000 });
  await act.filter({ hasText: /^Deposit$/ }).waitFor({ timeout: 150_000 });
  lap(`a wallet with test money, on the ${ID} pool`);
  await act.filter({ hasText: /^Deposit$/ }).click();
  const done = lp.locator("[data-pool] [role=status]");
  await done.waitFor({ timeout: 120_000 });
  lap(`${await words(done)}  ${await receipt(done, `page: 100 USDC into the ${ID} pool`)}`);
  await lp.getByRole("button", { name: "Hedge", exact: true }).click();
  const hedge = lp.locator("[data-hedge]");
  await lp.waitForFunction(() => document.querySelector("[data-hedge]")?.dataset.hedge, undefined, { timeout: 60_000 });
  // somebody else may be trading here already, so what counts is that this number grows
  const exposed = async () => Number((await words(hedge)).match(/\$([\d,.]+)/)[1].replaceAll(",", "")), was = await exposed();
  lap(`before the next trade: ${await words(hedge)}`);
  await picture(lp, "hedge-0-nothing");

  const trader = await one();
  await trader.goto(`${BASE}/trade/${ID}`, { waitUntil: "domcontentloaded" });
  await trader.locator("[data-act]", { hasText: "Start with test money" }).click({ timeout: 60_000 });
  const long = trader.locator("[data-act]:not([disabled])", { hasText: new RegExp(`^Long ${ID} `) });
  await long.waitFor({ timeout: 150_000 });
  await trader.locator("#tt-stake").fill("100");
  await trader.getByLabel("Leverage, a number").fill(LEV);
  await trader.getByLabel("Leverage, a number").press("Enter");
  await long.filter({ hasText: `${LEV}x` }).waitFor({ timeout: 30_000 });
  const said = await words(long);
  await long.click({ timeout: 60_000 });
  await trader.locator("[data-pnl]").first().waitFor({ timeout: 90_000 });
  lap(`somebody else: ${said} with 100 USDC, open`);

  const go = lp.locator("[data-hedge-act]:not([disabled])", { hasText: "Hedge: " });
  // the page reads the pool every 20 seconds
  for (let i = 0; (await exposed()) < was + 1; i++) {
    if (i > 45) throw new Error("the page never saw the trade against the pool");
    await lp.waitForTimeout(1_000);
  }
  await go.waitFor({ timeout: 90_000 });
  lap(`the first one: ${await words(hedge)}`);
  await picture(lp, "hedge-1-open");
  await go.click();
  await lp.locator("[data-hedge-act]", { hasText: /^Hedged$/ }).waitFor({ timeout: 90_000 });
  const sent = hedge.locator("[role=status]");
  lap(`${await words(hedge)}  ${await receipt(sent, `page: the hedge on ${ID}`)}`);
  await lp.waitForFunction(() => /\$0\.00/.test(document.querySelector("[data-hedge]")?.textContent ?? ""), undefined, { timeout: 30_000 });
  await picture(lp, "hedge-2-done");
  // and the list of pools in a second tab, while both trades are open
  const list = await lp.context().newPage(), row = list.locator(`[data-pool-row="${ID}"]`);
  await list.setViewportSize({ width: 1440, height: 900 });
  await list.goto(`${BASE}/earn`, { waitUntil: "domcontentloaded" });
  await row.filter({ hasText: "%" }).waitFor({ timeout: 60_000 });
  lap(`the list: ${await words(row)}`);
  await picture(list, "earn");
  await list.close();

  await trader.locator('[data-close="100"]:not([disabled])').click({ timeout: 60_000 });
  const end = trader.locator("[data-ended]");
  await end.locator('a[href*="/tx/"]').waitFor({ timeout: 90_000 });
  lap(`the trader closed: ${await words(end)}  ${await receipt(end, `page: the ${ID} long closed`)}`);
  // what is left is the hedge, so the same button now closes it
  const shut = lp.locator("[data-hedge-act]:not([disabled])", { hasText: /^Close / });
  await shut.waitFor({ timeout: 60_000 });
  lap(`the first one: ${await words(hedge)}`);
  await picture(lp, "hedge-3-close");
  await shut.click();
  await lp.locator("[data-hedge-act]", { hasText: "Nothing to hedge" }).waitFor({ timeout: 90_000 });
  lap(`closed: ${await words(hedge)}  ${await receipt(hedge.locator("[role=status]"), "page: the hedge closed")}`);

  await lp.getByRole("button", { name: "Withdraw", exact: true }).click();
  lap(`withdraw: ${await words(lp.locator("[data-pool-act]"))}`);
  await picture(lp, "withdraw");
  if (errors.length) throw new Error(`page errors: ${errors.join("; ")}`);
} catch (e) {
  failed = e.message.split("\n")[0];
  console.log(`FAIL ${failed}`);
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) if (SHOTS) await p.screenshot({ path: `${SHOTS}/failed-${i}.png` }).catch(() => {});
}
await browser.close();
console.log(JSON.stringify(txs));
process.exit(failed ? 1 : 0);
