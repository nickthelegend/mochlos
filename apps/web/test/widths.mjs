/**
 * Every screen at every width, in Chrome, on the live contracts: nothing cut off, nothing outside its box, no page error,
 * no fee or reward shown as nothing, no choice left alone on a last line, and few words on the first screen. Leaves a full-page picture of each.
 *
 *   pnpm start            in one terminal
 *   pnpm test:widths      in another; BASE, SHOTS (a folder), WIDTHS="768 1000", ROUTES="/ /vault"
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://localhost:5260";
const SHOTS = process.env.SHOTS ?? "test-shots";
const widths = (process.env.WIDTHS ?? "375 390 768 1000 1100 1180 1280 1440").split(" ").map(Number);
const routes = (process.env.ROUTES ?? "/ /trade/SPY /trade/NVDA /cover/SPY /cover/TSLA /funds /funds/SPY3L /funds/QQQ2S /funds/XLM3L /notes /notes/SPY /notes/BTC /vault /vault/notes /keeper /try /play /cheat /prices /docs /nope").split(" ");
/** Words on the first screen, without the menu, numbers and addresses, and without whose price it is and what you can lose: those two must stand there. */
const budget = (route) => (route === "/" ? 35 : route === "/docs" ? Infinity : 45);
/**
 * Meant: the rail of levers and the vault's picture run off the page's edge, the hero lever is wider than a tablet, and a
 * closed search box is only its icon. Text off the page is reported on its own.
 */
const MEANT = /^((section|div|main)\.(rail|poster|fundp|scene)\b|main\. |label\.search)/;

mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, timeout: 30_000 });
const jobs = widths.flatMap((w) => routes.map((r) => [w, r]));
if (routes.includes("/") && !process.env.WIDTHS) {
  for (const w of [1366, 1536, 1728, 1920]) jobs.push([w, "/"]);
}
const total = jobs.length;
let bad = 0;

