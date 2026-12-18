import { useState } from "react";
import { BLOCKED_REASON, NOTE_MARKETS, type Note } from "@mochlos/sdk";
import { useNotesBook } from "../lib/chain";
import { countdown, n7, priceStr, px, utc } from "../lib/format";
import { useNow } from "../lib/motion";
import { STANDARD, standardTerms, useQuote } from "../lib/quotes";
import { IconArrow } from "../ui/icons";
import { Num, Segmented, Shimmer, Stat } from "../ui/primitives";
import { ErrorLine, StateCard, StateRow } from "../ui/StateCard";
import { TapLink } from "../motion/kit";

export default function NotesPage() {
  const book = useNotesBook();
  const xq = useQuote(standardTerms("XLM"));
  const gq = useQuote(standardTerms("GOLD"));
  const now = useNow(1000);
  const [tab, setTab] = useState<"open" | "settled">("open");
  const b = book.data;
  const nextExpiry = b?.open.filter((n) => Number(n.expiry) * 1000 > now).sort((a, c) => Number(a.expiry - c.expiry))[0];
  const list = b ? (tab === "open" ? b.open : b.all.filter((n) => n.settled)) : [];

  return (
    <div className="page wrap">
      <header className="page-head with-art">
        <div>
          <h1 tabIndex={-1}>Capped notes</h1>
          <p className="lede">Up to +X% by a date, at a multiplier. Your loss is the premium. Nothing is liquidated.</p>
        </div>
        <img className="page-head-art float" src="/art/more/note-capsule.webp" alt="A sealed porcelain note capsule (3D render)" width={160} height={120} decoding="async" />
      </header>

      <section className="card kpi-row kpi-card" aria-label="Notes totals">
        <Stat label="Notes open" cap={b ? `${b.all.length} written since deploy` : "…"}>
          {b ? b.open.length : <Shimmer w={30} h={22} />}
        </Stat>
        <Stat label="Max payouts locked" cap="USDC in the writer vault">
          {b ? <Num value={n7(b.vault.locked)} digits={2} /> : <Shimmer w={70} h={22} />}
        </Stat>
        <Stat label="Vault free to write" cap="caps the next note's max payout">
          {b ? <Num value={n7(b.vault.free)} digits={2} /> : <Shimmer w={70} h={22} />}
        </Stat>
        <Stat label="Next settlement" cap={nextExpiry ? `note #${nextExpiry.id} · ${nextExpiry.market}` : b?.open.length ? "open notes are past expiry: anyone can settle" : "no open notes"}>
          {b ? (nextExpiry ? countdown(Number(nextExpiry.expiry), now) : "–") : <Shimmer w={70} h={22} />}
        </Stat>
      </section>
      <ErrorLine error={book.error} retry={book.reload} />

      <section className="card" aria-labelledby="mk-title">
        <div className="board-head">
          <div>
            <h2 id="mk-title" className="card-title">
              Markets
            </h2>
            <p className="muted">Premiums below are live contract quotes for the same terms: up to +{STANDARD.cap}% in 1 day at {STANDARD.lev}× on 100 USDC notional. Pick a market to set your own.</p>
          </div>
        </div>
        <div className="table markets-table" role="table" aria-label="Note markets">
          <div className="tr th" role="row">
            <span role="columnheader">Underlying</span>
            <span role="columnheader">Mark</span>
            <span role="columnheader">Vol used</span>
            <span role="columnheader">Premium / 100</span>
            <span role="columnheader">Max payout / 100</span>
            <span role="columnheader" className="sr-only">
              Open
            </span>
          </div>
          {NOTE_MARKETS.map((m, ri) => {
            if (!m.live)
              return (
                <div className="tr" role="row" key={m.id}>
                  <StateRow kind="setup" title={`${m.label} · ${m.feed}`} detail={BLOCKED_REASON} art="/art/more/stock-index.webp" />
                </div>
              );
            const q = m.id === "XLM" ? xq : gq;
            return (
              <TapLink i={ri} press={0.99} className="tr" role="row" key={m.id} to={`/notes/${m.id}`} aria-label={`${m.label} note market`}>
                <span role="cell" className="cell-name">
                  <span className="glyph" aria-hidden="true">
                    <img src={m.id === "GOLD" ? "/art/gold-2x.webp" : "/art/cap.webp"} alt="" width={36} height={36} />
                  </span>
                  <span>
                    <strong>{m.label}</strong>
                    <span className="sub">{m.feed}</span>
                  </span>
                </span>
                <span role="cell" className="mono">
                  {q.data ? priceStr(px(q.data.spot)) : q.error ? <span className="err-text">{q.error.message}</span> : <Shimmer w={70} />}
                </span>
                <span role="cell" className="mono">
                  {q.data ? `${(q.data.vol_bps / 100).toFixed(1)}%` : <Shimmer w={50} />}
                  <span className="sub">{q.data ? `realised ${(q.data.realised_vol_bps / 100).toFixed(1)}%` : ""}</span>
                </span>
                <span role="cell" className="mono">
                  {q.data ? `${n7(q.data.premium).toFixed(4)} USDC` : <Shimmer w={80} />}
                </span>
                <span role="cell" className="mono">
                  {q.data ? `${n7(q.data.max_payout).toFixed(2)} USDC` : <Shimmer w={60} />}
                </span>
                <span role="cell" className="arrow-disc" aria-hidden="true">
                  <IconArrow size={18} />
                </span>
              </TapLink>
            );
          })}
        </div>
      </section>

      <section className="card" aria-labelledby="book-title">
        <div className="board-head">
          <h2 id="book-title" className="card-title">
            Notes on chain
          </h2>
          <Segmented
            label="Note status"
            value={tab}
            onChange={setTab}
            options={[
              { value: "open", label: "Open", count: b?.open.length },
              { value: "settled", label: "Settled", count: b?.all.filter((n) => n.settled).length },
            ]}
          />
        </div>
        <NoteBook notes={list} now={now} loading={book.loading} empty={tab === "open" ? "No notes open right now. Buy one from a market above." : "No note has settled yet. Anyone can settle one after expiry."} art={tab === "settled" ? "/art/more/note-settled.webp" : undefined} />
      </section>
    </div>
  );
}

