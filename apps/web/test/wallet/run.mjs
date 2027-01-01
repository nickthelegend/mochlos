/**
 * Drives the real app in headless Chrome with TestFreighter (freighter.mjs) as its wallet: real testnet transactions,
 * read back from the ledger. This tests Freighter's protocol, not the Freighter extension.
 *
 *   pnpm start                  in one terminal
 *   pnpm test:wallet [part…]    in another: connect perps trade note vault firstvault network accounts locked feebump stock payout.
 *                               Needs Google Chrome. `payout` waits for the note that `note` bought: up to 20 minutes.
 *
 * BASE  the app's address (default http://localhost:5260).
 * SHOTS a folder for pictures of the states that are hard to reach by hand.
 * KEYS  a gitignored file that keeps the throwaway testnet keys between runs. Without it they live and die in memory.
 * Keys are never printed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fromUnits, funds, keypairSigner, Notes, oldNotes, TESTNET, tradeRoom } from "@mochlos/sdk";
import { Address, Asset, BASE_FEE, Horizon, Keypair, nativeToScVal, Networks, Operation, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { chromium } from "playwright-core";
import { TestFreighter } from "./freighter.mjs";

const BASE = process.env.BASE ?? "http://localhost:5260";
const PARTS = ["connect", "perps", "trade", "note", "vault", "firstvault", "network", "accounts", "locked", "feebump", "stock", "payout"];
const only = process.argv.slice(2).filter((x) => PARTS.includes(x));
const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const CANCELLED = "Cancelled in the wallet. Nothing was sent.";
/** The wallet's button in the header: "Connect wallet", then the address. */
const HEADER = "header [data-wallet]";

const file = process.env.KEYS;
const saved = file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [Keypair.random().secret(), Keypair.random().secret()];
if (file && !existsSync(file)) writeFileSync(file, JSON.stringify(saved), { mode: 0o600 });
const [first, second] = saved.map((s) => Keypair.fromSecret(s));

const t0 = Date.now();
const rows = [];
const say = (ok, what, hash) => {
  rows.push({ ok, what, hash });
  console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s ${ok ? "ok  " : "FAIL"} ${what}${hash ? `  ${hash}` : ""}`);
};
const check = (ok, what, hash) => say(!!ok, what, hash);

const onLedger = (address) => horizon.loadAccount(address).catch(() => undefined);
const sequence = async (address) => (await horizon.loadAccount(address)).sequence;
/** The transaction as the ledger has it; Horizon can be a second behind the RPC. */
async function ledger(hash) {
  for (let i = 0; i < 12; i++) {
    const tx = await horizon.transactions().transaction(hash).call().catch(() => undefined);
    if (tx) return tx;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${hash} is not on the ledger`);
}
async function funded(kp) {
  if (!(await onLedger(kp.publicKey()))) await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
}

