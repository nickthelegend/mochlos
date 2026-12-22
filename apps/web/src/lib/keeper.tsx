/**
 * The keeper that runs in this tab. It scans every fund and open note, sends each call
 * that is open right now from the connected wallet (or a fresh burner), reads back what the
 * fund paid, then looks again every minute until it is stopped or the tab closes.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FeeError, receipt, runJob, scan, type FundInfo, type Job } from "@mochlos/sdk";
import { NET } from "./chain";
import { invalidate } from "./store";
import { useWallet } from "./wallet";

const EVERY = 60_000;

export interface Run {
  id: string;
  job: Job;
  state: "sending" | "done" | "error";
  before?: number;
  after?: number;
  bounty?: number;
  tx?: string;
  text?: string;
}

export type Phase = "off" | "wallet" | "scanning" | "sending" | "waiting";

interface KeeperCtx {
  phase: Phase;
  jobs?: Job[];
  /** Newest first. */
  runs: Run[];
  /** USDC the funds have paid this keeper since it started. */
  earned: number;
  /** The fund the lever should show: the one being cranked, or the last one. */
  focus?: { info: FundInfo; value: number };
  error?: string;
  /** When the next look happens, ms. */
  next?: number;
  start: () => void;
  stop: () => void;
}

const Ctx = createContext<KeeperCtx | null>(null);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function KeeperProvider({ children }: { children: ReactNode }) {
  const w = useWallet();
  const [phase, setPhase] = useState<Phase>("off");
  const [jobs, setJobs] = useState<Job[]>();
  const [runs, setRuns] = useState<Run[]>([]);
  const [focus, setFocus] = useState<KeeperCtx["focus"]>();
  const [error, setError] = useState<string>();
  const [next, setNext] = useState<number>();
  /** Goes up on every start and stop, so an old loop knows it is over. */
  const turn = useRef(0);

  const stop = useCallback(() => {
    turn.current++;
    setPhase("off");
    setNext(undefined);
  }, []);
  useEffect(() => stop, [stop]);

  const start = useCallback(async () => {
    const mine = ++turn.current;
    const over = () => turn.current !== mine;
    setError(undefined);
    setPhase("wallet");
    const signer = w.signer ?? (await w.startBurner());
    if (over()) return;
    if (!signer) {
      setPhase("off");
      setError("The burner could not be funded. Try again in a minute, or connect a wallet that holds test USDC.");
      return;
    }
    while (!over()) {
      setPhase("scanning");
      setNext(undefined);
      try {
        const found = await scan(NET);
        if (over()) return;
        setJobs(found);
        setError(undefined);
        // paying cranks first
        const open = found.filter((j) => j.action !== "none").sort((a, b) => b.bounty - a.bounty);
        for (const job of open) {
          if (over()) return;
          setPhase("sending");
          const id = `${job.id}-${Date.now()}`;
          const before = job.snap ? Math.abs(Number(job.snap.leverage)) / 1e7 : undefined;
          const patch = (x: Partial<Run>) => setRuns((r) => r.map((y) => (y.id === id ? { ...y, ...x } : y)));
          setRuns((r) => [{ id, job, state: "sending" as const, before }, ...r].slice(0, 40));
          if (job.fund && before !== undefined) setFocus({ info: job.fund, value: before });
          try {
            const done = await runJob(NET, signer, job);
            const paid = await receipt(NET, done.txHash).catch(() => null);
            patch({ state: "done", tx: done.txHash, text: done.outcome, ...(paid ?? {}) });
            if (job.fund && paid) setFocus({ info: job.fund, value: paid.after });
            for (const key of ["fund:", "funds", "events", "notes", "holdings:"]) invalidate(key);
            await wait(900); // let the lever settle before the next fund takes the stage
          } catch (e) {
            patch({ state: "error", text: (e as Error).message });
            // the fee cannot be paid: stop instead of trying again every minute
            if (e instanceof FeeError && !over()) {
              stop();
              setError(`Paused. ${e.message}`);
              return;
            }
          }
        }
        if (open.length && !over()) setJobs(await scan(NET));
      } catch (e) {
        if (!over()) setError(`Could not read testnet: ${(e as Error).message}`);
      }
      if (over()) return;
      setPhase("waiting");
      setNext(Date.now() + EVERY);
      await wait(EVERY);
    }
  }, [w.signer, w.startBurner, stop]); // eslint-disable-line react-hooks/exhaustive-deps

  const earned = runs.reduce((a, r) => a + (r.bounty ?? 0), 0);
  const value = useMemo<KeeperCtx>(() => ({ phase, jobs, runs, earned, focus, error, next, start: () => void start(), stop }), [phase, jobs, runs, earned, focus, error, next, start, stop]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useKeeper() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useKeeper outside KeeperProvider");
  return c;
}
