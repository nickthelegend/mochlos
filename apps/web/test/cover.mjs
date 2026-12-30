/**
 * Shares covered with a short, as a visitor does it: from the landing page, with a test wallet, a real testnet order for $1,000 of SPY,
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
  await p.locator(".tt-moves .is-both").nth(2).waitFor({ timeout: 40_000 });
  return p.locator(".tt-moves tbody tr").evaluateAll((rows) => rows.map((r) => [...r.children].map((c) => c.textContent)));
};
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
  await p.goto(BASE, { waitUntil: "domcontentloaded" });
  await p.locator("a", { hasText: "Cover shares you hold" }).click({ timeout: 30_000 });
  await p.waitForURL("**/trade/SPY", { timeout: 20_000 });
  const rows = await table(p);
  const past = await p.locator(".tt-past").innerText();
  ok(past.includes("Past, not a promise") && past.includes("92.31") && past.includes("37.00"), "SPY worst months from the replay");
  await picture(p, "1440-0");
  for (const [move, shares, cover, both] of rows) ok(Math.abs(dollars(shares) + dollars(cover) - dollars(both)) < 0.011, `${move}: shares ${shares}, cover ${cover}, both ${both}`);
  ok(rows.map((r) => r[0]).join() === "−10%,−5%,+10%" && dollars(rows[0][1]) === -100 && dollars(rows[1][1]) === -50, "a fall of 10% and 5% of $1,000");
  ok(rows.every((r) => dollars(r[3]) < 0 && dollars(r[3]) > -4), "together only the costs are left, up or down");
  await p.locator(".tt-act .link-btn", { hasText: "test wallet" }).click();
  const press = p.locator(".tt-act .btn:not([disabled])", { hasText: "Cover $1,000 of SPY" });
  await press.waitFor({ timeout: 120_000 });
  await picture(p, "1440-1");
  await press.click();
  const panel = p.locator(".pp");
  await panel.locator(".pos-who", { hasText: "Short 2×" }).waitFor({ timeout: 90_000 });
  const opened = await hashOf(panel.locator('a[href*="/tx/"]').first());
  ok((await ledger(opened)) === true, `one press opened it: ${opened}`);
  ok(/Stake\s*\$500\.00/.test(await panel.innerText()), "for the $500 the page had said");
  const back = dollars(await panel.locator(".tt-rows div", { hasText: "Back if closed now" }).locator("dd").innerText());
  ok(back > 490 && back < 510, `it would bring $${back} now`);
  await picture(p, "1440-2");
  await panel.locator(".pp-close .btn", { hasText: "Close all" }).click();
  const end = p.locator(".pos-end");
  await end.waitFor({ timeout: 90_000 });
  const closed = await hashOf(end.locator('a[href*="/tx/"]').first());
  ok((await ledger(closed)) === true, `and closed again: ${(await end.innerText()).replace(/\s+/g, " ")} ${closed}`);

  const q = await visitor(390, 844);
  await q.goto(`${BASE}/cover/NVDA`, { waitUntil: "domcontentloaded" });
  await table(q);
  ok((await q.locator(".tt-past").innerText()).includes("−$37.00"), "NVDA covered worst month, at 2×");
  ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
  await picture(q, "390-0");
  await q.locator(".tt-act .link-btn", { hasText: "test wallet" }).click();
  const small = q.locator(".tt-act .btn:not([disabled])", { hasText: "Cover $1,000 of NVDA" });
  await small.waitFor({ timeout: 120_000 });
  const box = await small.boundingBox();
  ok(box.y > 0 && box.y + box.height <= 844, "on a phone the button is on the first screen");
  await picture(q, "390-1");
  // the lever: at 10× less is put up, and the short is gone before a rise of 10%
  await q.locator(".lev-knob").focus();
  for (let i = 0; i < 8; i++) await q.locator(".lev-knob").press("ArrowUp");
  await q.waitForTimeout(800);
  const then = await q.locator(".tt-past").innerText();
  ok(then.includes("at 10×") && then.includes("300.61") && then.includes("Ended early 168 of 365 times."), "the past follows the lever: at 10× it is worse");
  const ten = await table(q);
  ok(dollars(ten[2][2]) === -100 && dollars(ten[2][3]) === 0, `at 10× a rise of 10% takes the stake and no more: ${ten[2].join(" ")}`);

  // the arm swings up beside the amount: nothing it says may stand behind it, at the least leverage either
  for (const id of ["SPY", "AAPL"]) {
    await q.goto(`${BASE}/cover/${id}`, { waitUntil: "domcontentloaded" });
    await table(q);
    for (const key of [undefined, "Home"]) {
      if (key) await q.locator(".lev-knob").press(key);
      await q.waitForTimeout(1200);
      const said = await q.locator('label[for="tt-shares"]').boundingBox();
      const end = await q.locator('.lev-beam img[src*="cap-l"]').boundingBox();
      ok(said.x >= end.x + end.width || said.y + said.height <= end.y, `on a phone "${id} I hold" stands clear of the lever${key ? " at 2×" : ""}`);
    }
    await picture(q, `390-${id}`);
  }

  const times = [
    ["weekend", "2027-01-02T15:00:00Z", /^Nasdaq is closed\. Open here\. \?$/],
    ["night", "2027-01-06T07:00:00Z", /^Extended hours\. Open here\. \?$/],
    ["day", "2027-01-06T16:00:00Z", undefined],
  ];
  for (const [name, at, says] of times) {
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      const c = await visitor(w, h, at);
      await c.goto(`${BASE}/trade/NVDA`, { waitUntil: "domcontentloaded" });
      await c.locator(".trade-price strong.num", { hasText: "$" }).waitFor({ timeout: 40_000 });
      const note = c.locator(".trade-closed button");
      if (says) {
        await note.waitFor({ timeout: 10_000 });
        const text = (await note.innerText()).trim().replace(/\s+/g, " ");
        ok(says.test(text), `${name}, ${w} px: ${text}`);
        await picture(c, `${w}-${name}`);
        await note.click();
        await c.locator(".trade-what", { hasText: "NVDAx" }).waitFor({ timeout: 10_000 });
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
