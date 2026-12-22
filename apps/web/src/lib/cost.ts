/** The network fee of a call, simulated before anyone is asked to sign it. */
import { useEffect, useRef, useState } from "react";
import { FeeError, xlm, type NetworkCost } from "@mochlos/sdk";
import { why } from "./net";

export interface Price {
  cost?: NetworkCost;
  /** Why the call would be refused, or why its fee could not be read. */
  error?: string;
  /** The wallet can't pay it, not even with every top-up it may have. */
  tooDear: boolean;
  busy: boolean;
}

/** Simulates a call once its inputs settle, and again every minute, because rent moves. `key` null: nothing to price. */
export function useCost(key: string | null, run: () => Promise<NetworkCost>): Price {
  const [seen, setSeen] = useState<{ key: string; cost?: NetworkCost; error?: string }>();
  const call = useRef(run);
  call.current = run;
  useEffect(() => {
    if (!key) return;
    let over = false;
    const look = () =>
      call.current().then(
        (cost) => !over && setSeen({ key, cost }),
        (e) => !over && setSeen({ key, error: why(e) }),
      );
    const soon = window.setTimeout(look, 350);
    const again = window.setInterval(look, 60_000);
    return () => {
      over = true;
      window.clearTimeout(soon);
      window.clearInterval(again);
    };
  }, [key]);
  const mine = key && seen?.key === key ? seen : undefined;
  const tooDear = !!mine?.cost && mine.cost.topUps === undefined;
  return { cost: mine?.cost, tooDear, error: mine?.error ?? (tooDear ? new FeeError(mine!.cost!.fee).message : undefined), busy: !!key && !mine };
}

export const feeText = (p: Price) => (p.cost ? `${xlm(p.cost.fee)} XLM` : p.busy ? "…" : "–");
