import { useState } from "react";
import { BLOCKED_REASON, NOTE_MARKETS, type AssetKind, type Note } from "@mochlos/sdk";
import { useNotesBook } from "../lib/chain";
import { countdown, n7, priceStr, px, usd, utc } from "../lib/format";
import { useNow } from "../lib/motion";
import { STANDARD, useBoard, type BoardRow } from "../lib/quotes";
import { AssetLogo } from "../ui/FundPlate";
import { IconArrow, IconSearch } from "../ui/icons";
import { Num, Segmented, Shimmer, Stat } from "../ui/primitives";
import { ErrorLine, StateCard } from "../ui/StateCard";
import { SceneHead } from "../ui/Scene";
import { TapLink } from "../motion/kit";

type Filter = "all" | AssetKind | "stock";

export default function NotesPage() {
  const book = useNotesBook();
  const board = useBoard();
  const now = useNow(1000);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"open" | "settled">("settled");
  const b = book.data;
  const settled = b?.all.filter((n) => n.settled) ?? [];
  const list = tab === "open" ? (b?.open ?? []) : settled;
  const next = b?.open.filter((n) => Number(n.expiry) * 1000 > now).sort((x, y) => Number(x.expiry - y.expiry))[0];
  const count = (f: Filter) => NOTE_MARKETS.filter((m) => f === "all" || m.kind === f).length;
  const rows = NOTE_MARKETS.filter((m) => (filter === "all" || m.kind === filter) && `${m.id} ${m.label} ${m.name}`.toLowerCase().includes(q.toLowerCase()));
  const xlm = board.data?.find((r) => r.market === "XLM")?.quote;

  return (
    <div className="page wrap">
      <SceneHead scene="hero" title="Capped notes" lede="Pick a market, a direction and a date. You pay one premium. It is the most you can lose, and the full payout is locked before you sign." stats={<>
          <Stat label="XLM, up to +10% in a day" cap={xlm ? `pays up to ${usd(n7(xlm.max_payout))} on $100 at 3×` : "Asking the contract…"}>
            {xlm ? <Num value={n7(xlm.premium)} digits={2} prefix="$" /> : <Shimmer w={140} h={44} />}
          </Stat>
          <Stat label="Notes written" cap={b ? (next ? `next settles in ${countdown(Number(next.expiry), now)}` : `${settled.length} settled so far`) : "Reading…"}>
            {b ? <Num value={b.all.length} digits={0} /> : <Shimmer w={60} h={44} />}
          </Stat>
          <Stat label="Ready to back new notes" cap={b ? `${usd(n7(b.vault.locked))} locked for open ones` : "Reading…"}>
            {b ? <Num value={n7(b.vault.free)} digits={0} prefix="$" /> : <Shimmer w={140} h={44} />}
          </Stat>
        </>} />
      <ErrorLine error={book.error ?? board.error} retry={book.error ? book.reload : board.reload} />

      <section aria-label="Markets">
        <div className="filter-row">
          <Segmented
            label="Kind of market"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All", count: count("all") },
              { value: "crypto", label: "Crypto", count: count("crypto") },
              { value: "fx", label: "Currencies", count: count("fx") },
              { value: "metal", label: "Metals", count: count("metal") },
              { value: "stock", label: "Stocks", count: count("stock") },
            ]}
          />
          <label className="search">
            <IconSearch size={20} />
            <span className="sr-only">Search markets</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search markets" />
          </label>
        </div>
        <div className="card table markets-table" role="table" aria-label="Note markets">
          <div className="tr th" role="row">
            <span role="columnheader">Market</span>
            <span role="columnheader">Price now</span>
            <span role="columnheader">Up in a day to</span>
            <span role="columnheader">You pay</span>
            <span role="columnheader">Pays up to</span>
            <span role="columnheader" className="sr-only">
              Open
            </span>
          </div>
          {rows.map((m, i) =>
            m.live ? (
              <MarketRow key={m.id} i={i} id={m.id} label={m.label} name={m.name} slow={m.slow} cap={STANDARD.cap[m.kind as AssetKind]} row={board.data?.find((r) => r.market === m.id)} />
            ) : (
              <TapLink key={m.id} i={i} press={0.995} className="tr is-blocked" role="row" to={`/notes/${m.id}`}>
                <span role="cell" className="cell-name">
                  <AssetLogo id={m.id} size={44} />
                  <span>
                    <strong>{m.label}</strong>
                    <span className="sub">{m.name}</span>
                  </span>
                </span>
                <span role="cell" className="blocked-why">
                  {BLOCKED_REASON}
                </span>
              </TapLink>
            ),
          )}
          {rows.length === 0 && <StateCard kind="empty" title="No market matches" compact />}
        </div>
        <p className="footnote">Live quotes from the notes contract for the same terms on every row: $100 at {STANDARD.lev}×, one day. Change them on the market's page.</p>
      </section>

      <section aria-labelledby="book-title">
        <div className="board-head">
          <h2 id="book-title" className="section-title">
            Notes on chain
          </h2>
          <Segmented
            label="Note status"
            value={tab}
            onChange={setTab}
            options={[
              { value: "settled", label: "Settled", count: b && settled.length },
              { value: "open", label: "Open", count: b?.open.length },
            ]}
          />
        </div>
        <div className="card">
          <NoteBook notes={list} now={now} loading={book.loading} empty={tab === "open" ? "No note is open right now. Buy one from a market above." : "No note has settled yet."} art={tab === "settled" ? "/art/more/note-settled.webp" : undefined} />
        </div>
      </section>
    </div>
  );
}

