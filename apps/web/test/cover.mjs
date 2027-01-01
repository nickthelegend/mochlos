/**
 * Shares covered with a short, as a visitor does it: from the trading page's Cover tab, with a test wallet, a real testnet order for $1,000 of SPY,
 * and the position closed again. What the table said is checked against what the contract took. Then the same screen on a phone, and
 * the note beside the price on a weekend, a weekday night and in the exchange's own hours.
 *
 *   pnpm start          in one terminal
 *   pnpm test:cover     in another; needs Google Chrome. BASE, SHOTS (a folder)
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://localhost:5260";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true, timeout: 30_000 });
const errors = [];
const visitor = async (width, height, at) => {
  const p = await (await browser.newContext({ viewport: { width, height } })).newPage();
  // Move the exchange calendar for the hours note, leaving the age of real signed ticks intact.
  if (at) await p.addInitScript(instant => {
    const offset = Date.parse(instant) - Date.now();
    const format = Intl.DateTimeFormat.prototype.formatToParts;
    Intl.DateTimeFormat.prototype.formatToParts = function (value) {
      const ny = this.resolvedOptions().timeZone === "America/New_York";
      return format.call(this, ny && typeof value === "number" ? value + offset : value);
    };
  }, at);
  p.on("pageerror", (e) => errors.push(e.message));
  return p;
};
const picture = async (p, name) => SHOTS && (await new Promise((go) => setTimeout(go, 900)), await p.screenshot({ path: `${SHOTS}/cover-${name}.png` }));
const ok = (is, what) => {
  if (!is) throw new Error(`not so: ${what}`);
  console.log(`ok   ${what}`);
};
const dollars = (s) => Number(s.replace("−", "-").replace(/[^\d.-]/g, ""));
const table = async (p) => {
  await p.waitForFunction(() => [...document.querySelectorAll("table tbody tr")].filter((r) => /^[−+]\d+%/.test(r.textContent) && r.children.length === 4).length === 3, undefined, { timeout: 40_000 });
  return p.locator("table:has(th:text-is('After a day')) tbody tr").evaluateAll((rows) => rows.map((r) => [...r.children].map((c) => c.textContent)));
};
const past = (p) => p.locator("dl", { hasText: "Worst 30 days" }).innerText();
const ledger = async (hash) => {
  for (let i = 0; i < 10; i++) {
    const r = await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}`);
    if (r.ok) return (await r.json()).successful;
    await new Promise((go) => setTimeout(go, 1500));
  }
  throw new Error(`Horizon doesn't know ${hash}`);
};
const hashOf = async (link) => (await link.getAttribute("href", { timeout: 60_000 })).match(/[0-9a-f]{64}/)[0];

let failed;
try {
  const p = await visitor(1440, 900);
  await p.goto(`${BASE}/trade/SPY`, { waitUntil: "domcontentloaded" });
  await p.getByRole("tab", { name: "Cover" }).click({ timeout: 30_000 });
  const rows = await table(p);
  const year = await past(p);
  ok(year.includes("92.31") && year.includes("2x"), `SPY worst 30 days from the replay: ${year.replace(/\s+/g, " ")}`);
  await picture(p, "1440-0");
  // shares and cover are shown in whole dollars, both together to the cent
  for (const [move, shares, cover, both] of rows) ok(Math.abs(dollars(shares) + dollars(cover) - dollars(both)) < 1.01, `${move}: shares ${shares}, cover ${cover}, both ${both}`);
  ok(rows.map((r) => r[0]).join() === "−10%,−5%,+10%" && dollars(rows[0][1]) === -100 && dollars(rows[1][1]) === -50, "a fall of 10% and 5% of $1,000");
  ok(rows.every((r) => dollars(r[3]) < 0 && dollars(r[3]) > -4), "together only the costs are left, up or down");
  await p.locator("[data-act]", { hasText: "Start with test money" }).click();
  const press = p.locator("[data-act]:not([disabled])", { hasText: /^Cover/ });
  await press.waitFor({ timeout: 120_000 });
  await picture(p, "1440-1");
  await press.click();
  await p.locator("[data-pnl]").first().waitFor({ timeout: 90_000 });
  const panel = p.getByRole("region", { name: "Position", exact: true });
  const opened = await hashOf(panel.locator('a[href*="/tx/"]').first());
  ok((await ledger(opened)) === true, `one press opened it: ${opened}`);
  ok(/Short\s*2x/.test(await p.locator("[data-position]").first().innerText()), "a short at 2x");
  await picture(p, "1440-2");
  await p.locator('[data-close="100"]').click();
  const end = p.locator("[data-ended]");
  const closed = await hashOf(end.locator('a[href*="/tx/"]').first());
  ok((await ledger(closed)) === true, `and closed again: ${(await end.innerText()).replace(/\s+/g, " ")} ${closed}`);

  const q = await visitor(390, 844);
  await q.goto(`${BASE}/cover/NVDA`, { waitUntil: "domcontentloaded" });
  await table(q);
  ok((await past(q)).includes("−$37.00"), "NVDA covered worst month, at 2x");
  ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
  await picture(q, "390-0");
  const small = q.locator("[data-act]:visible");
  const box = await small.boundingBox();
  ok(box.y > 0 && box.y + box.height <= 844, "on a phone the button is on the first screen");

  const times = [
    ["weekend", "2027-01-02T15:00:00Z", /^US market closed ?· ?trades here 24\/7$/],
    ["night", "2027-01-06T07:00:00Z", /^US market: extended hours ?· ?trades here 24\/7$/],
    ["day", "2027-01-06T16:00:00Z", undefined],
  ];
  for (const [name, at, says] of times) {
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      const c = await visitor(w, h, at);
      await c.goto(`${BASE}/trade/NVDA`, { waitUntil: "domcontentloaded" });
      await c.locator("[data-price]:visible").first().waitFor({ timeout: 40_000 });
      const note = c.locator("button", { hasText: "US market" });
      if (says) {
        await note.waitFor({ timeout: 10_000 });
        const text = (await note.innerText()).trim().replace(/\s+/g, " ");
        ok(says.test(text), `${name}, ${w} px: ${text}`);
        await picture(c, `${w}-${name}`);
        await note.click();
        await c.getByRole("dialog").filter({ hasText: "The price here follows NVDA" }).waitFor({ timeout: 10_000 });
        await picture(c, `${w}-${name}-note`);
      } else ok((await note.count()) === 0, `${name}, ${w} px: no note while the exchange is open`);
      await c.context().close();
    }
  }
  if (errors.length) throw new Error(`page errors: ${errors.join("; ")}`);
} catch (e) {
  failed = e;
  let i = 0;
  for (const c of browser.contexts()) for (const p of c.pages()) await picture(p, `failed-${i++}`).catch(() => undefined);
}
await Promise.race([browser.close(), new Promise((go) => setTimeout(go, 10_000))]); // Chrome sometimes never says it is gone
if (failed) {
  console.error(failed);
  process.exit(1);
}
console.log("covering works, and the exchange's hours are said");
process.exit(0);
