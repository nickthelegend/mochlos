/** While the cord is pulled: what the price did, and what the fund and a plain loan are worth now. */
import type { WhatIf } from "../lib/whatif";

/** $51, $1,204, $30k: short enough to stand over a weight. */
export const money = (v: number) => (v >= 100_000 ? `$${(v / 1000).toLocaleString("en-US", { maximumFractionDigits: 0 })}k` : `$${v.toLocaleString("en-US", { maximumFractionDigits: v < 10 ? 2 : 0 })}`);

/** `ask` is the question that stands where the answer will, before anyone pulls. */
export function Readings({ x, ask, asset, amount = 100, className = "", style }: { x?: WhatIf; ask?: string; asset: string; amount?: number; className?: string; style?: React.CSSProperties }) {
  const move = x?.move ?? 0;
  return (
    <>
      {ask && (
        <p className={`reads-ask ${className}`} style={style}>
          What if {asset} {ask}?
        </p>
      )}
      <dl className={`reads ${className}`} style={style} aria-hidden="true">
      <div>
        <dt>What if {asset}</dt>
        <dd className="num">
          {move > 0 ? "+" : "−"}
          {Math.abs(move * 100).toFixed(0)}%
        </dd>
      </div>
      <div>
        <dt>Fund</dt>
        <dd className="num is-fund">{money((x?.fund ?? 1) * amount)}</dd>
      </div>
      <div>
        <dt>Loan</dt>
        <dd className={`num ${x?.loanDead ? "is-dead" : ""}`}>{x?.loanDead ? "Liquidated" : money((x?.loan ?? 1) * amount)}</dd>
      </div>
    </dl>
    </>
  );
}
