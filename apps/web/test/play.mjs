/**
 * The guided run as a new visitor finds it, from the link on the first screen to the end: test money, an ETF long, the price moving
 * under it, the money back and an attempt to cheat. Then a second visitor on a phone, who leaves in the middle and comes back. Real
 * testnet transactions; every hash the page shows is looked up on Horizon.
 *
 *   pnpm start          in one terminal
 *   pnpm test:play      in another; needs Google Chrome. BASE, SHOTS (a folder)
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://localhost:5260";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true, timeout: 30_000 });
const errors = [];
const visitor = async (width, height) => {
  const p = await (await browser.newContext({ viewport: { width, height } })).newPage();
  // The chart leaves by itself after a swap. A frame that falls in just then must not reach for labels that are gone.
  await p.addInitScript(() => {
    const [ask, drop, open] = [requestAnimationFrame, cancelAnimationFrame, new Map()];
    window.requestAnimationFrame = (f) => { const id = ask((t) => (open.delete(id), f(t))); open.set(id, f); return id; };
    window.cancelAnimationFrame = (id) => (open.delete(id), drop(id));
    new MutationObserver((all) => all.some((m) => [...m.removedNodes].some((n) => n.querySelector?.("canvas"))) && [...open.values()].forEach((f) => f(performance.now()))).observe(document, { childList: true, subtree: true });
  });
  p.on("pageerror", (e) => errors.push(e.stack?.split("\n").slice(0, 4).join(" ") ?? e.message));
  return p;
};
const chosen = async p => {
  const act = p.locator(".play-act .btn:not([disabled])", { hasText: /Long (SPY|QQQ|GLD) at 20×/ });
  await act.waitFor({ timeout: 60_000 });
  return (await act.innerText()).split(" ")[1];
};
const picture = async (p, name) => SHOTS && (await p.waitForTimeout(700), await p.screenshot({ path: `${SHOTS}/play-${name}.png` }));
const press = (p, text) => p.locator(".play-act .btn:not([disabled])", { hasText: text }).click({ timeout: 90_000 });
/** From here on, note it if this button's words are ever shown again after they went away. */
const noReturn = (p, text) => p.evaluate((text) => {
  window.returned ??= [];
  let gone = false;
  const look = () => {
    const there = [...document.querySelectorAll(".play-act .btn")].some((b) => b.textContent.trim() === text);
    if (there && gone && !window.returned.includes(text)) window.returned.push(text);
    gone ||= !there;
  };
  look();
  new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true });
}, text);
const title = (p, text) => p.locator("h1", { hasText: text }).waitFor({ timeout: 90_000 });
const ledger = async (hash) => {
  for (let i = 0; i < 10; i++) {
    const r = await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}`);
    if (r.ok) return (await r.json()).successful;
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  throw new Error(`Horizon doesn't know ${hash}`);
};
/** Every receipt under the button now, and that the ledger agrees with what it is called. */
const receipts = async (p, good, count) => {
  const links = p.locator('.play-under a[href*="/tx/"]');
  for (let i = 0; i < 40 && (await links.count()) < count; i++) await p.waitForTimeout(500);
  if ((await links.count()) < count) throw new Error(`expected ${count} receipts, saw ${await links.count()}`);
  for (const a of await links.all()) {
    const hash = (await a.getAttribute("href")).match(/[0-9a-f]{64}/)[0];
    if ((await ledger(hash)) !== good) throw new Error(`${hash} should ${good ? "" : "not "}have gone through`);
    console.log(`        ${(await a.innerText()).trim()}: ${hash}`);
  }
};
let t;
const lap = (what) => {
  console.log(`${((Date.now() - t) / 1000).toFixed(0).padStart(4)} s  ${what}`);
};