/** A picture at both widths, when SHOTS is set. */
async function picture(page, name) {
  if (!process.env.SHOTS) return;
  mkdirSync(process.env.SHOTS, { recursive: true });
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` });
  }
}

/** The fee the screen shows once the button can be pressed, with a picture of it. */
async function feeOn(v, name, line, cta) {
  await v.page.locator(cta).filter({ visible: true }).first().waitFor();
  const at = v.page.locator(line, { hasText: /\d XLM/ }).filter({ visible: true }).first();
  await at.waitFor();
  const said = (await at.innerText()).replace(/\s+/g, " ");
  if (process.env.SHOTS) {
    mkdirSync(process.env.SHOTS, { recursive: true });
    await v.page.screenshot({ path: `${process.env.SHOTS}/fee-${name}-1440.png` });
  }
  return { said, xlm: Number(said.match(/([\d.,]+) XLM/)[1].replace(/,/g, "")) };
}
/** Testnet may charge what the screen said, plus the 0.1 XLM the app offers on top for a ledger that moved on. */
const charged = (fee, tx) => tx && check(tx.fee_charged / 1e7 <= fee.xlm + 0.1, `the screen said "${fee.said}", testnet charged ${tx.fee_charged / 1e7} XLM`);

/** In this browser only, the swap desk says it holds `units` of `token`. Every other answer is testnet's own. */
async function pretend(context, token, units) {
  const held = nativeToScVal(units, { type: "i128" });
  const isIt = (contract, func, args) => contract === TESTNET.d.stock_desk && func === "reserve" && args[0] === token;
  await context.route("https://soroban-testnet.stellar.org/**", async (r) => {
    const q = JSON.parse(r.request().postData() ?? "{}");
    const op = q.method === "simulateTransaction" && TransactionBuilder.fromXDR(q.params.transaction, Networks.TESTNET).operations[0];
    const call = op && op.type === "invokeHostFunction" && op.func.invokeContract;
    if (!call) return r.continue();
    const name = String(call.functionName), args = call.args.map(scValToNative);
    const alone = isIt(Address.fromScAddress(call.contractAddress).toString(), name, args);
    // the app reads many things at once through the lens contract
    const at = name === "read" && Array.isArray(args[0]) ? args[0].findIndex((c) => isIt(c.contract, c.func, c.args)) : -1;
    if (!alone && at < 0) return r.continue();
    const res = await r.fetch();
    const j = await res.json();
    const out = j.result?.results?.[0];
    if (out && alone) out.xdr = held.toXDR("base64");
    else if (out) out.xdr = xdr.ScVal.scvVec(xdr.ScVal.fromXDR(out.xdr, "base64").vec.map((row, i) => (i === at ? xdr.ScVal.scvVec([held]) : row))).toXDR("base64");
    await r.fulfill({ response: res, json: j });
  });
}

const browser = await chromium.launch({ channel: "chrome", headless: true, timeout: 15_000 });

/** A fresh visitor: new browser storage, their own wallet. */
async function visitor(options) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const wallet = new TestFreighter({ accounts: [first], ...options });
  await wallet.install(context);
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const open = (route) => page.goto(BASE + route, { waitUntil: "domcontentloaded" });
  const sheet = async () => {
    if (!(await page.locator(".wopts, .winfo").first().isVisible())) await page.locator(HEADER).click();
  };
  const pick = async () => {
    await sheet();
    await page.locator("button.wopt", { hasText: "Varial (Freighter)" }).click();
  };
  const connect = async () => {
    await pick();
    await page.locator(".winfo-addr").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".winfo-addr").waitFor({ state: "hidden" });
  };
  const button = (text) => page.locator(".ticket-cta:not([disabled])", { hasText: text }).first();
  /** Presses the ticket's button and returns the hash the app shows, checked on the ledger. */
  const send = async (what, text, { source = first.publicKey(), prove } = {}) => {
    await button(text).click();
    await page.locator('.ticket .tx-line.ok a[href*="/tx/"], .ticket .tx-line.err').first().waitFor({ timeout: 45_000 });
    if (await page.locator(".ticket .tx-line.err").count()) return check(false, `${what}: ${await page.locator(".ticket .tx-line.err span").first().innerText()}`);
    const hash = (await page.locator('.ticket .tx-line.ok a[href*="/tx/"]').first().getAttribute("href")).match(/[0-9a-f]{64}/)[0];
    const tx = await ledger(hash);
    check(tx.successful && tx.source_account === source && (!prove || prove(tx)), what, hash);
    return tx;
  };
  /** Presses the button and expects the app to say `words`, with nothing sent. */
  const refused = async (what, text, words, address = first.publicKey()) => {
    const before = await sequence(address);
    await button(text).click();
    const line = page.locator(".ticket .tx-line.err span").first();
    await line.waitFor({ timeout: 30_000 });
    const said = await line.innerText();
    check(said.includes(words) && (await sequence(address)) === before, `${what}: "${said}"`);
  };
  const focus = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const close = async () => {
    check(errors.length === 0, `no page errors${errors.length ? `: ${errors[0]}` : ""}`);
    await context.close();
  };
  return { context, page, wallet, open, pick, connect, button, send, refused, focus, close };
}

const parts = {
  /** Say no, close the window, then yes with an account the ledger has never seen. */
  async connect() {
    const v = await visitor();
    await v.open("/funds/BTC3L");
    for (const answer of ["reject", "close"]) {
      v.wallet.answer = answer;
      await v.pick();
      const line = v.page.locator(".sheet .error-line, [role=dialog] .error-line").first();
      await line.waitFor();
      check((await line.innerText()).includes("Cancelled in the wallet") && !(await v.page.locator(".winfo-addr").count()), `connect, person ${answer === "reject" ? "says no" : "closes the window"}: "${await line.innerText()}"`);
    }
    const isNew = !(await onLedger(first.publicKey()));
    v.wallet.answer = "approve";
    await v.pick();
    await v.page.locator(".winfo-addr").waitFor();
    await v.page.locator(".winfo .btn", { hasText: "Swap 1,000 XLM" }).waitFor({ timeout: 30_000 });
    check(await onLedger(first.publicKey()), `connected; the account ${isNew ? "was not on the ledger and the app had it funded" : "was funded before"}`);
    await v.page.locator(".winfo .btn", { hasText: "Swap 1,000 XLM" }).click();
    const link = v.page.locator('[role=dialog] a[href*="/tx/"]').first();
    await link.waitFor({ timeout: 45_000 });
    const hash = (await link.getAttribute("href")).match(/[0-9a-f]{64}/)[0];
    const tx = await ledger(hash);
    check(tx.successful && tx.source_account === first.publicKey(), "swapped 1,000 XLM for USDC", hash);
    await v.close();
  },

  /** The terminal: a long at 20x said no to, then signed, closed again, and the wallet on another network in between. */
  async perps() {
    const v = await visitor();
    await v.open("/trade/SPY");
    await v.connect();
    const act = v.page.locator("[data-act]");
    const long = v.page.locator("[data-act]:not([disabled])", { hasText: "Long SPY 20x" });
    await v.page.locator("#tt-stake").fill("10");
    await long.waitFor({ timeout: 45_000 });
    v.wallet.answer = "reject";
    const before = await sequence(first.publicKey());
    await long.click();
    const no = v.page.getByText(CANCELLED).first();
    await no.waitFor({ timeout: 30_000 });
    check((await sequence(first.publicKey())) === before, `long, person says no: "${await no.innerText()}"`);

    v.wallet.network = "PUBLIC";
    await v.focus();
    const wrong = v.page.locator("button:disabled", { hasText: "Switch Varial to Testnet" }).first();
    await wrong.waitFor();
    check(!(await act.count()), `wallet on mainnet: button says "${await wrong.innerText()}"`);
    v.wallet.network = "TESTNET";
    v.wallet.answer = "approve";
    await v.focus();

    const row = v.page.locator("dl > div", { hasText: "Network fee" }).filter({ visible: true }).first();
    await long.waitFor({ timeout: 45_000 });
    await row.waitFor();
    const said = (await row.innerText()).replace(/\s+/g, " ");
    await long.click();
    await v.page.locator("[data-pnl]").first().waitFor({ timeout: 90_000 });
    const hashIn = async (at) => (await at.locator('a[href*="/tx/"]').first().getAttribute("href", { timeout: 60_000 })).match(/[0-9a-f]{64}/)[0];
    // the order is the wallet's own transaction; the keeper fills it in another, and that one is the position's receipt
    const signed = () => Buffer.from(TransactionBuilder.fromXDR(v.wallet.windows.filter((w) => w.kind === "sign" && w.answer === "approve").at(-1).xdr, Networks.TESTNET).hash()).toString("hex");
    const mine = async (what, hash) => {
      const t = await ledger(hash);
      check(t.successful && t.source_account === first.publicKey(), what, hash);
      return t;
    };
    const tx = await mine("the wallet signed the order for a long on SPY at 20x", signed());
    const opened = await hashIn(v.page.getByRole("region", { name: "Position", exact: true }));
    check((await ledger(opened)).successful && opened !== tx.hash && /Long\s*20x/.test(await v.page.locator("[data-position]").first().innerText()), "filled at the next price: a long at 20x", opened);
    charged({ said, xlm: Number(said.match(/([\d.,]+) XLM/)[1].replace(/,/g, "")) }, tx);
    await picture(v.page, "perps-open");
    await v.page.setViewportSize({ width: 1440, height: 900 });
    await v.page.locator('[data-close="100"]').click();
    const end = v.page.locator("[data-ended]");
    await end.waitFor({ timeout: 90_000 });
    const closed = await hashIn(end);
    await mine("the wallet signed its close", signed());
    check((await ledger(closed)).successful, `and closed it: "${(await end.innerText()).replace(/\s+/g, " ").trim()}"`, closed);
    await v.close();
  },

  /** 3x SPY and, through the switch on its page, 2x short QQQ: bought, then sold again. */
  async trade() {
    const v = await visitor();
    await v.open("/funds/SPY3L");
    await v.connect();
    await v.page.locator(".ticket .pct-chip", { hasText: "$25" }).first().click();
    v.wallet.answer = "reject";
    await v.refused("buy, person says no", "Buy", CANCELLED);
    v.wallet.answer = "approve";
    for (const [fund, name] of [["3× SPY", "3x SPY"], ["−2× QQQ", "2x short QQQ"]]) {
      if (fund !== "3× SPY") await v.page.locator(`.bcoins a[aria-label="${fund}"]`).click();
      await v.page.locator("h1", { hasText: fund }).waitFor();
      await v.page.locator(".ticket-seg button", { hasText: "Buy" }).click(); // the page stays on Redeem after the last sale
      await v.page.locator(".ticket .pct-chip", { hasText: "$25" }).first().click();
      const fee = await feeOn(v, "fund", ".ticket .fee-rows div", ".ticket-cta:not([disabled])");
      charged(fee, await v.send(`bought $25 of ${name}`, "Buy"));
      await picture(v.page, `bought-${name.replaceAll(" ", "-")}`);
      await v.page.locator(".ticket-seg button", { hasText: "Redeem" }).click();
      await v.page.locator(".ticket .pct-chip", { hasText: "Max" }).click();
      await v.send(`sold all of the ${name}`, "Redeem");
    }
    await v.close();
  },

  async note() {
    const v = await visitor();
    await v.open("/notes/SPY");
    await v.connect();
    await v.page.locator(".note-ticket .pct-chip", { hasText: "10 min" }).first().click();
    const fee = await feeOn(v, "note", ".note-ticket .field-top .num", ".note-ticket .ticket-cta:not([disabled])");
    charged(fee, await v.send("bought a SPY note of ten minutes", "Buy note"));
    await picture(v.page, "note-bought");
    // the guided path, up to its button; the app connects the wallet it knows by itself
    await v.open("/try");
    await v.page.locator(".try-say .btn-primary", { hasText: "Next" }).click();
    const path = await feeOn(v, "try", ".try-say .kbot-fee", ".try-say .btn-primary:not([disabled])");
    check(path.xlm > 0, `the guided path says "${path.said}" before you press`);
    await v.close();
  },

  /** The wallet's own SPY note, on its page, until it is paid: by the keeper, or by pressing "Settle it" if that comes first. */
  async payout() {
    const v = await visitor();
    await v.open("/notes/SPY");
    await v.connect();
    await v.page.locator(HEADER).click();
    await v.page.locator('.sheet a[href*="/notes/SPY?note="], [role=dialog] a[href*="/notes/SPY?note="]').first().click();
    const paid = v.page.locator(".ticket.is-done p", { hasText: "Settled, paid" });
    const press = v.page.locator(".ticket.is-done .btn:not([disabled])", { hasText: "Settle it" });
    // ten minutes for the note, five for the feed's next price
    for (const end = Date.now() + 17 * 60_000; Date.now() < end && !(await paid.count()); await v.page.waitForTimeout(3000)) if (await press.count()) await press.click();
    const link = v.page.locator('.ticket.is-done a[href*="/tx/"]').first();
    await link.waitFor({ timeout: 60_000 });
    const hash = (await link.getAttribute("href")).match(/[0-9a-f]{64}/)[0];
    const tx = await ledger(hash);
    check(tx.successful, `${tx.source_account === first.publicKey() ? "settled its SPY note" : "the keeper settled its SPY note"}: "${(await paid.innerText()).replace(/\s+/g, " ").replace(/ receipt$/, "")}"`, hash);
    await picture(v.page, "note-settled");
    await v.close();
  },

  async vault() {
    const v = await visitor();
    await v.open("/vault/notes");
    await v.connect();
    await v.page.locator(".ticket .pct-chip", { hasText: "$25" }).first().click();
    await v.send("put $25 in the vault", "Deposit");
    await v.close();
  },

  /** The page takes no more deposits for the first vault, but whoever is in it gets out. The deposit here goes straight to the contract. */
  async firstvault() {
    const n = await Notes.connect(TESTNET, keypairSigner(first, TESTNET.passphrase), oldNotes(TESTNET));
    const put = await n.deposit(first.publicKey(), 5_0000000n);
    const v = await visitor();
    await v.open("/vault/notes");
    await v.connect();
    const out = v.page.locator(".old-vault .btn:not([disabled])", { hasText: "Withdraw" });
    await out.waitFor({ timeout: 30_000 });
    const said = (await v.page.locator(".old-vault p").first().innerText()).replace(/\s+/g, " ").trim();
    await out.click();
    await v.page.locator('.old-vault .tx-line.ok a[href*="/tx/"], .old-vault .tx-line.err').first().waitFor({ timeout: 45_000 });
    if (await v.page.locator(".old-vault .tx-line.err").count()) check(false, `first vault: ${await v.page.locator(".old-vault .tx-line.err span").first().innerText()}`);
    else {
      const line = v.page.locator(".old-vault .tx-line.ok").first();
      const hash = (await line.locator('a[href*="/tx/"]').first().getAttribute("href")).match(/[0-9a-f]{64}/)[0];
      const tx = await ledger(hash);
      check(tx.successful && tx.source_account === first.publicKey() && BigInt(await n.lpShares(first.publicKey())) === 0n, `"${said}": put 5 USDC in the first vault (${put.txHash.slice(0, 8)}), the page took them out again`, hash);
    }
    await picture(v.page, "first-vault");
    await v.close();
  },

  /** Another network when connecting, then again in the middle. */
  async network() {
    const v = await visitor({ network: "PUBLIC" });
    await v.open("/funds/BTC3L");
    await v.connect();
    const cta = v.page.locator(".ticket-cta").first();
    check(/Switch Varial to Testnet/.test(await cta.innerText()) && (await cta.isDisabled()), `wallet on mainnet: button says "${await cta.innerText()}"`);
    v.wallet.network = "TESTNET";
    await v.focus();
    await v.page.locator(".ticket .pct-chip", { hasText: "$25" }).first().click();
    await v.button("Buy").waitFor();
    check(true, `back on testnet: button says "${await cta.innerText()}"`);
    // the wallet allows a site per network, so it asks once more here, then signs
    await v.send("bought after the switch", "Buy");
    check(v.wallet.windows.slice(-2).map((w) => w.kind).join() === "connect,sign", "the wallet asked to allow the site on testnet first");
    await v.page.locator(".ticket .pct-chip", { hasText: "$25" }).first().click();
    await v.button("Buy").waitFor();
    v.wallet.network = "PUBLIC";
    await v.refused("network changed just before signing", "Buy", CANCELLED);
    check(v.wallet.windows.at(-1).wrongNetwork, "the wallet refused it as the wrong network");
    await v.close();
  },

  /** The person changes account in the wallet while the app is open. */
  async accounts() {
    await funded(second);
    const v = await visitor();
    await v.open("/funds/BTC3L");
    await v.connect();
    v.wallet.add(second);
    v.wallet.active = second.publicKey();
    await v.focus();
    await v.page.locator(".ticket .pct-chip", { hasText: "$25" }).first().click();
    await v.send("another account active: the wallet goes back to the app's account", "Buy");
    v.wallet.allow(second.publicKey(), new URL(BASE).host);
    v.wallet.remove(first.publicKey());
    await v.page.locator(".ticket .pct-chip", { hasText: "$25" }).first().click();
    await v.refused("the app's account is gone from the wallet", "Buy", "The wallet signed with another account");
    await v.page.locator(HEADER).click();
    await v.page.locator(".winfo-out .btn", { hasText: "Disconnect" }).click();
    await v.connect();
    v.wallet.add(first);
    const tail = second.publicKey().slice(-4);
    check((await v.page.locator(HEADER).innerText()).includes(tail), "connected again: the app shows the second account");
    v.wallet.active = first.publicKey();
    await v.focus();
    await v.page.locator(HEADER, { hasText: first.publicKey().slice(-4) }).waitFor({ timeout: 6000 }).then(
      () => check(true, "changed back in the wallet: the app follows"),
      () => check(false, "changed back in the wallet: the app did not follow"),
    );
    await v.close();
  },

  async locked() {
    const v = await visitor({ locked: true });
    await v.open("/funds/BTC3L");
    v.wallet.answer = "close";
    await v.pick();
    await v.page.locator("[role=dialog] .error-line").first().waitFor();
    check(!(await v.page.locator(".winfo-addr").count()), "locked wallet, window closed: not connected");
    v.wallet.answer = "approve";
    await v.connect();
    check(v.wallet.windows.at(-1).locked && !v.wallet.locked, "locked wallet, unlocked in its window: connected");
    v.wallet.locked = true;
    const before = v.wallet.windows.length;
    await v.page.reload({ waitUntil: "domcontentloaded" });
    await v.page.locator(".ticket-cta").first().waitFor();
    await v.page.waitForTimeout(3500);
    check(v.wallet.windows.length === before && /Connect/.test(await v.page.locator(HEADER).innerText()), "page opened again with the wallet locked: no window, just Connect");
    await v.connect();
    await v.page.locator(".ticket .pct-chip", { hasText: "$25" }).first().click();
    await v.button("Buy").waitFor();
    v.wallet.locked = true;
    await v.send("locked while the app was open: unlocked in the signing window", "Buy");
    check(v.wallet.windows.at(-1).locked, "the wallet asked for its password first");
    await v.close();
  },

  /** Fees above 429 XLM only fit a fee bump. This browser is told 500 XLM; the transaction and what it is charged are real. */
  async feebump() {
    const v = await visitor();
    await v.context.route("https://soroban-testnet.stellar.org/**", async (r) => {
      if (!/"simulateTransaction"/.test(r.request().postData() ?? "")) return r.continue();
      const res = await r.fetch();
      const j = await res.json();
      if (j.result?.minResourceFee) j.result.minResourceFee = String(500_0000000n);
      await r.fulfill({ response: res, json: j });
    });
    await v.open("/funds/BTC3L");
    await v.connect();
    await v.page.locator(".ticket .pct-chip", { hasText: "$25" }).first().click();
    await v.button("Buy").waitFor();
    console.log("     fee on screen:", (await v.page.locator(".fee-rows div", { hasText: "Network fee" }).innerText()).replace(/\s+/g, " "));
    const told = v.page.locator(".tx-line.busy", { hasText: "Getting more test XLM" }).first().waitFor({ timeout: 45_000 }).then(() => true, () => false);
    const tx = await v.send("fee above 429 XLM: the wallet signs an ordinary transaction, a throwaway account pays in a fee bump", "Buy", { prove: (t) => t.fee_account !== t.source_account && t.fee_bump_transaction });
    if (tx) console.log(`     offered ${tx.max_fee / 1e7} XLM, charged ${tx.fee_charged / 1e7} XLM to ${tx.fee_account.slice(0, 6)}…`);
    check(await told, 'the app said "Getting more test XLM…" while the throwaway was funded');
    check(!v.wallet.windows.at(-1).feeBump, "the wallet was never asked to sign a fee bump");

    // the protocol itself carries a fee bump too: sign one the way @stellar/freighter-api would send it
    const inner = new TransactionBuilder(await horizon.loadAccount(first.publicKey()), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({ destination: first.publicKey(), asset: Asset.native(), amount: "0.0000001" }))
      .setTimeout(120)
      .build();
    inner.sign(first);
    const bump = TransactionBuilder.buildFeeBumpTransaction(first, "200", inner, Networks.TESTNET);
    const back = await v.page.evaluate(
      ([xdr, passphrase, address]) =>
        new Promise((done) => {
          const messageId = Date.now() + Math.random();
          window.addEventListener("message", (e) => e.data?.source === "FREIGHTER_EXTERNAL_MSG_RESPONSE" && e.data.messagedId === messageId && done(e.data));
          window.postMessage({ source: "FREIGHTER_EXTERNAL_MSG_REQUEST", messageId, type: "SUBMIT_TRANSACTION", transactionXdr: xdr, networkPassphrase: passphrase, accountToSign: address }, window.location.origin);
        }),
      [bump.toXDR(), Networks.TESTNET, first.publicKey()],
    );
    const sent = await horizon.submitTransaction(TransactionBuilder.fromXDR(back.signedTransaction, Networks.TESTNET));
    check(sent.successful && v.wallet.windows.at(-1).feeBump, "a fee bump sent straight through the protocol is signed and lands", sent.hash);
    await v.close();
  },

  /** What the swap desk has left decides which sizes are offered. First as it is, then nearly empty, then empty. */
  async stock() {
    await funded(first);
    let v = await visitor();
    const cta = () => v.page.locator(".ticket-cta").first();
    const line = () => v.page.locator(".ticket .need-usdc", { hasText: /Largest size|out of/ }).first();
    await v.open("/funds/SPY3L");
    await v.connect();
    await v.page.locator(".ticket input").first().fill("99999");
    await line().waitFor();
    const shown = Number((await line().innerText()).match(/\$([\d,]+)/)[1].replace(/,/g, ""));
    const real = fromUnits((await tradeRoom(TESTNET, funds(TESTNET)[0])).buy);
    check(Math.abs(shown / real - 1) < 0.02 && (await cta().innerText()) === "Too big for now", `asked for $99,999 of 3x SPY: "${(await line().innerText()).replace(/\s+/g, " ")}"`);
    await v.page.locator(".ticket .link-btn", { hasText: "Use it" }).click();
    check(Number(await v.page.locator(".ticket input").first().inputValue()) === shown, `"Use it" puts $${shown} in the box`);
    await v.close();

    // a few dollars of SPY are left: a buy of $25 would fail
    v = await visitor();
    await pretend(v.context, TESTNET.d.token_SPY, 520_000n);
    await v.open("/funds/SPY3L");
    await v.connect();
    await line().waitFor();
    const off = await v.page.locator(".ticket .presets .pct-chip:disabled").allInnerTexts();
    check(/Largest size now: \$1\d /.test((await line().innerText()).replace(/\s+/g, " ")) && off.map((x) => x.trim()).join() === "$25,$100,$500", `nearly empty desk: "${(await line().innerText()).replace(/\s+/g, " ")}", ${off.length} sizes switched off`);
    await picture(v.page, "stock-low");
    await v.open("/try");
    await v.page.locator(".try-rail button", { hasText: "Buy" }).click();
    await v.page.locator("h1", { hasText: "3× QQQ" }).waitFor({ timeout: 15_000 }).then(() => check(true, "the guided path buys 3x QQQ instead"), () => check(false, "the guided path still wants 3x SPY"));
    await v.close();

    v = await visitor();
    await pretend(v.context, TESTNET.d.token_SPY, 0n);
    await v.open("/funds/SPY3L");
    await v.connect();
    await line().waitFor();
    check((await cta().innerText()) === "Sold out for now" && (await cta().isDisabled()), `empty desk: the button says "Sold out for now", the line "${(await line().innerText()).replace(/\s+/g, " ")}"`);
    await picture(v.page, "stock-empty");
    await v.close();
  },
};

for (const name of only.length ? only : PARTS) {
  console.log(`\n${name}`);
  try {
    await parts[name]();
  } catch (e) {
    say(false, `${name} stopped: ${e.message.split("\n")[0]}`);
  }
}
await browser.close();
const bad = rows.filter((r) => !r.ok).length;
console.log(`\n${rows.length - bad} of ${rows.length} checks passed, ${rows.filter((r) => r.hash).length} transactions on testnet`);
console.log(JSON.stringify(rows.filter((r) => r.hash && r.ok).map(({ what, hash }) => ({ label: `wallet test: ${what}`, hash }))));
process.exit(bad ? 1 : 0);
