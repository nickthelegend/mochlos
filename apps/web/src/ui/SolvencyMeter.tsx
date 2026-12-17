/** Component 10: writer vault solvency: USDC held vs locked behind open notes' max payouts. */
import type { VaultState } from "@mochlos/sdk";
import { n7 } from "../lib/format";
import { Num, Shimmer, Stat } from "./primitives";
import { ErrorLine } from "./StateCard";

export function SolvencyMeter({ vault, error, retry, compact = false }: { vault?: VaultState; error?: Error; retry?: () => void; compact?: boolean }) {
  const assets = vault ? n7(vault.assets) : undefined;
  const locked = vault ? n7(vault.locked) : undefined;
  const free = vault ? n7(vault.free) : undefined;
  const ratio = assets && locked !== undefined && assets > 0 ? locked / assets : 0;
  const empty = vault && vault.assets === 0n;
  const tagPct = (ratio * 100).toFixed(ratio < 0.01 ? 3 : 1);
  return (
    <section className={`solvency ${compact ? "compact" : ""}`} aria-label="Writer vault solvency">
      {!compact && <img className="solvency-art float" src="/art/ui/vault.webp" alt="" width={200} height={200} loading="lazy" />}
      <div className="solvency-main">
        <div className="kpis">
          <Stat label="Vault USDC" cap="held by the notes contract">
            {vault ? <Num value={assets} digits={2} /> : <Shimmer w={110} h={26} />}
          </Stat>
          <Stat label="Locked for max payouts" cap={vault ? `${vault.open_notes} open note${vault.open_notes === 1 ? "" : "s"}` : "…"}>
            {vault ? <Num value={locked} digits={2} /> : <Shimmer w={110} h={26} />}
          </Stat>
          <Stat label="Free to write" cap="can back new notes or leave">
            {vault ? <Num value={free} digits={2} /> : <Shimmer w={110} h={26} />}
          </Stat>
          {!compact && (
            <Stat label="Premiums earned" cap={vault ? `${n7(vault.payouts).toFixed(2)} USDC paid out` : "…"}>
              {vault ? <Num value={n7(vault.premiums)} digits={4} /> : <Shimmer w={110} h={26} />}
            </Stat>
          )}
        </div>
        <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number(tagPct)} aria-label="Share of vault USDC locked behind open notes">
          <span className="meter-fill" style={{ width: `${Math.max(ratio * 100, vault && locked ? 0.6 : 0)}%` }} />
          <span className="meter-tag" style={{ left: `${Math.min(88, Math.max(0, ratio * 100))}%` }}>
            {vault ? `${tagPct}% locked` : "reading…"}
          </span>
          <span className="meter-ticks" aria-hidden="true" />
        </div>
        {empty && <p className="muted">No USDC in the vault yet, so no notes can be written.</p>}
        <ErrorLine error={error} retry={retry} />
        <p className="honest">On testnet the writer-vault LPs are the Mochlos team plus anyone who deposits. Every open note's full max payout is locked before the buyer signs.</p>
      </div>
    </section>
  );
}
