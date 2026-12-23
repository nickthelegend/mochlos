/**
 * pnpm year                    a year of real prices, held 7 and 30 days from every midnight: a fund against a plain loan
 * pnpm year --to 2026-12-23    the year that ends there (00:00 UTC)
 * pnpm year --days             writes the old days of the stress slider, packages/sdk/src/past-days.ts
 *
 * It runs the same replay as the stress contract, with every fund's rules read from that contract. When a side breaks,
 * Blend's auction takes its part and the rest goes on, as in the slider's "With costs". Prices of the shares are
 * Gate's public hourly closes of SPYx, QQQx and NVDAx, those of the coins Coinbase's 15-minute closes. It is a test on past prices, not a record of the funds and not a promise.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { fromUnits, funds, replay, StressLens, TESTNET, type PricePoint } from "@mochlos/sdk";
import * as coinbase from "./coinbase.js";
import { DAY, tapeOf, type Close } from "./coinbase.js";
import { REPO } from "./env.js";
import * as gate from "./gate.js";

const { values: said } = parseArgs({ options: { to: { type: "string", default: "2026-12-23" }, days: { type: "boolean" } } });
const to = Date.parse(`${said.to}T00:00:00Z`) / 1000;
if (!Number.isInteger(to) || to * 1000 > Date.now()) {
  console.error("--to needs a past day, like 2026-12-23");
  process.exit(1);
}
const from = to - 365 * DAY;
const day = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
const SHARES = ["SPY", "QQQ", "NVDA"];
const COINS = ["XLM", "BTC", "ETH"];
/** Gate keeps quarters of an hour for 100 days; the slider's days for the shares come from these. */
const quartersFrom = to - 100 * DAY;
const prices = new Map<string, Close[]>();
for (const s of SHARES) prices.set(s, said.days ? await gate.closes(s, 900, quartersFrom, to) : (await gate.closes(s, 3600, from - DAY, to)).filter(([t]) => t >= from));
for (const c of COINS) prices.set(c, (await coinbase.closes(`${c}-USD`, from - DAY, to)).filter(([t]) => t >= from));

if (said.days) await writeDays();
else await table();

function median(of: number[]): number | undefined {
  const a = [...of].sort((x, y) => x - y);
  const half = a.length >> 1;
  return a.length ? (a.length % 2 ? a[half] : (a[half - 1] + a[half]) / 2) : undefined;
}

interface End {
  fund: number;
  loan: number;
  /** What Blend's auctions took from the loan. */
  auction: number;
}
interface Tally {
  holds: number;
  loanSold: number;
  fundSold: number;
  /** What was left of 1,000 dollars at the end of the holds whose loan was not liquidated, and of those whose loan was. */
  lasted: End[];
  broke: End[];
}

function hold(setup: Parameters<typeof replay>[0], tape: PricePoint[], length: number, every: number): Tally {
  const r: Tally = { holds: 0, loanSold: 0, fundSold: 0, lasted: [], broke: [] };
  const costs = { borrow: 0n, supply: 0n, healthFactor: setup.health_factor };
  const at = new Map(tape.map((p, i) => [Number(p.timestamp), i]));
  for (let t = from; t + length <= to; t += every) {
    const [a, b] = [at.get(t), at.get(t + length)];
    if (a === undefined || b === undefined) throw new Error(`There is no price for ${new Date(t * 1000).toISOString()} or ${new Date((t + length) * 1000).toISOString()}`);
    const x = replay(setup, tape.slice(a, b + 1), 100, costs);
    const end = { fund: fromUnits(x.fund.at(-1)!), loan: fromUnits(x.loan.at(-1)!), auction: fromUnits(x.costs!.loan.penalty) };
    r.holds++;
    if (x.fund_liquidated !== undefined) r.fundSold++;
    if (x.loan_liquidated !== undefined) r.loanSold++;
    (x.loan_liquidated === undefined ? r.lasted : r.broke).push(end);
  }
  return r;
}

