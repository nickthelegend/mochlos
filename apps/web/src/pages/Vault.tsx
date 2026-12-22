import { useState } from "react";
import { useHoldings, useNotesBook } from "../lib/chain";
import { useChainEvents } from "../lib/events";
import { countdown, n7, num, usd } from "../lib/format";
import { useNow } from "../lib/motion";
import { useWallet } from "../lib/wallet";
import { KeeperLog } from "../ui/KeeperLog";
import { Num, Shimmer, Stat } from "../ui/primitives";
import { SceneHead } from "../ui/Scene";
import { Sheet } from "../ui/Shell";
import { SolvencyMeter } from "../ui/SolvencyMeter";
import { VaultTicket } from "../ui/Ticket";
import { Btn, TapLink } from "../motion/kit";

export default function Vault() {
  const book = useNotesBook();
  const events = useChainEvents();
  const w = useWallet();
  const holdings = useHoldings(w.address);
  const now = useNow(1000);
  const [sheet, setSheet] = useState(false);
  const b = book.data;
  const moves = events.data.filter((e) => e.kind === "NOTE BUY" || e.kind === "VAULT" || e.kind === "SETTLE");
  const lp = holdings.data ? n7(holdings.data.lpShares) : undefined;
  const sp = b ? n7(b.vault.share_price) : undefined;

  return (
    <div className="page wrap detail">
      <SceneHead scene="vault" title="Writer vault" lede="Put in USDC and earn the premiums people pay for notes. If a note pays out, the money comes from here, and it was set aside before the note was sold." stats={<>
          <Stat label="In the vault" cap={b ? `${b.vault.open_notes} open note${b.vault.open_notes === 1 ? "" : "s"}` : "Reading…"}>
            {b ? <Num value={n7(b.vault.assets)} digits={0} prefix="$" /> : <Shimmer w={160} h={44} />}
          </Stat>
          <Stat label="Premiums earned" cap={b ? `${usd(n7(b.vault.payouts))} paid out to holders` : "Reading…"}>
            {b ? <Num value={n7(b.vault.premiums)} digits={2} prefix="$" /> : <Shimmer w={120} h={44} />}
          </Stat>
          <Stat label="One vault share" cap="started at 1 USDC">
            {sp !== undefined ? <Num value={sp} digits={5} prefix="$" /> : <Shimmer w={140} h={44} />}
          </Stat>
        </>} />

      <div className="detail-grid">
        <div className="detail-main">
          <section className="card">
            <h2 className="card-title">Can it pay everyone?</h2>
            <SolvencyMeter vault={b?.vault} error={book.error} retry={book.reload} />
          </section>
          {b && b.open.length > 0 && (
          <section className="card" aria-labelledby="liab-title">
            <h2 id="liab-title" className="card-title">
              What it could owe
            </h2>
            <p className="muted">The most each open note can claim, and when.</p>
            <div className="table liab-table" role="table" aria-label="Open liabilities">
              <div className="tr th" role="row">
                <span role="columnheader">Note</span>
                <span role="columnheader">Market</span>
                <span role="columnheader">Max payout (locked)</span>
                <span role="columnheader">Premium paid</span>
                <span role="columnheader">Expiry</span>
              </div>
              {b.open.map((n, ri) => (
                <TapLink i={ri} press={0.99} className="tr" role="row" key={String(n.id)} to={`/notes/${n.market}?note=${n.id}`}>
                  <span className="mono">#{String(n.id)}</span>
                  <span>
                    {n.market} {n.up ? "up" : "down"}, {(Number(n.leverage) / 1e7).toFixed(0)}×, {(n.cap_bps / 100).toFixed(0)}% cap
                  </span>
                  <span className="mono">{n7(n.max_payout).toFixed(4)} USDC</span>
                  <span className="mono">{n7(n.premium).toFixed(4)} USDC</span>
                  <span className="mono">{Number(n.expiry) * 1000 <= now ? "expired, ready to settle" : countdown(Number(n.expiry), now)}</span>
                </TapLink>
              ))}
            </div>
          </section>
          )}
          <section aria-labelledby="income-title">
            <h2 id="income-title" className="section-title">
              Money in and out
            </h2>
            <KeeperLog rows={moves} loading={events.loading} error={events.error} retry={events.reload} limit={10} compact />
          </section>
        </div>
        <aside className="detail-side">
          <VaultTicket vault={b?.vault} holdings={holdings.data} onDone={book.reload} />
          <section className="card your-share" aria-label="Your share">
            <h2 className="card-title">Your share</h2>
            {w.address ? (
              <dl className="fee-rows">
                <div>
                  <dt>Vault shares</dt>
                  <dd className="mono">{lp !== undefined ? num(lp, 4) : "…"}</dd>
                </div>
                <div>
                  <dt>Worth</dt>
                  <dd className="mono">{lp !== undefined && sp !== undefined ? `${num(lp * sp, 4)} USDC` : "…"}</dd>
                </div>
                <div>
                  <dt>Withdrawable now</dt>
                  <dd className="mono">{lp !== undefined && sp !== undefined && b ? `${num(Math.min(lp * sp, n7(b.vault.free)), 4)} USDC` : "…"}</dd>
                </div>
              </dl>
            ) : (
              <p className="muted">Connect a wallet to see your deposit.</p>
            )}
          </section>
        </aside>
      </div>
      <div className="dock" aria-label="Deposit bar">
        <div>
          <strong>Writer vault</strong>
          <span className="mono muted">{b ? `${n7(b.vault.free).toFixed(2)} USDC free` : "…"}</span>
        </div>
        <Btn type="button" className="btn btn-primary btn-md" onClick={() => setSheet(true)}>
          Deposit
        </Btn>
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Writer vault">
        <VaultTicket vault={b?.vault} holdings={holdings.data} onDone={book.reload} />
      </Sheet>
    </div>
  );
}
