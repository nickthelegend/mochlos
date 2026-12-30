/** pnpm start, then pnpm test:prices. Real feed and tick, with outside requests blocked.
 * The last case alters one signed price in the browser to check the failure display.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const recorded = JSON.parse(readFileSync(new URL("../../../docs/prices.json", import.meta.url), "utf8")).summary;
const week = Object.fromEntries(["SPY", "QQQ", "GLD", "NVDA", "AAPL", "TSLA"].map(t => [t, recorded[t]]));
const base = process.env.BASE ?? "http://localhost:5260";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  // Cut an already open stream AND the polling fallback. Neither a chart nor Gate can enable a trade.
  const trade = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await trade.addInitScript(() => {
    const streams = new Set();
    window.EventSource = class extends EventSource {
      constructor(...args) { super(...args); streams.add(this); }
    };
    window.cutStreams = () => { for (const stream of streams) stream.close(); };
  });
  // Simulate an older server without history. The live tick must still draw both short intervals.
  await trade.route("**/ticks/history**", route => route.abort());
  const stream = trade.waitForResponse(r => r.url().endsWith("/ticks/stream") && r.ok(), { timeout: 40_000 });
  await trade.goto(`${base}/trade/SPY`, { waitUntil: "domcontentloaded" });
  await stream;
  await trade.locator(".trade-price strong", { hasText: "$" }).waitFor();
  for (const step of ["1m", "5m"]) {
    await trade.getByRole("tab", { name: step, exact: true }).click();
    await trade.getByRole("tab", { name: `${step} · Ours` }).waitFor();
    await trade.locator(".tchart-wait").waitFor({ state: "hidden" });
  }
  await trade.context().setOffline(true);
  await trade.evaluate(() => window.cutStreams());
  await trade.locator(".trade-price", { hasText: "No price now" }).waitFor({ timeout: 33_000 });
  await trade.waitForFunction(() => !document.title.includes("$"));
  await trade.context().setOffline(false);
  await trade.locator(".trade-price strong", { hasText: "$" }).waitFor({ timeout: 40_000 });
  await trade.route("**/ticks/**", route => route.abort());
  await trade.reload({ waitUntil: "domcontentloaded" });
  await trade.locator(".trade-price", { hasText: "No price now" }).waitFor({ timeout: 10_000 });
  await trade.close();

  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/ticks/outside/*", route => route.abort());
    await page.goto(`${base}/trade/SPY`, { waitUntil: "domcontentloaded" });
    if (width === 1440) {
      await page.locator(".trade-price strong", { hasText: "$" }).waitFor();
      await page.locator(".tt-risk button").click();
      const help = page.locator(".trade-what");
      await help.getByText(/liquidated once/).waitFor();
      assert.doesNotMatch(await help.innerText(), /\b1 times\b/);
      await page.keyboard.press("Escape");
      await page.locator(".tt-more summary").click();
      await page.locator("#tt-limit").fill("9999");
      await page.locator(".tt-why[role=status]", { hasText: /immediately near \$/ }).waitFor();
      const [entry, line] = await page.evaluate(() => [".tt-why[role=status]", ".tt-rows .is-liq"]
        .map(s => Number(document.querySelector(s).textContent.replace(/,/g, "").match(/\$([\d]+\.\d{2})/)[1])));
      assert.ok(Math.abs(line - entry * 0.956) < 0.02, "The 20× line follows the displayed entry");
    }
    await page.locator('.trade-src a[href="/prices"]').click();
    const rows = page.locator(".price-check tbody tr");
    await rows.first().waitFor();
    assert.deepEqual(await rows.locator("th").allTextContents(), ["SPY", "QQQ", "GLD", "NVDA", "AAPL", "TSLA"]);
    assert.equal(await page.locator('footer a[href="/prices"]').count(), 1);
    assert.equal(await page.locator('nav a[href="/prices"]').count(), 0);
    assert.equal(await page.locator('.price-check a[href$="/docs/PRICES.md"]').count(), 1);
    assert.equal(await page.getByRole("link", { name: "pnpm check:prices" }).count(), 1);
    // The recorded week: open by itself while the exchange is closed, and always one tap away.
    await page.getByRole("tab", { name: "Past week" }).click();
    const checks = page.getByRole("columnheader", { name: "Checks" });
    assert.ok(await checks.evaluate(e => {
      const range = document.createRange();
      range.selectNodeContents(e);
      return range.getClientRects().length === 1 && e.scrollWidth <= e.clientWidth + 1;
    }), "The comparison count heading fits on one line");
    assert.deepEqual(await rows.locator("td:last-child").allTextContents(), Object.values(week).map(w => `${w.worst.gap.toFixed(3)}%`));
    assert.equal(await rows.locator('td:last-child a[href*="/testnet/tx/"]').count(), 6);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/prices-${width}.png` });
    for (const label of ["Trade tick", "Stock feed"]) {
      await page.getByRole("tab", { name: label }).click();
      await rows.locator("td:first-of-type").filter({ hasText: "$" }).first().waitFor({ timeout: 40_000 });
      assert.deepEqual(await rows.locator("td:last-child").allTextContents(), Array(6).fill("No comparison"));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth ||
        [...document.querySelectorAll(".price-check .compare-scroll, .price-check td")].some(e => e.scrollWidth > e.clientWidth + 1)), false);
    }
    await page.route("**/ticks/stream", route => route.abort());
    await page.route("**/ticks/latest", async route => {
      const response = await route.fetch();
      const tick = await response.json();
      const report = tick.reports.find(r => r.prices.SPY);
      report.prices.SPY = String(BigInt(report.prices.SPY) + 1n);
      await route.fulfill({ response, json: tick });
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("tab", { name: "Trade tick" }).click();
    await page.getByText("Tick signatures failed verification.").waitFor({ timeout: 40_000 });
    assert.deepEqual(await rows.locator("td:first-of-type").allTextContents(), Array(6).fill("–"));
    assert.deepEqual(errors, []);
    console.log(`${width}px: six markets, both sources, blocked quotes and a changed tick checked.`);
    await page.close();
  }
} finally {
  await browser.close();
}
