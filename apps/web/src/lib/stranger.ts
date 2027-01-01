/** An account made in this tab for trying to cheat. Its key is kept nowhere, and the visitor's own wallet is never asked. */
import { useCallback, useRef, useState } from "react";
import { Cheater, NobodyThere, type Answer, type Cheat } from "@mochlos/sdk";
import { NET } from "./chain";
import { why } from "./net";
import { TICKS, TRADE_ID } from "./ticks";

type Busy = "account" | "send" | "ledger";
const BUSY: Record<Busy, string> = { account: "Making an account…", send: "Sending…", ledger: "Waiting for the ledger…" };

export function useStranger() {
  const [busy, setBusy] = useState<Busy>();
  const [error, setError] = useState<Error>();
  const who = useRef<Promise<Cheater>>(undefined);
  const attempt = useCallback(async (way: Cheat): Promise<Answer | undefined> => {
    setError(undefined);
    setBusy(who.current ? "send" : "account");
    try {
      who.current ??= Cheater.start(NET, TICKS, TRADE_ID);
      const me = await who.current.catch((e: unknown) => {
        who.current = undefined;
        throw e;
      });
      setBusy("send");
      return await me.attempt(way, () => setBusy("ledger"));
    } catch (e) {
      setError(e instanceof NobodyThere ? e : new Error(why(e)));
      return undefined;
    } finally {
      setBusy(undefined);
    }
  }, []);
  /** Nobody has a trade open that an attempt could go for: not a fault, and the page offers to open one. */
  const nobody = error instanceof NobodyThere;
  return { busy: busy && BUSY[busy], attempt, nobody, error: nobody ? undefined : error?.message, clear: useCallback(() => setError(undefined), []) };
}
