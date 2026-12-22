/** Writer vault solvency: the USDC it holds against the most its open notes could claim. */
import type { VaultState } from "@mochlos/sdk";
import { n7 } from "../lib/format";
import { Num, Shimmer, Stat } from "./primitives";
import { ErrorLine } from "./StateCard";

export function SolvencyMeter({ vault, error, retry }: { vault?: VaultState; error?: Error; retry?: () => void }) {
  const assets = vault ? n7(vault.assets) : undefined;
  const locked = vault ? n7(vault.locked) : undefined;
  const ratio = assets && locked !== undefined && assets > 0 ? locked / assets : 0;
  const free = ((1 - ratio) * 100).toFixed(1);
  const pct = (ratio * 100).toFixed(ratio < 0.01 ? 2 : 1);
  return (
    <div className="solvency">
      <div className="kpis">
        <Stat label="It holds">{vault ? <Num value={assets} digits={2} prefix="$" /> : <Shimmer w={140} h={36} />}</Stat>
        <Stat label="Open notes could claim">{vault ? <Num value={locked} digits={2} prefix="$" /> : <Shimmer w={140} h={36} />}</Stat>
        <Stat label="Free to back new notes">{vault ? <Num value={n7(vault.free)} digits={2} prefix="$" /> : <Shimmer w={140} h={36} />}</Stat>
      </div>
      <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number(free)} aria-label="Share of the vault that is free">
        <span className="meter-fill" style={{ transform: `scaleX(${assets ? 1 - ratio : 0})` }} />
      </div>
      <p className="meter-say">{!vault ? "Reading the vault…" : vault.assets === 0n ? "No USDC in the vault yet, so no notes can be written." : locked ? `${pct}% is locked behind open notes. The blue part is free.` : "All of it is free: no note is open."}</p>
      <ErrorLine error={error} retry={retry} />
    </div>
  );
}