let failed;
try {
  const p = await visitor(1440, 900);
  await p.goto(BASE, { waitUntil: "domcontentloaded" });
  const link = p.locator(".poster-act a", { hasText: "2 minutes" });
  await link.waitFor();
  await p.evaluate(() => document.fonts.ready.then(() => true));
  const box = await link.boundingBox();
  await link.click({ position: { x: box.width - 4, y: box.height / 2 }, timeout: 30_000 });
  await p.waitForURL("**/play");
  await title(p, "Get test money.");
  await picture(p, "1440-0");
  t = Date.now();
  await press(p, "Get it");
  await noReturn(p, "Get it");
  await press(p, "Next").then(() => lap("test money"));
  await title(p, "Pull the lever.");
  const pETF = await chosen(p);
  await picture(p, "1440-1");
  await press(p, `Long ${pETF} at 20×`);
  await title(p, "Watch it move.");
  await p.locator(".play-now", { hasText: pETF }).waitFor();
  await p.getByText("1m · Ours").waitFor();
  lap("open");
  await p.locator(".play-now strong.up, .play-now strong.down").waitFor({ timeout: 30_000 });
  await receipts(p, true, 1);
  await picture(p, "1440-2");
  await press(p, "Close it");
  await noReturn(p, "Close it");
  await title(p, "came back.");
  lap(await p.locator("h1").innerText());
  await receipts(p, true, 2);
  await picture(p, "1440-3");
  await press(p, "Next");
  await title(p, "Now cheat.");
  const again = await p.evaluate(() => window.returned);
  if (again.length) throw new Error(`These buttons came back after they were pressed: ${again.join(", ")}`);
  await picture(p, "1440-4");
  await press(p, "Forge a price");
  await p.locator(".cheat-word", { hasText: "Refused." }).waitFor({ timeout: 90_000 });
  lap(`refused: ${await p.locator(".cheat-why .num").innerText()}`);
  await receipts(p, false, 1);
  await p.getByText("Six more ways").waitFor();
  await picture(p, "1440-5");
  console.log(`      the page says: ${await p.locator(".play-under .num").innerText()}`);
  if (Date.now() - t > 150_000) console.log("      NOTE: slower than two and a half minutes");

  const q = await visitor(390, 844);
  await q.goto(`${BASE}/play`, { waitUntil: "domcontentloaded" });
  await title(q, "Get test money.");
  await picture(q, "390-0");
  t = Date.now();
  await press(q, "Get it");
  await press(q, "Next");
  const qETF = await chosen(q);
  await picture(q, "390-1");
  // the lever does what it says: ten notches down
  const knob = q.locator(".lev-knob");
  await knob.focus();
  for (let i = 0; i < 10; i++) await knob.press("ArrowDown");
  // Wait for actual submission, not inclusion. A slow simulation can take longer than the reload delay.
  const sent = q.waitForResponse(r => r.request().method() === "POST" && /"method"\s*:\s*"sendTransaction"/.test(r.request().postData() ?? ""), { timeout: 60_000 });
  await press(q, `Long ${qETF} at 10×`);
  await sent;
  await q.waitForTimeout(1200);
  await q.reload({ waitUntil: "domcontentloaded" });
  const next = q.locator(".play-act .btn:not([disabled])", { hasText: /Long |Close it|^Next/ });
  await next.waitFor({ timeout: 90_000 });
  if (!(await next.innerText()).includes("Close it")) throw new Error("A second trade was offered after reload.");
  await title(q, "Watch it move.");
  await q.locator(".play-now", { hasText: qETF }).waitFor();
  await picture(q, "390-2");
  await q.locator(".play-stop").click();
  await q.waitForURL(`**/trade/${qETF}`, { timeout: 20_000 });
  await q.locator(".trade-dock", { hasText: "Long 10×" }).waitFor({ timeout: 30_000 });
  await q.getByText("1m · Ours").waitFor({ timeout: 10_000 }); // a new position opens the chart on its minutes
  if (await q.locator(".pos-list .pos-row:not(.is-past)").count() !== 1) throw new Error("Expected one open position.");
  lap("phone: stopped in the middle, and the position is on the trading page");
  await q.goto(`${BASE}/play`, { waitUntil: "domcontentloaded" });
  await title(q, "Watch it move.");
  await press(q, "Close it");
  await title(q, "came back.");
  lap(`phone: came back later, ${await q.locator("h1").innerText()}`);
  await receipts(q, true, 2);
  await picture(q, "390-3");
  await press(q, "Next");
  await press(q, "Forge a price");
  await q.locator(".cheat-word", { hasText: "Refused." }).waitFor({ timeout: 90_000 });
  await q.waitForTimeout(1200);
  if (!(await q.locator(".cheat-word").evaluate((e) => { const r = e.getBoundingClientRect(); return r.top > 80 && r.bottom < innerHeight - 72; }))) throw new Error("on a phone the refusal is off the screen");
  await picture(q, "390-5");
  if (errors.length) throw new Error(`page errors: ${errors.join("; ")}`);
} catch (e) {
  failed = e;
  for (const c of browser.contexts()) for (const p of c.pages()) await picture(p, "failed").catch(() => undefined);
}
await browser.close();
if (failed) {
  console.error(failed);
  process.exit(1);
}
console.log("the whole run works, from the first screen to the refusal");
