/**
 * "What if the price moved this far?" for the lever you can pull. A straight run of small price
 * steps goes through `replay`, the same integer math the fund contract runs (band, ripcord, crank
 * and swap fees), so the fund's value, its cranks and the loan's end are the contract's, not a guess.
 */
import { fromUnits, replay, type StressSetup } from "@mochlos/sdk";

/** One step is a quarter of a percent of the starting price. */
const STEP = 0.0025;
const REACH = 160;
export const MAX_MOVE = STEP * REACH;

export interface WhatIf {
  /** Price move of the asset, -0.2 = down 20%. */
  move: number;
  /** Value now of 1 put in, in the fund and in a plain loan with the same leverage. */
  fund: number;
  loan: number;
  /** Leverage over target minus 1: what tips the beam. */
  fundDrift: number;
  loanDrift: number;
  loanDead: boolean;
  /** Times the fund has been levelled on the way here. */
  cranks: number;
}

export interface Sim {
  at(move: number): WhatIf;
  /** The move that liquidates the loan, signed. */
  breaks: number;
}

const START = 1_000;

function side(setup: StressSetup, dir: 1 | -1): WhatIf[] {
  const p0 = 1_000_000_000_000n;
  // every point has the same timestamp: only the band and the ripcord can call for a crank
  const tape = Array.from({ length: REACH + 1 }, (_, i) => ({ price: (p0 * BigInt(10_000 + dir * i * 25)) / 10_000n, timestamp: 0n }));
  const r = replay(setup, tape, 100);
  const target = fromUnits(setup.target);
  const dead = r.loan_liquidated ?? Infinity;
  return tape.map((_, i) => {
    const move = dir * i * STEP;
    const nav = setup.long ? 1 + target * move : 1 - target * move;
    const lev = nav > 0 ? (target * (1 + move)) / nav : Infinity;
    return {
      move,
      fund: fromUnits(r.fund[i]) / START,
      loan: fromUnits(r.loan[i]) / START,
      fundDrift: fromUnits(r.leverage[i]) / target - 1,
      loanDrift: lev / target - 1,
      loanDead: i >= dead,
      cranks: r.cranks.filter((c) => c <= i).length,
    };
  });
}

export function whatIf(setup: StressSetup): Sim {
  const up = side(setup, 1);
  const down = side(setup, -1);
  const bad = setup.long ? down : up;
  return {
    at(move) {
      const i = Math.min(REACH, Math.round(Math.abs(move) / STEP));
      return (move < 0 ? down : up)[i];
    },
    breaks: bad.find((x) => x.loanDead)?.move ?? (setup.long ? -MAX_MOVE : MAX_MOVE),
  };
}
