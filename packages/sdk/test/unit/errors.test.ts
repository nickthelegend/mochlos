import { readFileSync } from "node:fs";
import { xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { DESK_ERRORS, explain, FUND_ERRORS, Refused, TESTNET, whyRefused } from "../../src/index.js";

/** The last diagnostic event of f9083cb2…, a note bought as Reflector published its 10:30 price on Dec 22 2026. */
const REAL = "AAAAAAAAAAAAAAAAAAAAAgAAAAAAAAACAAAADwAAAA5ob3N0X2ZuX2ZhaWxlZAAAAAAAAgAAAAMAAAAFAAAAAQ==";

describe("a refused transaction says why", () => {
  it("a price published while sending", () => {
    const e = whyRefused([xdr.DiagnosticEvent.fromXDR(REAL, "base64")], {});
    expect(e.message).toBe("Somebody else was faster, or the price moved. Nothing changed; try again.");
    expect(e.raw).toContain("host_fn_failed");
  });
  it("no diagnostics from the RPC", () => {
    expect(whyRefused(undefined, {}).message).toBe("Testnet refused this transaction. Nothing changed; try again.");
  });
  it("names the contract that refused: a buy the desk could not fill is not about the band", () => {
    const real = JSON.parse(readFileSync(new URL("./fixtures/desk-short.json", import.meta.url), "utf8")) as { error: string; events: string[] };
    const refused = new Refused(real.error, real.events.map((e) => xdr.DiagnosticEvent.fromXDR(e, "base64")));
    const tableOf = (id: string) => (id === TESTNET.d.v2_desk ? DESK_ERRORS : undefined);
    expect(explain(refused, FUND_ERRORS, tableOf)).toMatchObject({ message: "The swap desk ran short. Try a smaller amount.", code: 5 });
    // the same number from the fund itself keeps the fund's meaning
    expect(explain(new Refused(real.error, []), FUND_ERRORS, tableOf).message).toBe(FUND_ERRORS[5]);
  });
});

it("a call that needs more than its simulation said was overtaken too", () => {
  for (const text of ["operation byte-write resources exceeds amount specified", "operation instructions exceeds amount specified"])
    expect(whyRefused([{ event: { topics: [{ symbol: "error" }, { error: { budget: "exceeded_limit" } }], data: { vec: [{ string: text }] } } }], {}).message, text).toMatch(/^Somebody else was faster/);
});
