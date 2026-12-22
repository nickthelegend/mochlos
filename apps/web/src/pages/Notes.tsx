import { useState } from "react";
import { BLOCKED_REASON, NOTE_MARKETS, type AssetKind, type Note } from "@mochlos/sdk";
import { useNotesBook } from "../lib/chain";
import { countdown, n7, priceStr, px, usd } from "../lib/format";
import { useNow } from "../lib/motion";
import { STANDARD, useBoard, type BoardRow } from "../lib/quotes";
import { AssetLogo } from "../ui/FundPlate";
import { IconArrow, IconSearch } from "../ui/icons";
import { Segmented, Shimmer } from "../ui/primitives";
import { ErrorLine } from "../ui/ErrorLine";
import { Btn, TapLink } from "../motion/kit";

type Kind = AssetKind | "stock";
type Filter = "all" | Kind;
const SHELVES: { kind: Kind; name: string }[] = [
  { kind: "crypto", name: "Crypto" },
  { kind: "fx", name: "Currencies" },
  { kind: "metal", name: "Metals" },
  { kind: "stock", name: "Stocks" },
];

/** Every market for the same bet: the most you can lose, and the most you can make. */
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
  const rows = NOTE_MARKETS.filter((m) => (filter === "all" || m.kind === filter) && `${m.id} ${m.label} ${m.name}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="page wrap notesp">
      <header className="ph">
        <h1 tabIndex={-1}>Notes</h1>
        <p className="nkey">
          Most you lose <IconArrow size={26} /> <span>most you make</span>
        </p>
      </header>
      <div className="filters">
        <Segmented
          label="Kind of market"
          value={filter}
          onChange={setFilter}
          size="lg"
          options={[{ value: "all" as Filter, label: "All" }, ...SHELVES.map((s) => ({ value: s.kind as Filter, label: s.name }))]}
        />
        <label className="search">
          <IconSearch size={20} />
          <span className="sr-only">Search markets</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
        </label>
      </div>
      <ErrorLine error={book.error ?? board.error} retry={book.error ? book.reload : board.reload} />

      {SHELVES.map(({ kind, name }) => {
        const mine = rows.filter((m) => m.kind === kind);
        if (!mine.length) return null;
        return (
          <section className="shelf" key={kind} aria-label={name}>
            <h2>
              {name}
              {kind !== "stock" && <span>Up {STANDARD.cap[kind]}%</span>}
            </h2>
            <div className="shelf-in">
              {mine.map((m, i) => (
                <Market key={m.id} i={i} id={m.id} label={m.label} name={m.name} live={m.live} row={board.data?.find((r) => r.market === m.id)} />
              ))}
            </div>
          </section>
        );
      })}
      {rows.length === 0 && (
        <p className="none">
          Nothing matches.{" "}
          <button type="button" className="link-btn" onClick={() => { setQ(""); setFilter("all"); }}>
            Clear
          </button>
        </p>
      )}
      <p className="page-note num">
        ${STANDARD.notional} · {STANDARD.lev}× · 1 day
      </p>

      <section className="written" aria-labelledby="book-title">
        <div className="sec-head">
          <h2 id="book-title">Written</h2>
          <Segmented
            label="Note status"
            value={tab}
            onChange={setTab}
            size="lg"
            options={[
              { value: "settled", label: "Settled", count: b && settled.length },
              { value: "open", label: "Open", count: b?.open.length },
            ]}
          />
        </div>
        <NoteBook notes={list} now={now} loading={book.loading && !b} empty={tab === "open" ? "No note is open." : "No note has settled yet."} />
      </section>
    </div>
  );
}

function Market({ id, label, name, live, row, i }: { id: string; label: string; name: string; live: boolean; row?: BoardRow; i: number }) {
  const q = row?.quote;
  return (
    <TapLink i={i} press={0.98} className={`mk ${live ? "" : "is-blocked"}`} to={`/notes/${id}`} title={name} aria-label={live ? `${name} note${q ? `: lose at most ${usd(n7(q.premium))}, make at most ${usd(n7(q.max_payout) - n7(q.premium))}` : ""}` : `${name}: ${BLOCKED_REASON}`}>
      <span className="mk-top">
        <AssetLogo id={id} size={40} />
        <strong>{label}</strong>
      </span>
      {!live ? (
        <span className="mk-why">Setup required</span>
      ) : row?.error ? (
        <span className="mk-why err-text">Can't quote</span>
      ) : (
        <span className="mk-bet num">
          <b>{q ? usd(n7(q.premium)) : <Shimmer w={74} h={26} />}</b>
          <em>{q ? usd(n7(q.max_payout) - n7(q.premium)) : ""}</em>
        </span>
      )}
    </TapLink>
  );
}

/** Notes on chain, six at a time: what was bet, what it cost, what came back. */
export function NoteBook({ notes, now, loading, empty }: { notes: Note[]; now: number; loading?: boolean; empty: string }) {
  const [more, setMore] = useState(false);
  if (loading) return <Shimmer w="100%" h={72} />;
  if (!notes.length) return <p className="none">{empty}</p>;
  return (
    <>
      <div className="nbook" role="table" aria-label="Notes">
        <div className="nrow is-head" role="row">
          <span role="columnheader">Note</span>
          <span role="columnheader">Bet</span>
          <span role="columnheader">Paid</span>
          <span role="columnheader">Got</span>
          <span role="columnheader">Ended at</span>
        </div>
        {notes.slice(0, more ? 200 : 6).map((n, i) => {
          const exp = Number(n.expiry);
          const paid = n7(n.premium);
          const got = n7(n.payout);
          return (
            <TapLink i={i} press={0.995} className="nrow" role="row" key={String(n.id)} to={`/notes/${n.market}?note=${n.id}`}>
              <span role="cell" className="nr-name">
                <AssetLogo id={n.market} size={44} />
                <strong>
                  {n.market} {n.up ? "up" : "down"}
                </strong>
                <small className="num">#{String(n.id)}</small>
              </span>
              <span role="cell" className="num nr-bet">
                ${n7(n.notional).toFixed(0)} · {(Number(n.leverage) / 1e7).toFixed(0)}× · {n.up ? "+" : "−"}
                {(n.cap_bps / 100).toFixed(0)}%
              </span>
              <span role="cell" className="num" data-label="Paid">
                {usd(paid, 4)}
              </span>
              <span role="cell" className={`num ${n.settled && got > paid ? "up" : ""}`} data-label="Got">
                {n.settled ? (got ? usd(got, 4) : "$0") : `≤ ${usd(n7(n.max_payout), 2)}`}
              </span>
              <span role="cell" className="num" data-label={n.settled ? "Ended at" : "Ends in"}>
                {n.settled ? priceStr(px(n.settle_price)) : exp * 1000 <= now ? "Ready to settle" : countdown(exp, now)}
              </span>
            </TapLink>
          );
        })}
      </div>
      {notes.length > 6 && (
        <Btn type="button" className="btn btn-ghost btn-md more" onClick={() => setMore(!more)}>
          {more ? "Fewer" : `All ${notes.length}`}
        </Btn>
      )}
    </>
  );
}
