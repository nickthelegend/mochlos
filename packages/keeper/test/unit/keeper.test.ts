/** Our own keeper is the last to act: what it leaves to others, in what order it works, and what it says about itself. */
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { funds, TESTNET, type CrankView, type Job } from "@mochlos/sdk";
import { describe, expect, it } from "vitest";
import { health, inOrder, leftUntil, watched, type Shift } from "../../src/keeper.js";
import { copyOfKeeper } from "./copy.js";

const NOW = 1_800_000_000;
const HOUR = 3_600;
const info = funds(TESTNET)[0];
/** `ago`: seconds since its last levelling. It is due `period` seconds after that. */
const fund = (due: CrankView["due"], ago: number, action: Job["action"] = due === "ripcord" ? "ripcord" : due === "none" ? "none" : "rebalance", period = 600): Job => ({
  id: `${due}-${action}`,
  target: info.key,
  label: info.name,
  why: "",
  action,
  bounty: 0.01,
  fund: info,
  crank: { due, last: BigInt(NOW - ago), next: BigInt(NOW - ago + period) } as CrankView,
});
const note: Job = { id: "note-1", target: "note 1", label: "Note #1", why: "", action: "settle", bounty: 0 };

describe("work that is left to others", () => {
  it("is a fund inside its band, until it has been due for an hour", () => {
    expect(leftUntil(fund("schedule", 11 * 60), HOUR, NOW)).toBe(NOW - 60 + HOUR);
    expect(leftUntil(fund("schedule", 600 + HOUR - 1), HOUR, NOW)).toBe(NOW + 1);
    expect(leftUntil(fund("schedule", 600 + HOUR), HOUR, NOW)).toBeUndefined();
  });
  it("is a stock fund too, which is due only after a day", () => {
    const daily = (ago: number) => fund("schedule", ago, "rebalance", 24 * HOUR);
    expect(leftUntil(daily(24 * HOUR + 60), HOUR, NOW)).toBe(NOW - 60 + HOUR);
    expect(leftUntil(daily(25 * HOUR), HOUR, NOW)).toBeUndefined();
  });
  it("is never a fund outside its band, one in an emergency, or a note", () => {
    for (const j of [fund("band", 60), fund("ripcord", 60), fund("none", 60, "unwind"), note]) expect(leftUntil(j, HOUR, NOW)).toBeUndefined();
  });
  it("is nothing at all for a keeper that works for its pay", () => {
    expect(leftUntil(fund("schedule", 11 * 60), 0, NOW)).toBeUndefined();
  });
});

it("works on danger first, then on notes, then on the rest", () => {
  const jobs = [fund("none", 0), fund("schedule", HOUR), fund("band", 0), note, fund("ripcord", 0)];
  expect(inOrder(jobs).map((j) => j.id)).toEqual(["ripcord-ripcord", "note-1", "band-rebalance", "none-none", "schedule-rebalance"]);
});

describe("what it says about itself", () => {
  const well: Shift = { account: "G…", since: NOW * 1000 - 9e6, looked: NOW * 1000 - 30_000, xlm: 9_998.5, sent: 12, trouble: [] };
  it("is how much XLM is left, while it works", () => {
    expect(health(well, NOW * 1000)).toMatchObject({ code: 200, body: { ok: true, xlm_left: 9_998.5, sent: 12 } });
  });
  it("is the reason when its account has run dry", () => {
    const error = "Paused: 0.40 XLM left. Too dear today: 12.00 XLM in fees.";
    expect(health({ ...well, xlm: 0.4, error }, NOW * 1000)).toMatchObject({ code: 503, body: { ok: false, xlm_left: 0.4, error } });
  });
  it("is which notes it still watches, and when they end", () => {
    const act = (target: string, ends?: number, tx?: string) => ({ at: "", target, check: "Not expired yet", action: "none" as const, detail: "", ends, tx });
    const notes = watched([act("XLM3L"), act("note 47", NOW + 600), act("note 1008", NOW - 60, "00"), act("note 46", NOW)]);
    expect(notes).toEqual([
      { note: "note 46", ends: "2027-01-15T08:00:00.000Z", now: "Not expired yet" },
      { note: "note 47", ends: "2027-01-15T08:10:00.000Z", now: "Not expired yet" },
    ]);
    expect(health({ ...well, notes }, NOW * 1000).body.notes).toBe(notes);
  });
  it("is that it hangs, when no pass ends any more", () => {
    expect(health({ ...well, looked: NOW * 1000 - 301_000 }, NOW * 1000)).toMatchObject({ code: 503, body: { ok: false, error: expect.stringContaining("five minutes") } });
    expect(health({ ...well, looked: undefined, since: NOW * 1000 - 301_000 }, NOW * 1000).code).toBe(503);
  });
});

it("refuses half a setup before it touches a key", () => {
  const cli = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "src/keeper-cli.ts", ...args], { cwd: fileURLToPath(new URL("../..", import.meta.url)), encoding: "utf8" });
  for (const [args, why] of [[["--loop", "soon"], "--loop needs a whole number"], [["--health", "5261"], "--health needs --loop"], [["--lop", "60"], "Unknown option"]] as const) {
    const r = cli(...args);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(why);
    expect(r.stdout).toBe("");
  }
}, 60_000);

it("sends without a repo around it to write its log in, as on the server", () => {
  const { root, keeper } = copyOfKeeper();
  const sent = `(await import("./src/keeper.ts")).log({ at: "", target: "note 1", check: "", action: "settle", detail: "", tx: "00" }, false)`;
  const r = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", sent], { cwd: keeper, encoding: "utf8" });
  rmSync(root, { recursive: true, force: true });
  expect(r.stderr).toBe("");
}, 60_000);