function MarketRow({ id, label, name, slow, cap, row, i }: { id: string; label: string; name: string; slow?: boolean; cap: number; row?: BoardRow; i: number }) {
  const q = row?.quote;
  const wait = <Shimmer w={80} h={20} />;
  return (
    <TapLink i={i} press={0.995} className="tr" role="row" to={`/notes/${id}`} aria-label={`${label} note market`}>
      <span role="cell" className="cell-name">
        <AssetLogo id={id} size={44} />
        <span>
          <strong>{label}</strong>
          <span className="sub">{name}</span>
        </span>
      </span>
      <span role="cell" className="num-cell price-cell">
        {q ? priceStr(px(q.spot)) : row?.error ? <span className="err-text">{row.error}</span> : wait}
        {slow && q && <span className="sub">moves a few times a day</span>}
      </span>
      <span role="cell" className="num-cell cap-cell">
        +{cap}%
      </span>
      <span role="cell" className="num-cell is-pay">
        {q ? usd(n7(q.premium)) : wait}
      </span>
      <span role="cell" className="num-cell max-cell">
        {q ? usd(n7(q.max_payout)) : wait}
      </span>
      <span role="cell" className="row-go" aria-hidden="true">
        <IconArrow size={20} />
      </span>
    </TapLink>
  );
}

export function NoteBook({ notes, now, loading, empty, art }: { notes: Note[]; now: number; loading?: boolean; empty: string; art?: string }) {
  return (
    <div className="table book-table" role="table" aria-label="Notes">
      {notes.length > 0 && (
      <div className="tr th" role="row">
        <span role="columnheader">Note</span>
        <span role="columnheader">Terms</span>
        <span role="columnheader">Strike</span>
        <span role="columnheader">Settles</span>
        <span role="columnheader">Premium</span>
        <span role="columnheader">Max payout</span>
      </div>
      )}
      {loading && <div className="tr"><Shimmer w="100%" h={16} /></div>}
      {!loading && notes.length === 0 && <StateCard kind="empty" title={empty} art={art} compact />}
      {notes.map((n, ri) => {
        const exp = Number(n.expiry);
        return (
          <TapLink i={ri} press={0.99} className="tr" role="row" key={String(n.id)} to={`/notes/${n.market}?note=${n.id}`}>
            <span role="cell" className="cell-name">
              <AssetLogo id={n.market} size={40} />
              <span>
                <strong>
                  {n.market} {n.up ? "up" : "down"}
                </strong>
                <span className="sub">
                  Note #{String(n.id)}, {utc(Number(n.opened) * 1000)}
                </span>
              </span>
            </span>
            <span role="cell" className="mono">
              {n.up ? "+" : "−"}
              {(n.cap_bps / 100).toFixed(0)}% cap, {(Number(n.leverage) / 1e7).toFixed(0)}×
            </span>
            <span role="cell" className="mono">
              {priceStr(px(n.strike))}
            </span>
            <span role="cell" className="mono">
              {n.settled ? `settled at ${priceStr(px(n.settle_price))}` : exp * 1000 <= now ? "expired, ready to settle" : countdown(exp, now)}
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
