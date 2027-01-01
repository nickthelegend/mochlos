/** pnpm start, then pnpm test:prices. Real feed and tick, with outside requests blocked.
 * The last case alters one signed price in the browser to check the failure display.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { PERP_MARKETS } from "@mochlos/sdk";

const MARKETS = PERP_MARKETS.length;

const recorded = JSON.parse(readFileSync(new URL("../../../docs/prices.json", import.meta.url), "utf8")).summary;
const week = Object.fromEntries(["SPY", "QQQ", "NVDA", "AAPL", "TSLA", "GLD"].map(t => [t, recorded[t]]));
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
  const priced = trade.locator("[data-price]:visible").first(), none = trade.getByText("No price", { exact: true }).first();
  await priced.waitFor();
  for (const step of ["1m", "5m"]) {
    await trade.getByRole("radio", { name: step, exact: true }).click();
    await trade.locator("canvas").first().waitFor();
  }
  await trade.context().setOffline(true);
  await trade.evaluate(() => window.cutStreams());
  await none.waitFor({ timeout: 33_000 });
  await trade.waitForFunction(() => !document.title.includes("$"));
  await trade.context().setOffline(false);
  await priced.waitFor({ timeout: 40_000 });
  await trade.route("**/ticks/**", route => route.abort());
  await trade.reload({ waitUntil: "domcontentloaded" });
  await none.waitFor({ timeout: 10_000 });
  await trade.close();

  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/ticks/outside/*", route => route.abort());
    await page.goto(`${base}/trade/SPY`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-price]:visible").first().waitFor({ timeout: 40_000 });
    if (width === 1440) {
      await page.getByRole("button", { name: "What 20x means" }).click();
      const help = page.getByRole("dialog");
      await help.getByText("1 liquidated", { exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("radio", { name: "Limit" }).click();
      await page.locator("#tt-limit").fill("9999");
      await page.getByText(/Already reached: fills at the next price/).waitFor();
    }
    await page.goto(`${base}/prices`, { waitUntil: "domcontentloaded" });
    const rows = page.locator(".price-check tbody tr");
    await rows.first().waitFor();
    assert.equal(await page.locator('footer a[href="/prices"]').count(), 1);
    assert.equal(await page.locator('nav a[href="/prices"]').count(), 0);
    assert.equal(await page.locator('.price-check a[href$="/docs/PRICES.md"]').count(), 1);
    assert.equal(await page.getByRole("link", { name: "pnpm check:prices" }).count(), 1);
    // The recorded week: open by itself while the exchange is closed, and always one tap away.
    await page.getByRole("tab", { name: "Past week" }).click();
    assert.deepEqual(await rows.locator("th").allTextContents(), Object.keys(week));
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
      const gaps = await rows.locator("td:last-child").allTextContents();
      assert.equal(gaps.length, MARKETS);
      assert.ok(gaps.every((g) => g === "No comparison"));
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
    assert.ok((await rows.locator("td:first-of-type").allTextContents()).every((p) => p === "–"));
    assert.deepEqual(errors, []);
    console.log(`${width}px: ${MARKETS} markets, both sources, blocked quotes and a changed tick checked.`);
    await page.close();
  }
} finally {
  await browser.close();
}
