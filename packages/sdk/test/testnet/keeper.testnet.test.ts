/**
 * What the browser keeper does, from a fresh account: scan, crank every open fund that pays,
 * and check on chain that the caller received exactly the bounty the fund reported.
 * When no paid crank is open this minute, the scan is still checked and the crank test is skipped.
 */
import { describe, expect, it } from "vitest";
import { funds, receipt, runJob, scan, TESTNET, tokenBalance, toUnits } from "../../src/index.js";
import { freshTrader, record } from "./helpers.js";

describe("keeper on testnet", () => {
  it("reads every fund and agrees with its own quote", async () => {
    const jobs = await scan(TESTNET);
    for (const info of funds(TESTNET)) {
      const j = jobs.find((x) => x.target === info.key)!;
      expect(j.error).toBeUndefined();
      expect(j.action === "none").toBe(j.crank!.due === "none");
      if (j.action === "none") expect(j.bounty).toBe(0);
    }
  });

  it("cranks an open fund and is paid the bounty", async (ctx) => {
    const job = (await scan(TESTNET)).filter((j) => j.fund?.version === 2 && j.action !== "none").sort((a, b) => b.bounty - a.bounty)[0];
    if (!job) return ctx.skip("no paid crank is open right now");
    const t = await freshTrader();
    const usdc = TESTNET.d.token_USDC;
    const before = await tokenBalance(TESTNET, usdc, t.address);
    const done = await runJob(TESTNET, t.signer, job);
    record(`${job.target}: a fresh keeper cranks it for the bounty`, done.txHash);
    const paid = await receipt(TESTNET, done.txHash);
    expect(paid).not.toBeNull();
    expect(paid!.bounty).toBeGreaterThan(0);
    expect((await tokenBalance(TESTNET, usdc, t.address)) - before).toBe(toUnits(paid!.bounty.toFixed(7)));
    const target = Math.abs(job.fund!.target);
    expect(Math.abs(paid!.after - target)).toBeLessThan(Math.abs(paid!.before - target));
  });
});