function look() {
  const W = document.documentElement.clientWidth;
  const seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest(".sr-only,.skip,[aria-hidden=true]");
  const name = (e) => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(" ").filter(Boolean).slice(0, 2).join(".")} "${e.textContent.trim().replace(/\s+/g, " ").slice(0, 28)}"`;
  const scrolls = (e) => {
    for (let q = e; q; q = q.parentElement) if (/(auto|scroll)/.test(getComputedStyle(q).overflowX)) return true;
    return false;
  };
  const found = new Set();
  const texts = []; // every piece of text and where it is printed, except what floats over the page
  let words = 0;
  for (const e of document.querySelectorAll("body *")) {
    if (e instanceof SVGElement || !seen(e)) continue;
    const s = getComputedStyle(e), q = e.getBoundingClientRect();
    if (q.width < 2 || q.height < 2) continue; // hidden for the eye, there for a screen reader
    const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    if (/(hidden|clip)/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1 && e.textContent.trim()) found.add(`${name(e)} is cut: ${e.scrollWidth} > ${e.clientWidth}`);
    // a row of texts wider than the row
    if (s.display === "flex" && s.overflowX === "visible" && e.scrollWidth > e.clientWidth + 1 && [...e.children].every((x) => !x.children.length && /static|relative/.test(getComputedStyle(x).position)) && e.children.length > 1 && !scrolls(e)) found.add(`${name(e)} is wider than its place: ${e.scrollWidth} > ${e.clientWidth}`);
    if (!own.length) continue;
    if (q.top < innerHeight && !e.closest("nav,footer,header.top,.tabbar,.price-src,.ticket-foot")) words += own.flatMap((n) => n.textContent.split(/\s+/)).filter((x) => /[a-z]{2,}/i.test(x) && !/^[A-Z0-9]{4,}[….]|^[0-9a-f]{8,}/.test(x)).length;
    if (!e.closest(".buybar,.tabbar,header,nav,svg") && !scrolls(e)) {
      const range = document.createRange();
      // a panel that scrolls hides what is above and below it
      const holds = [];
      for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(x).overflowY)) holds.push(x.getBoundingClientRect());
      const shown = (t) => holds.every((z) => (t.top + t.bottom) / 2 > z.top && (t.top + t.bottom) / 2 < z.bottom);
      for (const n of own) {
        range.selectNodeContents(n);
        for (const t of range.getClientRects()) if (shown(t)) texts.push({ e, t, h: Math.min(t.height, parseFloat(s.fontSize)) });
      }
    }
    if ((q.right > W + 1 || q.left < -1) && !scrolls(e)) found.add(`${name(e)} is off the page`);
    if (/(^|[^\d.,])0\.0+ XLM|[+−]\$?0\.0+(?!\d)/.test(e.textContent)) found.add(`${name(e)} shows a fee or a reward as nothing`);
    const box = e.closest("button,.btn,.card,.ticket,.field,.crank,.stress,td,li,.fee-rows > div");
    if (box && box !== e && !scrolls(e)) {
      const z = box.getBoundingClientRect(), by = Math.max(q.right - z.right, z.left - q.left);
      if (by > 2) found.add(`${name(e)} sticks out of its box by ${Math.round(by)}`);
    }
  }
  for (const row of document.querySelectorAll("[role=radiogroup]")) {
    if (!seen(row)) continue;
    const lines = new Map(); // how many choices stand on each line
    for (const c of row.children) if (c.matches("[role=radio],button")) lines.set(Math.round(c.getBoundingClientRect().top), (lines.get(Math.round(c.getBoundingClientRect().top)) ?? 0) + 1);
    const n = [...lines.values()];
    if (n.length > 1 && n.at(-1) < n[0] - 1) found.add(`${name(row)} "${row.ariaLabel}" leaves ${n.at(-1)} alone on the last line`);
  }
  for (let i = 0; i < texts.length; i++)
    for (let k = i + 1; k < texts.length; k++) {
      const a = texts[i], b = texts[k];
      if (a.e === b.e || a.e.contains(b.e) || b.e.contains(a.e)) continue;
      const wide = Math.min(a.t.right, b.t.right) - Math.max(a.t.left, b.t.left);
      const mid = Math.abs((a.t.top + a.t.bottom) / 2 - (b.t.top + b.t.bottom) / 2);
      if (wide > 3 && mid < Math.min(a.h, b.h) * 0.6) found.add(`${name(a.e)} is printed over ${name(b.e)}`);
    }
  const play = document.querySelector(".poster-act a[href='/play']");
  if (play) {
    const link = play.getBoundingClientRect();
    for (const y of [link.top + 2, (link.top + link.bottom) / 2, link.bottom - 2]) {
      for (let x = link.left + 1; x < link.right; x += 2) {
        if (!play.contains(document.elementFromPoint(x, y))) found.add("Part of the Play link is covered");
      }
    }
    if (W < 768) {
      const base = document.querySelector('.poster .lev-stand img[src$="/stand.webp"]').getBoundingClientRect();
      const risk = document.querySelector(".poster-line strong").getBoundingClientRect();
      if (base.bottom > risk.top) found.add("The metal base covers the liquidation line");
    } else if (W >= 1280) {
      const tape = document.querySelector(".poster .tape").getBoundingClientRect();
      if (tape.width && tape.left < link.right) found.add("The market list overlaps Play");
      const risk = document.querySelector(".poster-line strong").getBoundingClientRect();
      if (tape.width && tape.left < risk.right + 16) found.add("The market list touches the liquidation line");
    }
  }
  const over = document.documentElement.scrollWidth - W;
  if (over > 0) found.add(`the page is ${over} px too wide`);
  return { found: [...found], words };
}

await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (jobs.length) {
      const [width, route] = jobs.shift();
      const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 }, reducedMotion: "reduce" });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(`page error: ${e.message.slice(0, 160)}`));
      try {
        await page.goto(BASE + route, { waitUntil: "domcontentloaded", timeout: 30_000 });
        await page.waitForTimeout(6000);
        await page.evaluate(async () => {
          for (let y = 0; y < document.body.scrollHeight; y += 700) {
            scrollTo(0, y);
            await new Promise((q) => setTimeout(q, 60));
          }
          scrollTo(0, 0);
        });
        await page.evaluate(() => document.fonts.ready.then(() => true));
        const { found, words } = await page.evaluate(look);
        await page.screenshot({ path: `${SHOTS}/${route === "/" ? "home" : route.slice(1).replace(/\//g, "-")}-${width}.png`, fullPage: true });
        const wrong = [...found.filter((x) => !MEANT.test(x)), ...errors, ...(words > budget(route) ? [`${words} words on the first screen, ${budget(route)} allowed`] : [])];
        if (wrong.length) bad++;
        console.log(`${wrong.length ? "FAIL" : "ok  "} ${width} ${route} (${words} words)${wrong.map((x) => `\n       ${x}`).join("")}`);
      } catch (e) {
        bad++;
        console.log(`FAIL ${width} ${route}: ${e.message.split("\n")[0]}`);
      }
      await context.close();
    }
  }),
);
await Promise.race([browser.close(), new Promise((go) => setTimeout(go, 10_000))]); // Chrome sometimes never says it is gone
console.log(bad ? `\n${bad} of ${total} screens need a look` : `\nall ${total} screens are fine`);
process.exit(bad ? 1 : 0);
