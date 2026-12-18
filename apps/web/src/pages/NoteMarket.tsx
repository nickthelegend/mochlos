import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { BLOCKED_REASON, NOTE_MARKETS, Notes, realisedVol, type Note } from "@mochlos/sdk";
import { NET, useHoldings, useNotesBook, useOracle } from "../lib/chain";
import { ago, countdown, n7, priceStr, px, utc } from "../lib/format";
import { useNow } from "../lib/motion";
import { useQuote } from "../lib/quotes";
import { useWallet } from "../lib/wallet";
import { LineChart } from "../ui/LineChart";
import { PayoffCard } from "../ui/PayoffCard";
import { Shimmer, TxLink } from "../ui/primitives";
import { Sheet } from "../ui/Shell";
import { ErrorLine, StateCard } from "../ui/StateCard";
import { NoteTicket, termsOf, type TermsState } from "../ui/Ticket";
import { NoteBook } from "./Notes";
import { Btn, BtnLink, Indicator, TapButton } from "../motion/kit";

export default function NoteMarket() {
  const { market = "" } = useParams();
  const m = NOTE_MARKETS.find((x) => x.id === market.toUpperCase());
  if (!m)
    return (
      <div className="page wrap">
        <StateCard kind="empty" title="No such market" art="/art/more/lost-pivot.webp" action={<BtnLink to="/notes" className="btn btn-ghost btn-sm">All notes</BtnLink>}>
          Live markets are XLM and Gold. Stocks need a Pyth Pro key.
        </StateCard>
      </div>
    );
  if (!m.live)
    return (
      <div className="page wrap">
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link to="/notes">Notes</Link> <span aria-hidden="true">/</span> <span aria-current="page">{m.label}</span>
        </nav>
        <header className="page-head with-art">
          <div>
            <h1 tabIndex={-1}>{m.label} notes</h1>
            <p className="lede">{m.feed}</p>
          </div>
          <img className="page-head-art float" src="/art/more/stock-index.webp" alt="Porcelain index blocks (3D render); no live price until the Pyth Pro key is set" width={160} height={120} decoding="async" />
        </header>
        <PayoffCard title={`${m.label} up to +X% by a date`} feed={m.feed} setup={BLOCKED_REASON} />
      </div>
    );
  return <LiveMarket id={m.id as "XLM" | "GOLD"} label={m.label} feed={m.feed} />;
}