export function NoteBook({ notes, now, loading, empty, art }: { notes: Note[]; now: number; loading?: boolean; empty: string; art?: string }) {
  return (
    <div className="table book-table" role="table" aria-label="Notes">
      <div className="tr th" role="row">
        <span role="columnheader">Note</span>
        <span role="columnheader">Cap · multiplier</span>
        <span role="columnheader">Strike</span>
        <span role="columnheader">Settles</span>
        <span role="columnheader">Premium</span>
        <span role="columnheader">Max payout</span>
      </div>
      {loading && <div className="tr"><Shimmer w="100%" h={16} /></div>}
      {!loading && notes.length === 0 && <StateCard kind="empty" title={empty} art={art} compact />}
      {notes.map((n, ri) => {
        const exp = Number(n.expiry);
        return (
          <TapLink i={ri} press={0.99} className="tr" role="row" key={String(n.id)} to={`/notes/${n.market}?note=${n.id}`}>
            <span role="cell" className="cell-name">
              <span className="mono">#{String(n.id)}</span>
              <span>
                <strong>
                  {n.market} {n.up ? "up" : "down"}
                </strong>
                <span className="sub">opened {utc(Number(n.opened) * 1000)}</span>
              </span>
            </span>
            <span role="cell" className="mono">
              {n.up ? "+" : "−"}
              {(n.cap_bps / 100).toFixed(0)}% · {(Number(n.leverage) / 1e7).toFixed(0)}×
            </span>
            <span role="cell" className="mono">
              {priceStr(px(n.strike))}
            </span>
            <span role="cell" className="mono">
              {n.settled ? `settled at ${priceStr(px(n.settle_price))}` : exp * 1000 <= now ? "expired · settle open" : countdown(exp, now)}
            </span>
            <span role="cell" className="mono">
              {n7(n.premium).toFixed(4)}
            </span>
            <span role="cell" className="mono">
              {n.settled ? `paid ${n7(n.payout).toFixed(4)}` : `${n7(n.max_payout).toFixed(4)} locked`}
            </span>
          </TapLink>
        );
      })}
    </div>
  );
}
