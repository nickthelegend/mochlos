import { useWallet } from "../lib/wallet";
import { Enter } from "../motion/kit";
import { TxLink } from "./primitives";

/** What the wallet setup has done so far: friendbot, then the USDC swap, with its receipt. */
export function WalletSteps() {
  const w = useWallet();
  return (
    <>
      {w.steps.length > 0 && (
        <ol className="steps">
          {w.steps.map((s) => (
            <Enter as="li" key={s.label} className={`step-${s.state}`}>
              <span className="step-dot" aria-hidden="true" />
              <span>{s.label}</span>
              {s.tx && <TxLink hash={s.tx}>receipt</TxLink>}
            </Enter>
          ))}
        </ol>
      )}
      {w.error && (
        <p className="error-line" role="alert">
          {w.error}
        </p>
      )}
    </>
  );
}
