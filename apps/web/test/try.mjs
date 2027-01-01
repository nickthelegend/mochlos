/**
 * Two new visitors, each with a fresh browser. One presses the landing's button and holds the fund, with no other press. The
 * other walks the four steps of /try, one button at a time. Real testnet transactions from wallets the page makes; their keys
 * stay in those browsers and go with them.
 *
 *   pnpm start          in one terminal
 *   pnpm test:try       in another; needs Google Chrome. BASE, SHOTS (a folder)
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://localhost:5260";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true, timeout: 30_000 });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const txs = [];
let t = Date.now();
const lap = (what) => {
  console.log(`${((Date.now() - t) / 1000).toFixed(0).padStart(4)} s  ${what}`);
  t = Date.now();
};
const hash = async (link) => (await link.getAttribute("href")).match(/[0-9a-f]{64}/)[0];
const button = (text) => page.locator(".try-say .btn-primary:not([disabled])", { hasText: text });
const picture = async (name) => SHOTS && (await page.screenshot({ path: `${SHOTS}/try-${name}.png` }));

let failed;
try {
  const one = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const first = await one.newPage();
  first.on("pageerror", (e) => errors.push(e.message));
  await first.goto(BASE, { waitUntil: "domcontentloaded" });
  // the landing's first button, test money, 10 USDC long at 20 times, and out again
  await first.getByRole("link", { name: "Start trading" }).click({ timeout: 20_000 });
  await first.waitForURL("**/trade/SPY");
  await first.locator("[data-act]", { hasText: "Start with test money" }).click({ timeout: 30_000 });
  const act = first.locator("[data-act]:not([disabled])", { hasText: /^Long SPY 20x/ });
  await act.waitFor({ timeout: 120_000 });
  await first.locator("#tt-stake").fill("10");
  await act.click({ timeout: 30_000 });
  await first.locator("[data-pnl]").first().waitFor({ timeout: 90_000 });
  lap("0. from the landing: test money, 10 USDC on SPY, long at 20 times");
  await first.locator('[data-close="100"]:not([disabled])').click({ timeout: 60_000 });
  const end = first.locator("[data-ended]");
  const receipt = end.locator('a[href*="/tx/"]');
  await receipt.waitFor({ timeout: 90_000 });
  txs.push({ label: "from the landing: SPY long at 20 times, 10 USDC, closed", hash: await hash(receipt) });
  lap(`0. closed: ${(await end.innerText()).replace(/\s+/g, " ")}  ${txs[0].hash}`);
  if (SHOTS) await first.screenshot({ path: `${SHOTS}/try-0-landing.png` });
  await one.close();

  await page.goto(`${BASE}/try`, { waitUntil: "domcontentloaded" });
  await button("Make it").click({ timeout: 20_000 });
  await page.locator(".try-result", { hasText: "test USDC" }).waitFor({ timeout: 120_000 });
  lap(`1. a wallet with ${await page.locator(".try-result").innerText()}`);
  await picture("1-wallet");

  await button("Next").click();
  await page.locator(".kbot-fee", { hasText: "XLM" }).waitFor({ timeout: 30_000 });
  const fee = await page.locator(".kbot-fee").first().innerText();
  await button("Pay").click();
  const bought = page.locator('.try-result a[href*="/tx/"]');
  await bought.waitFor({ timeout: 120_000 });
  const what = (await page.locator("h1").innerText()).replace(/\.$/, "");
  txs.push({ label: `guided path: ${what} for 25 USDC`, hash: await hash(bought) });
  lap(`2. ${what}: ${(await page.locator(".try-result").innerText()).replace(/\s+/g, " ")}. ${fee}  ${txs[1].hash}`);
  await picture("2-buy");

  await button("Next").click();
  const slider = page.locator('.stress input[type="range"]:not([disabled])');
  await slider.waitFor({ timeout: 30_000 });
  await slider.fill("12");
  await page.locator(".stress svg[role=img]").first().waitFor();
  await page.waitForTimeout(1500); // the numbers count up
  lap("3. the day replayed at 12 times its real moves");
  await picture("3-stress");

  await button("Next").click();
  await button("Level them all").click({ timeout: 30_000 });
  // it levels what has drifted, or says that nothing has
  await page.locator(".kbot-status", { hasText: /Looks again in/ }).waitFor({ timeout: 180_000 });
  for (const run of await page.locator(".runs .run.is-done").all()) {
    const h = await hash(run.locator('a[href*="/tx/"]'));
    const text = (await run.innerText()).replace(/\s+/g, " ").replace(/ receipt$/, "").replace(/ \+([\d.]+)$/, ", paid $1 USDC");
    txs.push({ label: `guided path: ${text}`, hash: h });
    console.log(`        ${text}  ${h}`);
  }
  const wrong = await page.locator(".runs .run.is-error").allInnerTexts();
  if (wrong.length) throw new Error(`the keeper failed: ${wrong.join("; ")}`);
  lap(`4. ${txs.length > 2 ? `levelled ${txs.length - 2}, earned ${await page.locator(".kbot-total strong").innerText()}` : "no fund had drifted, so there was nothing to level"}`);
  await picture("4-level");

  // the page is loaded again: the same wallet is there, and what it bought is still ticked
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".try-rail li.done", { hasText: "Buy" }).waitFor({ timeout: 30_000 });
  lap("5. after a reload the wallet and the buy are still ticked");
  if (errors.length) throw new Error(`page errors: ${errors.join("; ")}`);
} catch (e) {
  failed = e.message.split("\n")[0];
  console.log(`FAIL ${failed}`);
  await picture("failed");
}
await browser.close();
console.log(JSON.stringify(txs));
process.exit(failed ? 1 : 0);
