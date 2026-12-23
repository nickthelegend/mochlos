/**
 * Stress replay. `StressLens` asks the contract; `replay` is the same integer
 * math in TypeScript, so a slider can move at 60 fps and then be checked
 * against the contract (`sameReplay`). Mirrors contracts/stress/src/lib.rs.
 *
 * The contract leaves out interest and what a liquidation costs. `replay` adds both when it is given the pool's
 * `LoanCosts`: interest at today's rates, and Blend's auction, after which the loan lives on, smaller.
 */
import { accrue, auction, type LoanCosts } from "./blend.js";
import { ContractHandle } from "./chain.js";
import type { MochlosNetwork } from "./network.js";
import type { PricePoint } from "./oracle.js";
import type { PastDay } from "./past-days.js";

const S7 = 10_000_000n;
const BPS = 10_000n;
/** Dollars both sides start with, 7 decimals. */
export const STRESS_START = 1_000n * S7;

export interface StressSetup {
  long: boolean;
  target: bigint;
  band_lo: bigint;
  band_hi: bigint;
  ripcord: bigint;
  bounty_bps: number;
  crank_bps: number;
  period: bigint;
  min_drift_bps: number;
  fee_bps: number;
  health_factor: bigint;
  liquidation: bigint;
}

export interface Replay {
  times: bigint[];
  path: bigint[];
  fund: bigint[];
  leverage: bigint[];
  loan: bigint[];
  cranks: number[];
  bounties: bigint;
  loan_liquidated?: number;
  fund_liquidated?: number;
  /** Only with `LoanCosts`: dollars each side paid, interest net of what its collateral earned. */
  costs?: { fund: Costs; loan: Costs };
}

export interface Costs {
  interest: bigint;
  penalty: bigint;
}

function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}
const mulDiv = (a: bigint, b: bigint, c: bigint) => floorDiv(a * b, c);
const mulDivCeil = (a: bigint, b: bigint, c: bigint) => -floorDiv(-(a * b), c);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const abs = (a: bigint) => (a < 0n ? -a : a);

interface Pos {
  exposure: bigint;
  cash: bigint;
}

/** Replays `tape` (oldest first) with every return multiplied by amp/100. With `LoanCosts`, both sides pay them. */
export function replay(s: StressSetup, tape: PricePoint[], amp: number, c?: LoanCosts): Replay {
  if (!Number.isInteger(amp) || amp < 100 || amp > 5_000) throw new Error("amp must be 100..5000");
  if (tape.length < 2) throw new Error("not enough price history");
  const nav = (p: Pos) => (s.long ? p.exposure - p.cash : p.cash - p.exposure);
  const healthy = (p: Pos) => {
    const [coll, debt] = s.long ? [p.exposure, p.cash] : [p.cash, p.exposure];
    return nav(p) > 0n && mulDiv(coll, s.health_factor, S7) >= debt;
  };
  const leverage = (p: Pos) => (nav(p) > 0n ? mulDiv(p.exposure, S7, nav(p)) : 0n);
  const due = (lev: bigint, since: bigint): "ripcord" | "crank" | null => {
    if (lev >= s.ripcord) return "ripcord";
    if (lev < s.band_lo || lev > s.band_hi) return "crank";
    if (since >= s.period && (abs(lev - s.target) * BPS) / s.target >= BigInt(s.min_drift_bps)) return "crank";
    return null;
  };
  const fee = BPS - BigInt(s.fee_bps);
  const crank = (p: Pos, kind: "ripcord" | "crank"): [Pos, bigint] => {
    const n = nav(p);
    const want = mulDiv(n, s.target, S7);
    const grow = p.exposure < want;
    const trade = grow ? want - p.exposure : p.exposure - want;
    const bounty = kind === "ripcord" ? mulDiv(n, BigInt(s.bounty_bps), BPS) : mulDiv(trade, BigInt(s.crank_bps), BPS);
    const out = mulDiv(trade, fee, BPS);
    if (s.long) return [grow ? { exposure: p.exposure + out, cash: p.cash + trade + bounty } : { exposure: p.exposure - trade, cash: p.cash - out + bounty }, bounty];
    return [grow ? { exposure: p.exposure + trade, cash: p.cash + out - bounty } : { exposure: p.exposure - trade, cash: p.cash - mulDivCeil(trade, BPS, fee) - bounty }, bounty];
  };

  const paid = { fund: { interest: 0n, penalty: 0n }, loan: { interest: 0n, penalty: 0n } };
  /** The time since the last price, in interest: the collateral earns it, the debt owes it. */
  const age = (p: Pos, seconds: bigint, bill: Costs): Pos => {
    if (!c) return p;
    const q = s.long ? { exposure: accrue(p.exposure, c.supply, seconds), cash: accrue(p.cash, c.borrow, seconds) } : { exposure: accrue(p.exposure, c.borrow, seconds), cash: accrue(p.cash, c.supply, seconds) };
    bill.interest += nav(p) - nav(q);
    return q;
  };
  /** Blend's auction on a loan past its line, at this price. */
  const sold = (p: Pos, bill: Costs): Pos => {
    const [coll, debt] = s.long ? [p.exposure, p.cash] : [p.cash, p.exposure];
    const a = auction(coll, debt, s.health_factor);
    bill.penalty += a.penalty;
    return s.long ? { exposure: a.collateral, cash: a.debt } : { exposure: a.debt, cash: a.collateral };
  };

  const exposure = mulDiv(STRESS_START, s.target, S7);
  const start: Pos = { exposure, cash: s.long ? exposure - STRESS_START : exposure + STRESS_START };
  let fund = start;
  let loan = start;
  let fundNav = STRESS_START;
  let loanNav = STRESS_START;
  let lev = s.target;
  let level = S7;
  let lastPrice = tape[0].price;
  let lastCrank = tape[0].timestamp;
  let lastTime = tape[0].timestamp;
  const r: Replay = { times: [tape[0].timestamp], path: [level], fund: [fundNav], leverage: [lev], loan: [loanNav], cranks: [], bounties: 0n };
  for (let i = 1; i < tape.length; i++) {
    const p = tape[i];
    const ret = mulDiv(p.price - lastPrice, S7 * BigInt(amp), lastPrice * 100n);
    const growth = max(S7 + ret, S7 / 20n);
    lastPrice = p.price;
    level = mulDiv(level, growth, S7);
    const seconds = p.timestamp - lastTime;
    lastTime = p.timestamp;
    // without costs a liquidated side stops, as in the contract; with them it goes on with what the auction left
    if (r.loan_liquidated === undefined || (c && loanNav > 0n)) {
      loan = age({ ...loan, exposure: mulDiv(loan.exposure, growth, S7) }, seconds, paid.loan);
      if (!healthy(loan)) {
        r.loan_liquidated ??= i;
        if (c) loan = sold(loan, paid.loan);
      }
      loanNav = max(nav(loan), 0n);
    }
    if (r.fund_liquidated === undefined || (c && fundNav > 0n)) {
      fund = age({ ...fund, exposure: mulDiv(fund.exposure, growth, S7) }, seconds, paid.fund);
      if (c && !healthy(fund)) {
        r.fund_liquidated ??= i;
        fund = sold(fund, paid.fund);
      }
      if (!healthy(fund)) {
        r.fund_liquidated ??= i;
        fundNav = max(nav(fund), 0n);
        lev = 0n;
      } else {
        lev = leverage(fund);
        const d = due(lev, p.timestamp - lastCrank);
        if (d) {
          const [q, bounty] = crank(fund, d);
          fund = q;
          r.bounties += bounty;
          lastCrank = p.timestamp;
          lev = leverage(fund);
          r.cranks.push(i);
        }
        fundNav = nav(fund);
      }
    }
    r.times.push(p.timestamp);
    r.path.push(level);
    r.fund.push(fundNav);
    r.leverage.push(lev);
    r.loan.push(loanNav);
  }
  if (c) r.costs = paid;
  return r;
}

