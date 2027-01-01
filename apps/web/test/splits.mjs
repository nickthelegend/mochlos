/** Display test for the two share-count states. No wallet, trades or chain assertions.
 * pnpm start, then pnpm test:splits. Use a real tick for the continuous price and vary the display metadata.
 */
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const width of [390, 1440]) {
    for (const paused of [false, true]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      await page.route("**/ticks/stream", route => route.abort());
      await page.route("**/ticks/latest", async route => {
        const response = await route.fetch();
        const tick = await response.json();
        tick.shares = { SPY: { factor: 10, pausedSince: paused ? tick.at : undefined } };
        if (paused) tick.reports = [];
        await route.fulfill({ response, json: tick });
      });
      await page.goto(`${process.env.BASE ?? "http://localhost:5260"}/trade/SPY`, { waitUntil: "domcontentloaded" });
      const box = page.locator(paused ? "[data-paused]:visible" : "[data-scaled]:visible").first();
      await box.waitFor({ timeout: 40000 });
      const text = `${await box.innerText()} ${(await box.getAttribute("title")) ?? ""}`;
      if (paused) {
        if (!text.includes("Paused: share count changed") || !text.includes("UTC")) throw new Error(text);
      } else {
        const [continuous, share] = [await box.getAttribute("data-price"), await box.getAttribute("data-scaled")].map(Number);
        if (!text.includes("a share") || !(Math.abs(continuous - share * 10) < 0.06)) throw new Error(text);
      }
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error(`Overflow at ${width}px.`);
      console.log(width, text);
      await page.close();
    }
  }
} finally {
  await browser.close();
}
