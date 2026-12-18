import { useState } from "react";
import { useHoldings, useNotesBook } from "../lib/chain";
import { useChainEvents } from "../lib/events";
import { countdown, n7, num, utc } from "../lib/format";
import { useNow } from "../lib/motion";
import { useWallet } from "../lib/wallet";
import { Shimmer, TxLink } from "../ui/primitives";
import { Sheet } from "../ui/Shell";
import { SolvencyMeter } from "../ui/SolvencyMeter";
import { ErrorLine, StateCard } from "../ui/StateCard";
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
  const premiums = (events.data ?? []).filter((e) => e.kind === "NOTE BUY" || e.kind === "VAULT" || e.kind === "SETTLE");
  const lp = holdings.data ? n7(holdings.data.lpShares) : undefined;
  const sp = b ? n7(b.vault.share_price) : undefined;

  return (
    <div className="page wrap detail">
      <header className="page-head">
        <h1 tabIndex={-1}>Writer vault</h1>
        <p className="lede">LPs deposit USDC and earn the premiums. Every open note's max payout is locked here before the buyer signs.</p>
      </header>
      <section className="card">
        <SolvencyMeter vault={b?.vault} error={book.error} retry={book.reload} />
      </section>

      <div className="detail-grid">
        <div className="detail-main">
          <section className="card" aria-labelledby="liab-title">
            <h2 id="liab-title" className="card-title">
              Open liabilities
            </h2>
            <p className="muted small">The USDC each open note can claim at most, and when.</p>
            <div className="table liab-table" role="table" aria-label="Open liabilities">
              <div className="tr th" role="row">
                <span role="columnheader">Note</span>
                <span role="columnheader">Market</span>
                <span role="columnheader">Max payout (locked)</span>
                <span role="columnheader">Premium paid</span>
                <span role="columnheader">Expiry</span>
              </div>
              {book.loading && (
                <div className="tr">
                  <Shimmer w="100%" h={16} />
                </div>
              )}
              {b && b.open.length === 0 && <StateCard kind="empty" title="No open liabilities. The vault is fully free." art="/art/more/vault-open.webp" compact />}
              {b?.open.map((n, ri) => (
                <TapLink i={ri} press={0.99} className="tr" role="row" key={String(n.id)} to={`/notes/${n.market}?note=${n.id}`}>
                  <span className="mono">#{String(n.id)}</span>
                  <span>
                    {n.market} {n.up ? "up" : "down"} · {(Number(n.leverage) / 1e7).toFixed(0)}× · cap {(n.cap_bps / 100).toFixed(0)}%
                  </span>
                  <span className="mono">{n7(n.max_payout).toFixed(4)} USDC</span>
                  <span className="mono">{n7(n.premium).toFixed(4)} USDC</span>
                  <span className="mono">{Number(n.expiry) * 1000 <= now ? `expired ${utc(Number(n.expiry) * 1000)} · settle open` : countdown(Number(n.expiry), now)}</span>
                </TapLink>
              ))}
            </div>
          </section>
          <section className="card" aria-labelledby="income-title">
            <h2 id="income-title" className="card-title with-icon">
              <img className="title-icon" src="/art/more/premium-coins.webp" alt="" width={40} height={40} loading="lazy" decoding="async" />
              Premium income and vault moves
            </h2>
            <div className="table income-table" role="table" aria-label="Premiums and vault moves">
              <div className="tr th" role="row">
                <span role="columnheader">Time</span>
                <span role="columnheader">Type</span>
                <span role="columnheader">Detail</span>
                <span role="columnheader">Transaction</span>
              </div>
              {events.loading && (
                <div className="tr">
                  <Shimmer w="100%" h={16} />
                </div>
              )}
              {events.data && premiums.length === 0 && <StateCard kind="empty" title="No premiums or vault moves yet." compact />}
              {premiums.map((e) => (
                <div className="tr" role="row" key={e.id}>
                  <span className="mono">{utc(e.at)}</span>
                  <span>
                    <span className={`kind ${e.kind === "SETTLE" ? "k-settle" : "k-flow"}`}>{e.kind}</span>
                  </span>
                  <span>{e.detail}</span>
                  <span>
                    <TxLink hash={e.tx} />
                  </span>
                </div>
              ))}
            </div>
            <ErrorLine error={events.error} retry={events.reload} />
          </section>
        </div>
        <aside className="detail-side">
          <VaultTicket vault={b?.vault} holdings={holdings.data} onDone={book.reload} />
          <section className="card your-share" aria-label="Your share">
            <h2 className="card-title">Your share</h2>
            {w.address ? (
              <dl className="fee-rows">
                <div>
                  <dt>LP shares</dt>
                  <dd className="mono">{lp !== undefined ? num(lp, 4) : "…"}</dd>
                </div>
                <div>
                  <dt>Value at share price</dt>
                  <dd className="mono">{lp !== undefined && sp !== undefined ? `${num(lp * sp, 4)} USDC` : "…"}</dd>
                </div>
                <div>
                  <dt>Withdrawable now</dt>
                  <dd className="mono">{lp !== undefined && sp !== undefined && b ? `${num(Math.min(lp * sp, n7(b.vault.free)), 4)} USDC` : "…"}</dd>
                </div>
              </dl>
            ) : (
              <p className="muted">Connect a wallet to see your LP position.</p>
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
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Writer vault · deposit or withdraw">
        <VaultTicket vault={b?.vault} holdings={holdings.data} onDone={book.reload} />
      </Sheet>
    </div>
  );
}
