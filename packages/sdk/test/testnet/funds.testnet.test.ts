/**
 * Real Stellar testnet: a fresh account buys USDC on the DEX, mints each
 * fund, checks leverage and NAV against its price, and redeems. No mocks.
 */
import { describe, expect, it } from "vitest";
import { Fund, funds, fromUnits, priced, TESTNET, tokenBalance, toUnits } from "../../src/index.js";
import { freshTrader, horizonTx, record } from "./helpers.js";

describe("leverage funds on testnet", () => {
  for (const info of funds(TESTNET)) {
    it(`${info.key}: mint at NAV, hold target leverage, redeem`, async (ctx) => {
      const t = await freshTrader();
      const fund = await Fund.connect(TESTNET, info, t.signer);
      const usdc = TESTNET.d.token_USDC;
      const cfg = await fund.config();
      const before = await fund.snapshot();
      if (!priced(before)) {
        // Reflector's testnet feed goes without a gold price for hours at times: the fund has to refuse until it is back
        expect(before.fresh).toBe(false);
        await expect(fund.mint(t.address, toUnits(20))).rejects.toMatchObject({ code: 1 });
        return ctx.skip(`no price for ${info.assetId} right now: it refused the buy`);
      }
      expect(before.fresh).toBe(true);

      const usdc0 = await tokenBalance(TESTNET, usdc, t.address);
      const minted = await fund.mint(t.address, toUnits(20));
      record(`${info.key}: mint with 20 USDC`, minted.txHash);
      expect((await horizonTx(minted.txHash)).successful).toBe(true);
      const shares = BigInt(minted.result);
      expect(await fund.balance(t.address)).toBe(shares);

      const s = await fund.snapshot();
      // the fund stays near target: new equity goes in at target leverage
      const lev = fromUnits(s.leverage);
      expect(Math.abs(lev)).toBeGreaterThan(fromUnits(cfg.band_lo));
      expect(Math.abs(lev)).toBeLessThan(fromUnits(cfg.band_hi));
      // shares were priced at NAV: value of new shares ~ 20 USDC less the 10 bps swap fee on the exposure
      const value = (fromUnits(shares) * fromUnits(s.nav_per_share));
      expect(value).toBeGreaterThan(19.85);
      expect(value).toBeLessThan(20.01);

      const red = await fund.redeem(t.address, shares);
      record(`${info.key}: redeem all shares`, red.txHash);
      const out = fromUnits(BigInt(red.result));
      expect(out).toBeGreaterThan(19.7);
      expect(await fund.balance(t.address)).toBe(0n);
      const usdc1 = await tokenBalance(TESTNET, usdc, t.address);
      expect(fromUnits(usdc0 - usdc1)).toBeLessThan(0.3); // round trip costs two swap fees
    });
  }
});
