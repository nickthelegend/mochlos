// Testnet turns questions away while it has too many of them. A small server on this computer says what testnet says then, and
// counts how often it is asked. Copyright (c) 2026 Nivesh Gajengi. MIT License.
import http from "node:http";
import { Keypair, SorobanDataBuilder, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractHandle, FUND_ERRORS, isBusy, keypairSigner, PatientServer, rpcServer, SentError, TESTNET, type MochlosNetwork } from "../../src/index.js";

const BUSY = "Testnet is busy. Try again in a moment.";
const FULL = { error: { code: -32000, message: "preflight queue full; retry later" } };
const me = Keypair.random();
const account = xdr.LedgerEntryData.account(
  new xdr.AccountEntry({ accountId: me.xdrPublicKey(), balance: 100_000_000_000n, seqNum: 7n, numSubEntries: 0, inflationDest: null, flags: 0, homeDomain: "", thresholds: new Uint8Array(4), signers: [], ext: xdr.AccountEntryExt.v0() }),
);
const HERE = { result: { latestLedger: 9, entries: [{ key: xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: me.xdrPublicKey() })).toXdr("base64"), xdr: account.toXdr("base64"), lastModifiedLedgerSeq: 1 }] } };
const YES = { result: { latestLedger: 9, minResourceFee: "4711", transactionData: new SorobanDataBuilder().build().toXdr("base64"), events: [], results: [{ auth: [], xdr: xdr.ScVal.scvU32(7).toXdr("base64") }] } };
const no = (error: string) => ({ result: { latestLedger: 9, error, events: [] } });

/** What it says to each question, one after the other; the last one for ever. A number is an HTTP status, and 0 hangs up without an answer. */
let says: Record<string, (object | number)[]>, asked: Record<string, number>, sent: string[], srv: http.Server, net: MochlosNetwork, n = 0;
beforeEach(async () => {
  asked = {};
  sent = [];
  srv = http.createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d)).on("end", () => {
      const { id, method, params } = JSON.parse(b), list = says[method]!;
      asked[method] = (asked[method] ?? 0) + 1;
      if (method === "sendTransaction") sent.push(params.transaction);
      const a = list.length > 1 ? list.shift()! : list[0]!;
      if (a === 0) return void req.socket.destroy();
      res.writeHead(typeof a === "number" ? a : 200, { "content-type": "application/json" }).end(typeof a === "number" ? "" : JSON.stringify({ jsonrpc: "2.0", id, ...a }));
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const at = `http://127.0.0.1:${(srv.address() as { port: number }).port}`, real = fetch;
  net = { ...TESTNET, rpcUrl: `https://testnet-${++n}.test/` };
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => real(String(url).replace(net.rpcUrl, at), init));
  rpcServer(net).waits = [1, 1, 1, 1];
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  srv.closeAllConnections();
  srv.close();
});
const fund = () => ContractHandle.connect(net, Object.entries(TESTNET.d).find(([k]) => k.startsWith("stock_fund_"))![1] as string, FUND_ERRORS, keypairSigner(me, net.passphrase));
const caller = me.publicKey();
const cost = async () => (await fund()).cost("rebalance", { caller });

describe("before a payment", () => {
  it("busy twice, then it answers: asked three times, sent once", async () => {
    says = { getLedgerEntries: [FULL, 503, HERE], simulateTransaction: [FULL, 429, YES], sendTransaction: [{ result: { status: "ERROR", latestLedger: 9 } }] };
    await expect((await fund()).write("rebalance", { caller })).rejects.toThrow("sendTransaction ERROR");
    // the account once more for its XLM
    expect(asked).toEqual({ getLedgerEntries: 4, simulateTransaction: 3, sendTransaction: 1 });
  });
  it("busy for ever: five times, then in our words, and nothing is sent", async () => {
    for (const full of [FULL, no("preflight queue full; retry later"), 504, { error: { code: -32004, message: "too slow" } }]) {
      asked = {};
      says = { getLedgerEntries: [HERE], simulateTransaction: [full] };
      await expect((await fund()).write("rebalance", { caller })).rejects.toMatchObject({ message: BUSY });
      expect(asked).toEqual({ getLedgerEntries: 1, simulateTransaction: 5 });
    }
  });
  it("busy for ever is never \"Account not found\"", async () => {
    says = { getLedgerEntries: [FULL] };
    await expect(cost()).rejects.toMatchObject({ message: BUSY });
    expect(asked).toEqual({ getLedgerEntries: 5 });
    asked = {};
    says = { getLedgerEntries: [{ result: { latestLedger: 9, entries: [] } }] };
    await expect(cost()).rejects.toThrow(`Account not found: ${me.publicKey()}`);
    expect(asked).toEqual({ getLedgerEntries: 1 });
  });
  it("a contract's refusal is an answer: asked once, also when it says 503", async () => {
    for (const [text, why] of [
      ["HostError: Error(Contract, #5)", FUND_ERRORS[5]],
      ["HostError: Error(Contract, #503)\n\nEvent log (newest first):\n   0: data:[\"retry later\", 429, 50300000]", "contract error #503"],
    ] as const) {
      asked = {};
      says = { getLedgerEntries: [HERE], simulateTransaction: [no(text)] };
      await expect(cost()).rejects.toMatchObject({ message: why });
      expect(asked).toEqual({ getLedgerEntries: 1, simulateTransaction: 1 });
    }
  });
});