async function table() {
  const usd = (v?: number) => (v === undefined ? "-" : `$${Math.round(v).toLocaleString("en-US")}`);
  const mid = (x: End[]) => (x.length ? `${usd(median(x.map((y) => y.fund)))}, ${usd(median(x.map((y) => y.loan)))}` : "-");
  const loanWon = (x: End[]) => `${x.filter((y) => y.loan > y.fund).length} of ${x.length}`;
  const lens = await StressLens.connect(TESTNET);
  console.log(`${day(from)} to ${day(to)}. $1,000 on each side, held from every midnight UTC. SPY, QQQ, NVDA: Gate, hourly closes of the tokenized shares. XLM, BTC, ETH: Coinbase, 15-minute closes.\n`);
  for (const c of prices.keys()) {
    const p = prices.get(c)!;
    const gap = p.reduce((m, x, i) => (i ? Math.max(m, x[0] - p[i - 1][0]) : 0), 0);
    console.log(`${c}: ${p.length} closes, ${((p.at(-1)![1] / p[0][1] - 1) * 100).toFixed(1)}% over the year, longest gap ${gap / 60} minutes`);
  }
  console.log("\n| Fund | Held | Plain loan liquidated | Fund liquidated | Loan liquidated: left in fund, loan | Loan lasted: left in fund, loan | Loan ended higher, of all | No overlap: loan liquidated |");
  console.log("|---|---|---|---|---|---|---|---|");
  const took: string[] = [];
  for (const info of funds(TESTNET).filter((f) => f.version === 2 && prices.has(f.assetId))) {
    const setup = await lens.setup(info.id);
    const tape = tapeOf(prices.get(info.assetId)!);
    for (const days of [7, 30]) {
      const r = hold(setup, tape, days * DAY, DAY);
      const alone = hold(setup, tape, days * DAY, days * DAY);
      console.log(`| ${info.target}x ${info.assetId} | ${days} days | ${r.loanSold} of ${r.holds} | ${r.fundSold} | ${mid(r.broke)} | ${mid(r.lasted)} | ${loanWon([...r.lasted, ...r.broke])} | ${alone.loanSold} of ${alone.holds} |`);
      if (days === 30) took.push(`${info.target}x ${info.assetId} ${usd(median(r.broke.map((y) => y.auction)))}`);
    }
  }
  console.log(`\nBlend's auctions took from each loan they liquidated, 30 days, median: ${took.join(", ")}.`);
  await behind();
  console.log(`
What is left is the median. Read it with its limits:
- The holds overlap: each one shares most of its days with the next. Only the last column has holds that don't.
- Somebody levels the fund at every price: every hour for the shares, every 15 minutes for the coins. On testnet nobody has to.
- No interest, on either side. What Blend's auction takes is counted.
- It is one year. A fund that isn't liquidated can still lose most of its money.`);
}

/** How far a fund ends from a plain loan and from its multiple of each day's move, in dollars per $1,000, and what makes it. */
async function behind() {
  const usd = (v: number) => `${v < 0 ? "-" : "+"}$${Math.abs(v).toFixed(1)}`;
  const mid = (x: number[]) => usd(median(x) ?? NaN);
  const lens = await StressLens.connect(TESTNET);
  console.log("\nHeld 30 days, all holds, $1,000: the fund minus the other side.\n");
  console.log("| Fund | Minus a loan: median | Worst | Best | Of it fees | Of it rebalancing | Minus its daily multiple: median | Worst | The same, borrowing at 5% a year | Levelled, times |");
  console.log("|---|---|---|---|---|---|---|---|---|---|");
  for (const info of funds(TESTNET).filter((f) => f.version === 2 && prices.has(f.assetId))) {
    const setup = await lens.setup(info.id);
    const free = { ...setup, fee_bps: 0, crank_bps: 0, bounty_bps: 0 };
    const closes = prices.get(info.assetId)!;
    const tape = tapeOf(closes);
    const at = new Map(closes.map(([t], i) => [t, i]));
    const usdAt = (t: number) => closes[at.get(t)!][1];
    const rows = { loan: [] as number[], fees: [] as number[], path: [] as number[], daily: [] as number[], dear: [] as number[], levels: [] as number[] };
    for (let t = from; t + 30 * DAY <= to; t += DAY) {
      const part = tape.slice(at.get(t)!, at.get(t + 30 * DAY)! + 1);
      const run = (rules: typeof setup, borrow: bigint) => replay(rules, part, 100, { borrow, supply: 0n, healthFactor: rules.health_factor });
      const [real, noFees, dear] = [run(setup, 0n), run(free, 0n), run(setup, 500_000n)];
      const fund = fromUnits(real.fund.at(-1)!);
      const unpaid = fromUnits(noFees.fund.at(-1)!);
      const loan = fromUnits(real.loan.at(-1)!);
      let multiple = 1_000;
      for (let d = 0; d < 30; d++) multiple *= 1 + info.target * (usdAt(t + (d + 1) * DAY) / usdAt(t + d * DAY) - 1);
      rows.loan.push(fund - loan);
      rows.fees.push(fund - unpaid);
      rows.path.push(unpaid - loan);
      rows.daily.push(fund - multiple);
      rows.dear.push(fromUnits(dear.fund.at(-1)!) - multiple);
      rows.levels.push(real.cranks.length);
    }
    const cells = [mid(rows.loan), usd(Math.min(...rows.loan)), usd(Math.max(...rows.loan)), mid(rows.fees), mid(rows.path), mid(rows.daily), usd(Math.min(...rows.daily)), mid(rows.dear), median(rows.levels)];
    console.log(`| ${info.target}x ${info.assetId} | ${cells.join(" | ")} |`);
  }
  console.log(`
Each part is a median of its own, so they need not add up. Fees: 0.1% to the desk and 0.2% to the keeper of what a levelling
trades. Rebalancing: the fund buys after a rise and sells after a fall; a loan that is left alone does neither.`);
}