/** True when both replays agree on every number. */
export function sameReplay(a: Replay, b: Replay): boolean {
  const key = (r: Replay) =>
    [r.times, r.path, r.fund, r.leverage, r.loan, r.cranks].map((x) => x.map(String).join(",")).join("|") + `|${r.bounties}|${r.loan_liquidated ?? "-"}|${r.fund_liquidated ?? "-"}`;
  return key(a) === key(b);
}

/**
 * Whether the contract's answer is what this tape gives. Reflector drops its oldest price each time it publishes, so the
 * contract may start later than a tape read some minutes ago: only the prices it still had are compared, all of them.
 */
export function agrees(setup: StressSetup, tape: PricePoint[], amp: number, onChain: Replay): boolean {
  const kept = tape.slice(-onChain.times.length);
  return kept.length > 1 && sameReplay(replay(setup, kept, amp), onChain);
}

export interface TapeWindow {
  /** Unix seconds of the last point; 0 = the latest price. */
  end: number;
  /** Seconds between points, a multiple of 300. */
  step: number;
  points: number;
}
/** Reflector testnet keeps about 22 hours: 88 points, 15 minutes apart. */
export const DAY_TAPE: TapeWindow = { end: 0, step: 900, points: 88 };

/** A stored day as the replay takes it: 15 minutes apart, with Reflector's 14 decimals. */
export const pastTape = (d: PastDay): PricePoint[] => d.usd.map((usd, i) => ({ timestamp: BigInt(d.from + i * 900), price: BigInt(Math.round(usd * 1e14)) }));

export class StressLens {
  private constructor(readonly h: ContractHandle) {}
  static async connect(net: MochlosNetwork) {
    return new StressLens(await ContractHandle.connect(net, net.d.stress, STRESS_ERRORS));
  }
  setup(fund: string) {
    return this.h.read<StressSetup>("setup", { fund });
  }
  /** Oldest first. */
  async tape(fund: string, w: TapeWindow = DAY_TAPE): Promise<PricePoint[]> {
    const r = await this.h.read<PricePoint[]>("tape", { fund, end: BigInt(w.end), step: BigInt(w.step), points: w.points }, { alone: true });
    return r.map((p) => ({ price: BigInt(p.price), timestamp: BigInt(p.timestamp) }));
  }
  async replay(fund: string, amp: number, w: TapeWindow = DAY_TAPE): Promise<Replay> {
    const r = await this.h.read<Replay>("replay", { fund, end: BigInt(w.end), step: BigInt(w.step), points: w.points, amp }, { alone: true });
    // the contract's empty Option arrives as null; the rest of the code uses undefined
    return { ...r, loan_liquidated: r.loan_liquidated ?? undefined, fund_liquidated: r.fund_liquidated ?? undefined };
  }
}

const STRESS_ERRORS: Record<number, string> = {
  1: "Bad stress settings",
  2: "Reflector serves no history for this window",
  3: "That contract is not a Mochlos fund",
};
