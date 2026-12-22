/** Is testnet there at all? One cheap question, asked only when a read takes long. */
import { TESTNET } from "@mochlos/sdk";

export const DOWN = "Stellar testnet isn't answering.";

let last: { at: number; answer: Promise<boolean> } | undefined;

/** False when the RPC can't be reached within three seconds. Reads that wait together share one question. */
export function reachable(): Promise<boolean> {
  if (!last || Date.now() - last.at > 3000)
    last = {
      at: Date.now(),
      answer: fetch(TESTNET.rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
        signal: AbortSignal.timeout(3000),
      }).then(
        (r) => r.status < 500,
        () => false,
      ),
    };
  return last.answer;
}

/** The browser's own words for a dead line, in ours. */
export const plain = (e: Error) => (/failed to fetch|network ?error|load failed|timed? ?out|ECONN/i.test(e.message) ? new Error(DOWN) : e);

/** What went wrong with a call, in words for the screen. */
export const why = (e: unknown) => plain(e instanceof Error ? e : new Error(String(e))).message;