/** The steepest 24 hours of the year, and the 24 hours that rose the most and still ended within 1% of where they began. */
async function writeDays() {
  // the largest move of the whole year, from the longest series each exchange keeps
  const worst: string[] = [];
  for (const id of prices.keys()) {
    const year = SHARES.includes(id) ? (await gate.closes(id, 3600, from - DAY, to)).filter(([t]) => t >= from) : prices.get(id)!;
    const at = new Map(year.map(([t], i) => [t, i]));
    const moves = year.flatMap(([t, start]) => (at.has(t + DAY) ? [year[at.get(t + DAY)!][1] / start - 1] : []));
    worst.push(`  ${id}: { fell: ${Math.min(...moves).toFixed(4)}, rose: ${Math.max(...moves).toFixed(4)} },`);
  }
  const out = [...prices.keys()].map((coin) => {
    const c = prices.get(coin)!;
    const at = new Map(c.map(([t], i) => [t, i]));
    const all = c.flatMap(([t, start], i) => {
      const end = at.get(t + DAY);
      if (end === undefined) return [];
      const tape = c.slice(i, end + 1);
      return tape.length === 97 ? [{ tape, move: tape[96][1] / start - 1, high: Math.max(...tape.map((x) => x[1])) / start - 1 }] : [];
    });
    const fell = all.reduce((a, b) => (b.move < a.move ? b : a));
    const back = all.filter((x) => Math.abs(x.move) <= 0.01).reduce((a, b) => (b.high > a.high ? b : a));
    for (const [name, x] of [["fell", fell], ["spiked and turned back", back]] as const)
      console.log(`${coin} ${name}: ${new Date(x.tape[0][0] * 1000).toISOString().slice(0, 16)} UTC, ${(x.move * 100).toFixed(1)}%, highest ${(x.high * 100).toFixed(1)}%`);
    const list = (x: Close[]) => `{ from: ${x[0][0]}, usd: [${x.map((y) => y[1]).join(", ")}] }`;
    return `  ${coin}: {\n    fell: ${list(fell.tape)},\n    spiked: ${list(back.tape)},\n  },`;
  });
  writeFileSync(
    resolve(REPO, "packages/sdk/src/past-days.ts"),
    `/**
 * Two old days for the stress slider. Written by \`pnpm year --days\` on ${day(Date.now() / 1000)}, not by hand.
 * fell: the 24 hours in which it fell the most. spiked: the 24 hours in which it rose the most and still ended within 1% of
 * where it began. Public 15-minute closes:
 * SPY, QQQ, NVDA: the tokenized shares on Gate, ${day(quartersFrom)} to ${day(to)} (Gate keeps no more), ${gate.SOURCE}
 * XLM, BTC, ETH: Coinbase, ${day(from)} to ${day(to)}, ${coinbase.SOURCE}
 */
export interface PastDay {
  /** Unix seconds of the first price. The next ones follow every 15 minutes, 97 in all. */
  from: number;
  usd: number[];
}
export const PAST_DAYS: Record<string, { fell: PastDay; spiked: PastDay }> = {
${out.join("\n")}
};

/** The largest fall and the largest rise within any 24 hours from ${day(from)} to ${day(to)}: hourly closes for the shares, 15-minute closes for the coins. */
export const WORST_DAY: Record<string, { fell: number; rose: number }> = {
${worst.join("\n")}
};
`,
  );
  console.log("wrote packages/sdk/src/past-days.ts");
}