function LiveMarket({ id, label, feed }: { id: "XLM" | "GOLD"; label: string; feed: string }) {
  const [params] = useSearchParams();
  const noteParam = params.get("note");
  const oracle = useOracle(id);
  const book = useNotesBook();
  const w = useWallet();
  const holdings = useHoldings(w.address);
  const now = useNow(1000);
  const [terms, setTerms] = useState<TermsState>({ up: true, lev: 3, cap: 10, tenor: 86_400, notional: "100" });
  const [debounced, setDebounced] = useState(terms);
  const [tab, setTab] = useState<"mine" | "settled" | "oracle">("mine");
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(terms), 350);
    return () => window.clearTimeout(t);
  }, [terms]);
  const q = useQuote(termsOf(id, debounced), 30_000);
  const hist = oracle.data?.history ?? [];
  const last = oracle.data?.last;
  const vol = realisedVol(hist);
  const held = noteParam && book.data ? book.data.all.find((n) => String(n.id) === noteParam && n.market === id) : undefined;
  const marketNotes = (book.data?.all ?? []).filter((n) => n.market === id);
  const mine = holdings.data ? marketNotes.filter((n) => holdings.data!.noteIds.some((x) => x === n.id)) : [];
  const settled = marketNotes.filter((n) => n.settled);
  const spot = last ? px(last.price) : undefined;

  return (
    <div className="page wrap detail">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/notes">Notes</Link> <span aria-hidden="true">/</span> <span aria-current="page">{label}</span>
      </nav>
      <section className="market-strip card" aria-label="Market">
        <div className="ms-name">
          <img src={id === "GOLD" ? "/art/gold-2x.webp" : "/art/cap.webp"} alt="" width={44} height={44} />
          <div>
            <h1 tabIndex={-1}>{id === "GOLD" ? "XAU · Gold" : "XLM · Stellar lumens"}</h1>
            <span className="mono muted">{feed}</span>
          </div>
        </div>
        <div className="ms-cell">
          <span className="stat-label">Reflector mark</span>
          <span className="mono ms-v">{spot !== undefined ? priceStr(spot) : <Shimmer w={70} />}</span>
        </div>
        <div className="ms-cell">
          <span className="stat-label">Updated</span>
          <span className="mono ms-v">{last ? ago(Number(last.timestamp) * 1000, now) : "…"}</span>
        </div>
        <div className="ms-cell">
          <span className="stat-label">Realised vol</span>
          <span className="mono ms-v">{vol !== null ? `${(vol * 100).toFixed(1)}%` : hist.length ? "too few points" : "…"}</span>
        </div>
        <div className="ms-cell">
          <span className="stat-label">Vol used (floor)</span>
          <span className="mono ms-v">{q.data ? `${(q.data.vol_bps / 100).toFixed(1)}%` : "…"}</span>
        </div>
        <div className="ms-cell">
          <span className="stat-label">Vault free</span>
          <span className="mono ms-v">{book.data ? `${n7(book.data.vault.free).toFixed(0)} USDC` : "…"}</span>
        </div>
      </section>
      <ErrorLine error={oracle.error} retry={oracle.reload} />

      <div className="detail-grid">
        <div className="detail-main">
          {held ? (
            <HeldNote note={held} feed={feed} spot={spot} onSettled={book.reload} />
          ) : (
            <PayoffCard
              title={`${label} ${terms.up ? "up" : "down"} to ${terms.up ? "+" : "−"}${terms.cap}% in ${terms.tenor >= 86_400 ? `${terms.tenor / 86_400} d` : terms.tenor >= 3600 ? `${terms.tenor / 3600} h` : `${terms.tenor / 60} min`} at ${terms.lev}×`}
              feed={feed}
              terms={q.data ? { ...q.data, strike: q.data.spot } : undefined}
              spot={spot}
              loading={q.loading}
              error={q.error?.message}
            />
          )}

          <section className="card chart-card" aria-label="Price chart">
            <div className="chart-head">
              <div>
                <span className="stat-label">{label} · Reflector history</span>
                <span className="big-num">{spot !== undefined ? priceStr(spot) : <Shimmer w={140} h={40} />}</span>
                <span className="cap">The window the contract prices from: its last {hist.length} records, 5 minutes apart</span>
              </div>
            </div>
            {hist.length >= 2 ? (
              <LineChart data={hist.map((p) => ({ t: Number(p.timestamp) * 1000, v: px(p.price) }))} fmt={priceStr} ariaLabel={`${label} price, last ${hist.length} Reflector records`} height={240} />
            ) : (
              <div className="chart-wait drafting">
                <span className="g-wait">{oracle.loading ? "Reading Reflector history…" : "No history"}</span>
              </div>
            )}
          </section>

          <section className="card" aria-label="Notes, settlements and oracle reads">
            <div className="tabstrip" role="tablist" aria-label="Tables">
              {(
                [
                  ["mine", "Your notes", mine.length],
                  ["settled", "Settlement history", settled.length],
                  ["oracle", "Oracle reads", hist.length],
                ] as const
              ).map(([k, l, n]) => (
                <TapButton key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                  {tab === k && <Indicator group="market-tab" />}
                  {l}
                  <span className="count">{n}</span>
                </TapButton>
              ))}
            </div>
            {tab === "mine" && (w.address ? <NoteBook notes={mine} now={now} loading={holdings.loading} empty="No notes held yet." /> : <p className="klog-empty">Connect a wallet to see your notes.</p>)}
            {tab === "settled" && <NoteBook notes={settled} now={now} empty="No settlements on this market yet." art="/art/more/note-settled.webp" />}
            {tab === "oracle" && (
              <div className="table oracle-table" role="table" aria-label="Reflector records">
                <div className="tr th" role="row">
                  <span role="columnheader">Time (UTC)</span>
                  <span role="columnheader">Price</span>
                  <span role="columnheader">Change</span>
                </div>
                {hist.map((p, i) => {
                  const prev = hist[i + 1];
                  const ch = prev ? Number(p.price) / Number(prev.price) - 1 : NaN;
                  return (
                    <div className="tr" role="row" key={String(p.timestamp)}>
                      <span className="mono">{utc(Number(p.timestamp) * 1000)}</span>
                      <span className="mono">{priceStr(px(p.price))}</span>
                      <span className={`mono ${ch >= 0 ? "up" : "down"}`}>{Number.isFinite(ch) ? `${ch >= 0 ? "+" : "−"}${Math.abs(ch * 100).toFixed(3)}%` : "–"}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
        <aside className="detail-side">
          <NoteTicket market={id} terms={terms} setTerms={setTerms} quote={q.data} quoteError={q.error?.message} quoting={q.loading} holdings={holdings.data} onDone={book.reload} />
        </aside>
      </div>
      <div className="dock" aria-label="Buy bar">
        <div>
          <strong>{label} note</strong>
          <span className="mono muted">{q.data ? `premium ${n7(q.data.premium).toFixed(4)} USDC` : "quoting…"}</span>
        </div>
        <Btn type="button" className="btn btn-primary btn-md" onClick={() => setSheet(true)}>
          Buy note
        </Btn>
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title={`Buy a ${label} note`}>
        <NoteTicket market={id} terms={terms} setTerms={setTerms} quote={q.data} quoteError={q.error?.message} quoting={q.loading} holdings={holdings.data} onDone={book.reload} />
      </Sheet>
    </div>
  );
}

function HeldNote({ note, feed, spot, onSettled }: { note: Note; feed: string; spot?: number; onSettled: () => void }) {
  const w = useWallet();
  const now = useNow(1000);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; text: string; tx?: string }>();
  const expired = Number(note.expiry) * 1000 <= now;
  const settle = async () => {
    if (!w.signer) {
      w.openPanel(true);
      return;
    }
    setBusy(true);
    try {
      const r = await (await Notes.connect(NET, w.signer)).settle(note.id);
      setRes({ ok: true, text: `Settled: paid ${n7(r.result).toFixed(4)} USDC`, tx: r.txHash });
      onSettled();
      w.refresh();
    } catch (e) {
      setRes({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PayoffCard
        title={`Note #${String(note.id)} · ${note.market} ${note.up ? "up" : "down"} to ${note.up ? "+" : "−"}${note.cap_bps / 100}% at ${(Number(note.leverage) / 1e7).toFixed(0)}×`}
        feed={feed}
        status="held"
        terms={note}
        spot={spot}
        settled={note.settled ? { price: px(note.settle_price), payout: n7(note.payout) } : undefined}
        footnote={`Opened ${utc(Number(note.opened) * 1000)} · ${note.settled ? "settled" : expired ? "expired" : `settles in ${countdown(Number(note.expiry), now)}`} · owner ${note.owner.slice(0, 4)}…${note.owner.slice(-5)}`}
      />
      {expired && !note.settled && (
        <div className="card settle-card">
          <div>
            <strong>This note has expired.</strong>
            <p className="muted">Anyone can settle it: the contract reads Reflector's recorded price for the expiry slot and pays the owner from the locked USDC.</p>
          </div>
          <Btn type="button" className="btn btn-primary btn-md" onClick={settle} disabled={busy}>
            {busy ? "Settling…" : w.address ? "Settle note" : "Connect to settle"}
          </Btn>
          {res && (
            <p className={res.ok ? "ok-line" : "error-line"} role={res.ok ? "status" : "alert"}>
              {res.text} {res.tx && <TxLink hash={res.tx} />}
            </p>
          )}
        </div>
      )}
      <Link to={`/notes/${note.market}`} className="text-link">
        Price a new note instead
      </Link>
    </>
  );
}

