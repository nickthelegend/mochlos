import { xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { whyRefused } from "../../src/index.js";

/** The last diagnostic event of f9083cb2…, a note bought as Reflector published its 10:30 price on Dec 22 2026. */
const REAL = "AAAAAAAAAAAAAAAAAAAAAgAAAAAAAAACAAAADwAAAA5ob3N0X2ZuX2ZhaWxlZAAAAAAAAgAAAAMAAAAFAAAAAQ==";

describe("a refused transaction says why", () => {
  it("a price published while sending", () => {
    const e = whyRefused([xdr.DiagnosticEvent.fromXDR(REAL, "base64")], {});
    expect(e.message).toBe("The price moved while this was being sent. Nothing changed; try again.");
    expect(e.raw).toContain("host_fn_failed");
  });
  it("no diagnostics from the RPC", () => {
    expect(whyRefused(undefined, {}).message).toBe("Testnet refused this transaction. Nothing changed; try again.");
  });
});
