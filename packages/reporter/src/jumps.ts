/**
 * After a split a share costs a fraction of what it did, and every open position would look won or lost. The perpetuals these
 * prices come from carry no share count that could be compared. So a market whose price jumps by more than a fifth from one
 * tick to the next gets no price any more, from anybody, until a person has looked:
 *
 *   node perps-ticks.mjs release NVDA 10     a ten-for-one split: from now on ten of the new shares are one of the old
 *   node perps-ticks.mjs release NVDA 1      the price really moved that far
 *
 * The signed price goes on without a break, as in the first version. `shares` in a tick tells what it is multiplied with.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { ShareStatus } from "@mochlos/sdk";
import { agree } from "./rule.js";
import type { Seen } from "./venues.js";

export const JUMP = "Paused: the price jumped by more than 20%";
interface State { last?: string; since?: number; factor: number; changes?: [number, number][]; told?: number }
type Told = Record<string, { factor: number; at: number }>;

const write = (file: string, what: object) => {
  writeFileSync(file + ".next", JSON.stringify(what));
  renameSync(file + ".next", file);
};
const read = <T>(file: string | undefined, none: T): T => (file && existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : none);

/** What a person decided. `factor` multiplies what was there before. */
export function release(file: string, ticker: string, factor: number, at: number) {
  if (!(factor > 0.001 && factor < 1_000)) throw new Error("How many of the new shares are one of the old? 1 when nothing was split.");
  write(file, { ...read<Told>(file, {}), [ticker]: { factor, at } });
}

export class JumpGuard {
  private readonly state: Record<string, State>;
  /** `file`: its memory. `told`: what a person decided, looked at every tick. */
  constructor(private readonly tickers: readonly string[], private readonly file?: string, private readonly told?: string) {
    this.state = read(file, {});
  }

  /** Takes the prices of a market that jumped out of every answer, before anybody signs. */
  apply(at: number, seen: Seen[]): ShareStatus {
    const status: ShareStatus = {}, told = read<Told>(this.told, {});
    for (const t of this.tickers) {
      const s = (this.state[t] ??= { factor: 1 }), news = told[t];
      if (news && news.at !== s.told) {
        s.told = news.at;
        s.factor *= news.factor;
        if (news.factor !== 1) (s.changes ??= []).push([at, s.factor]);
        s.last = s.since = undefined;
      }
      const here = seen.filter((x) => x.prices[t] !== undefined);
      if (s.factor !== 1) for (const x of here) x.prices[t] = (x.prices[t]! * BigInt(Math.round(s.factor * 1e9))) / 1_000_000_000n;
      const price = agree(here.map((x) => x.prices[t]!))?.price, last = s.last === undefined ? undefined : BigInt(s.last);
      if (price && last && (price > last ? price - last : last - price) * 5n > last) s.since ??= at;
      if (s.since === undefined) {
        if (price) s.last = String(price);
      } else for (const x of here) {
        delete x.prices[t];
        x.left[t] = JUMP;
      }
      status[t] = { factor: s.factor, changes: s.changes?.slice(), ...(s.since === undefined ? {} : { pausedSince: s.since, reason: JUMP }) };
    }
    if (this.file) write(this.file, this.state);
    return status;
  }
}