describe("when a payment is sent", () => {
  const status = (status: string) => ({ result: { status, latestLedger: 9 } });
  const LATER = status("TRY_AGAIN_LATER"), LIMIT = { error: { code: -32098, message: "rpc queue for sendTransaction surpassed queue limit of 100 requests" } };
  /** Signs once and sends; the server gives these answers to its offers. */
  const send = async (offers: (object | number)[]) => {
    asked = {};
    sent = [];
    says = { getLedgerEntries: [HERE], simulateTransaction: [YES], sendTransaction: [...offers], getTransaction: [status("NOT_FOUND")] };
    const e = await (await fund()).write("rebalance", { caller }).catch((e: unknown) => e);
    // whatever it says, only the very same signed transaction was ever offered
    expect([new Set(sent).size, asked.simulateTransaction], JSON.stringify(offers)).toEqual([1, 1]);
    return e;
  };
  beforeEach(() => {
    const wait = setTimeout, now = Date.now;
    vi.stubGlobal("setTimeout", (f: () => void, ms: number) => wait(f, ms === 2000 || ms === 1500 ? 1 : ms)); // between two offers, and two looks
    vi.spyOn(Date, "now").mockImplementation(() => now() + 60_000 * (asked.getTransaction ?? 0)); // each look at the ledger takes a minute
  });

  it("every offer turned away: nothing can land, so it may be tried again", async () => {
    for (const [offers, times] of [[[LATER], 1], [[429], 5], [[LIMIT], 5], [[FULL], 5], [[FULL, 429, LATER], 3]] as [(object | number)[], number][]) {
      expect(await send(offers), JSON.stringify(offers)).toMatchObject({ name: "MochlosError", message: BUSY });
      expect([sent.length, asked.getTransaction]).toEqual([times, undefined]);
    }
  });
  it("one offer without an answer, or taken: it may have gone through, with its hash, and never \"try again\"", async () => {
    // [answers, offers, whether the ledger was asked about it]
    for (const [offers, times, looked] of [
      [[0], 5, false], [[502], 5, false], [[503], 5, false], [[504], 5, false],
      [[0, FULL], 5, false], [[429, 429, 429, 429, 504], 5, false],
      [[0, LATER], 2, true], [[504, status("ERROR")], 2, true],
      [[status("PENDING")], 1, true], [[FULL, status("PENDING")], 2, true], [[0, status("DUPLICATE")], 2, true],
    ] as [(object | number)[], number, boolean][]) {
      const e = (await send(offers)) as SentError, why = JSON.stringify(offers);
      expect(e, why).toBeInstanceOf(SentError);
      expect(e.message, why).toBe("Testnet stopped answering. It may have gone through. Check before sending again.");
      expect(e.hash, why).toBe(Buffer.from(TransactionBuilder.fromXDR(sent[0]!, net.passphrase).hash()).toString("hex"));
      expect([sent.length, !!asked.getTransaction], why).toEqual([times, looked]);
    }
  });
});

describe("a read", () => {
  it("has the same patience", async () => {
    says = { simulateTransaction: [FULL, FULL, FULL, FULL, YES] };
    expect(await (await fund()).read("decimals", {}, { alone: true })).toBe(7);
    expect(asked).toEqual({ simulateTransaction: 5 });
  });
  it("many together that find it busy for ever ask five times, not five times each", async () => {
    says = { simulateTransaction: [FULL] };
    const h = await fund(), all = await Promise.allSettled(Array.from({ length: 24 }, () => h.read("decimals")));
    expect(new Set(all.map((r) => r.status === "rejected" && (r.reason as Error).message))).toEqual(new Set([BUSY]));
    expect(asked).toEqual({ simulateTransaction: 5 });
  });
});

it("waits about eight seconds in all", () => {
  expect(new PatientServer(TESTNET.rpcUrl).waits).toEqual([500, 1000, 2000, 4000]);
});

it("a number in a text is never busy", () => {
  for (const e of ["Error(Contract, #503)", "it costs 429 XLM", new Error("sold 503 of 504"), { code: 503, message: "x" }, { code: -32602, message: "invalid" }, { response: { status: 500 } }, undefined, null]) expect(isBusy(e), JSON.stringify(e)).toBe(false);
  for (const e of [FULL.error, { code: -32004 }, "preflight queue full", "rpc queue for simulateTransaction surpassed queue limit of 100 requests", new Error("sendTransaction TRY_AGAIN_LATER: [null,null]"), { response: { status: 429 } }, new Error("Retry later")]) expect(isBusy(e), JSON.stringify(e)).toBe(true);
});
