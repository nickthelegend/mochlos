import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ASSETS, assetInfo, Notes, notesContractOf, priceSource, realisedVol, type Note, type NoteQuote } from "@mochlos/sdk";
import { NET, useHoldings, useNotesBook, useOracle } from "../lib/chain";
import { useChainEvents } from "../lib/events";
import { ago, countdown, n7, num, priceStr, px, signedPct, signedUsd, trend, usd, utc } from "../lib/format";
import { useNow, useSize } from "../lib/motion";
import { STANDARD, useQuote } from "../lib/quotes";
import { useLive } from "../lib/store";
import { useWallet } from "../lib/wallet";
import { AssetLogo } from "../ui/FundPlate";
import { PayoffStage } from "../ui/PayoffStage";
import { PriceBoard } from "../ui/PriceBoard";
import { Num, Segmented, Shimmer, TxLink } from "../ui/primitives";
import { Sheet } from "../ui/Shell";
import { Lost } from "../ui/Lost";
import { ErrorLine } from "../ui/ErrorLine";
import { capsFor, NoteTicket, termsOf, type TermsState } from "../ui/Ticket";
import { NoteBook } from "./Notes";
import { Btn } from "../motion/kit";
import { why } from "../lib/net";

export default function NoteMarket() {
  const { market = "" } = useParams();
  const m = ASSETS.find((x) => x.id === market.toUpperCase());
  if (!m) return <Lost title="No such market." to="/notes" action="All notes" />;
  return <LiveMarket key={m.id} id={m.id} label={m.label} />;
}

function LiveMarket({ id, label }: { id: string; label: string }) {
  const asset = assetInfo(id);
  const [params] = useSearchParams();
  const noteParam = params.get("note");
  const oracle = useOracle(id);
  const book = useNotesBook();
  const w = useWallet();
  const holdings = useHoldings(w.address);
  const now = useNow(1000);
  const [terms, setState] = useState<TermsState>({ up: true, lev: STANDARD.lev, cap: STANDARD.cap[asset.kind], tenor: STANDARD.tenor, notional: String(STANDARD.notional) });
  // every time has its own caps, and remembers the one you picked
  const picked = useRef<Record<number, number>>({});
  const setTerms = (t: TermsState) => {
    if (t.tenor === terms.tenor) picked.current[t.tenor] = t.cap;
    setState(t.tenor === terms.tenor ? t : { ...t, cap: picked.current[t.tenor] ?? capsFor(id, t.tenor).first });
  };
  const [debounced, setDebounced] = useState(terms);
  const [tab, setTab] = useState<"mine" | "settled" | "oracle">("settled");
  const [more, setMore] = useState(false);
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(terms), 350);
    return () => window.clearTimeout(t);
  }, [terms]);
  const q = useQuote(termsOf(id, debounced), 30_000);
  // while new terms are being quoted the chart keeps the last answer, greyed
  const last = useRef<NoteQuote>(undefined);
  if (q.data) last.current = q.data;
  const quote = q.data ?? last.current;
  const quoting = !q.error && (q.loading || debounced !== terms || !q.data);

  const hist = oracle.data?.history ?? [];
  const read = oracle.data?.last;
  const vol = realisedVol(hist);
  const all = (book.data?.all ?? []).filter((n) => n.market === id);
  const held = noteParam ? all.find((n) => String(n.id) === noteParam) : undefined;
  // a link to a note never shows the page for buying one first
  const finding = !held && !!noteParam && !book.data && !book.error;
  const mine = holdings.data ? all.filter((n) => holdings.data!.noteIds.some((x) => x === n.id)) : [];
  const settled = all.filter((n) => n.settled);
  const spot = read ? px(read.price) : quote ? px(quote.spot) : undefined;
  // slow feeds re-stamp the same price every five minutes: say when it last really changed
  const still = hist.findIndex((p) => p.price !== hist[0]?.price);
  const changed = still > 1 ? hist[still - 1].timestamp : read?.timestamp;
  const size = Number(terms.notional) || 0;
  // of the note on screen: the one somebody holds, or the one that these terms would buy
  const bet = held
    ? { up: held.up, start: px(held.strike), paid: n7(held.premium), size: n7(held.notional) * n7(held.leverage), vol: held.vol_bps }
    : quote && size > 0
      ? { up: terms.up, start: px(quote.spot), paid: n7(quote.premium), size: size * terms.lev, vol: quote.vol_bps }
      : undefined;
  const even = bet && bet.start * (1 + ((bet.up ? 1 : -1) * bet.paid) / bet.size);
  const ticket = (bar: boolean) => <NoteTicket bar={bar} market={id} terms={terms} setTerms={setTerms} quote={quote} quoteError={q.error?.message} quoting={quoting} holdings={holdings.data} onDone={book.reload} />;

  return (
    <div className="notep">
      <div className="wrap">
        <header className={`nhead ${held || finding ? "is-held" : ""}`}>
          <AssetLogo id={id} size={56} />
          <h1 tabIndex={-1}>{held || finding ? `Note ${held?.id ?? noteParam}` : label}</h1>
          <p>
            <b className="num">{spot !== undefined ? priceStr(spot) : <Shimmer w={110} h={26} />}</b>
            {changed !== undefined && <span>{ago(Number(changed) * 1000, now).replace(/ s ago/, " sec ago")}</span>}
          </p>
          {held || finding ? (
            <Link to={`/notes/${id}`} className="btn btn-ghost btn-md">
              New note
            </Link>
          ) : (
            <Segmented
              label="Direction"
              value={terms.up ? "up" : "down"}
              onChange={(v) => setTerms({ ...terms, up: v === "up" })}
              size="lg"
              options={[
                { value: "up", label: "Up" },
                { value: "down", label: "Down" },
              ]}
            />
          )}
        </header>
        <ErrorLine error={oracle.error} retry={oracle.reload} />
      </div>
      {held ? (
        <Written note={held} spot={spot} read={read?.timestamp} now={now} onSettled={book.reload} />
      ) : finding ? (
        <Stage id={id} up>
          <div className="pstage" aria-busy="true" />
        </Stage>
      ) : (
        <>
          <Stage id={id} up={terms.up}>
          <PayoffStage
            asset={label}
            bend={{ up: terms.up, lev: terms.lev, cap: terms.cap, notional: size }}
            caps={capsFor(id, terms.tenor).of}
            strike={quote ? px(quote.spot) : spot}
            premium={quote ? n7(quote.premium) : undefined}
            old={quoting}
            error={q.error?.message}
            onBend={(b) => setTerms({ ...terms, ...b })}
          />
          </Stage>
          <div className="wrap nbar">{ticket(true)}</div>
        </>
      )}

      <section className="wrap nfacts" aria-label="The price behind it">
        <p className="price-src">
          {priceSource(asset)} No price for 7 days: premium back.
        </p>
        <dl className="facts">
          <div>
            <dt>Breaks even</dt>
            <dd className="num">{even !== undefined ? priceStr(even) : "–"}</dd>
          </div>
          <div>
            <dt>Swings a year</dt>
            <dd className="num">{vol !== null ? `${(vol * 100).toFixed(0)}%` : "–"}</dd>
          </div>
          <div>
            <dt>Priced for</dt>
            <dd className="num">{bet ? `${(bet.vol / 100).toFixed(0)}%` : "–"}</dd>
          </div>
          <div>
            <dt>Vault free</dt>
            <dd>{book.data ? <Num value={n7(book.data.vault.free)} digits={0} prefix="$" /> : "–"}</dd>
          </div>
        </dl>
      </section>

      <section className="wrap written" aria-label="Notes, settlements and price records">
        <div className="sec-head">
          <Segmented
            label="Records"
            value={tab}
            onChange={setTab}
            size="lg"
            options={[
              { value: "settled", label: "Settled", count: settled.length },
              { value: "mine", label: "Yours", count: mine.length },
              { value: "oracle", label: "Prices", count: hist.length },
            ]}
          />
        </div>
        {tab === "mine" &&
          (w.address ? (
            <NoteBook notes={mine} now={now} loading={holdings.loading && !holdings.data} empty="You hold no notes." />
          ) : (
            <p className="none">
              <button type="button" className="link-btn" onClick={() => w.openPanel(true)}>
                Connect a wallet
              </button>
            </p>
          ))}
        {tab === "settled" && <NoteBook notes={settled} now={now} loading={book.loading && !book.data} empty={`No ${label} note has settled yet.`} />}
        {tab === "oracle" && (
          <>
            <div className="nbook is-prices" role="table" aria-label="Price records">
              {hist.slice(0, more ? 200 : 6).map((p, i) => {
                const prev = hist[i + 1];
                const ch = prev ? Number(p.price) / Number(prev.price) - 1 : NaN;
                return (
                  <div className="nrow" role="row" key={String(p.timestamp)}>
                    <span role="cell" className="num">{utc(Number(p.timestamp) * 1000)}</span>
                    <span role="cell" className="num">{priceStr(px(p.price))}</span>
                    <span role="cell" className={`num ${trend(ch, 3)}`}>{signedPct(ch, 3)}</span>
                  </div>
                );
              })}
            </div>
            {hist.length > 6 && (
              <Btn type="button" className="btn btn-ghost btn-md more" onClick={() => setMore(!more)}>
                {more ? "Fewer" : `All ${hist.length}`}
              </Btn>
            )}
          </>
        )}
      </section>

      {!held && !finding && (
        <div className="buybar is-note" role="group" aria-label="Buy bar">
          <p className={quoting ? "is-old" : ""}>
            Pay <b className="num">{quote ? usd(n7(quote.premium)) : "…"}</b>
          </p>
          <Btn type="button" className="btn btn-primary btn-lg" onClick={() => setSheet(true)}>
            Buy
          </Btn>
        </div>
      )}
      <Sheet open={sheet} onClose={() => setSheet(false)} title={`${label} ${terms.up ? "up" : "down"} to ${terms.up ? "+" : "−"}${terms.cap}%`}>
        {ticket(false)}
      </Sheet>
    </div>
  );
}

/** The bet, with the price's chart where the bet leaves room for it: beside it on a desk, above it on a phone. */
function Stage({ id, up, children }: { id: string; up: boolean; children: React.ReactNode }) {
  const [ref, box] = useSize<HTMLDivElement>();
  // on a desk it ends above what you can lose
  const height = box.w < 768 ? 104 : Math.max(150, Math.min(330, box.h - 282));
  return (
    <div className={`nstage ${up ? "" : "is-down"}`} ref={ref}>
      <div className="nchart">{box.w > 0 && <PriceBoard id={id} height={height} bare start="1D" />}</div>
      {children}
    </div>
  );
}

/** A note that exists: the same picture, locked, with what is left to do. */
function Written({ note, spot, read, now, onSettled }: { note: Note; spot?: number; read?: bigint; now: number; onSettled: () => void }) {
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; text: string; tx?: string }>();
  const cap = note.cap_bps / 100;
  const expired = Number(note.expiry) * 1000 <= now;
  const contract = notesContractOf(NET, note.id);
  // after 7 days without a price the premium goes back; the first contract has no such rule
  const late = Number(note.expiry) * 1000 + 7 * 86_400_000 <= now && contract === NET.d.notes;
  // what its owner couldn't receive waits in the contract, together with any other of theirs
  const owed = useLive(note.settled && BigInt(note.payout) ? `owed:${note.owner}` : null, async () => (await Notes.connect(NET, undefined, contract)).owed(note.owner), 60_000);
  const waits = !!owed.data && owed.data >= BigInt(note.payout);
  // the keeper usually settles it before anyone here does
  const events = useChainEvents();
  const paidIn = note.settled && !res?.tx ? events.data.find((e) => e.kind === "SETTLE" && e.noteId === Number(note.id))?.tx : undefined;
  // it settles at the first price after its end, which comes up to five minutes later
  const priced = read === undefined || read >= note.expiry;
  // what it comes to, at the price it ended on or at the one now
  const at = note.refunded ? undefined : note.settled ? px(note.settle_price) : spot;
  const move = at ? (at / px(note.strike) - 1) * (note.up ? 1 : -1) : 0;
  const worth = (note.settled ? n7(note.payout) : n7(note.notional) * (Number(note.leverage) / 1e7) * Math.min(cap / 100, Math.max(0, move))) - n7(note.premium);
  const act = async (what: "settle" | "refund" | "claim") => {
    setBusy(true);
    try {
      const signer = w.signer ?? (await w.startBurner());
      if (!signer) throw new Error("The test wallet could not be funded. Try again in a minute.");
      const n = await Notes.connect(NET, signer, contract);
      const r = what === "claim" ? await n.claim(note.owner) : await n[what](note.id);
      const booked = what !== "claim" && BigInt(r.result) > 0n && (await n.owed(note.owner)) >= BigInt(r.result);
      setRes({ ok: true, text: BigInt(r.result) ? `${booked ? "Booked for its owner:" : "Paid"} ${num(n7(r.result), 4)} USDC` : "It paid nothing", tx: r.txHash });
      owed.reload();
      onSettled();
      w.refresh();
    } catch (e) {
      const text = why(e);
      if (text === "Already settled") onSettled();
      else setRes({ ok: false, text });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Stage id={note.market} up={note.up}>
      <PayoffStage
        asset={note.market}
        bend={{ up: note.up, lev: Number(note.leverage) / 1e7, cap, notional: n7(note.notional) }}
        caps={[cap]}
        strike={px(note.strike)}
        premium={n7(note.premium)}
        ended={note.settled && !note.refunded ? { price: px(note.settle_price), payout: n7(note.payout) } : undefined}
        live={note.settled ? undefined : spot}
      />
      </Stage>
      <div className="wrap nbar">
        <div className="ticket is-done">
          <p>
            {waits ? "Waits for its owner" : note.refunded ? "No price came. Premium back" : note.settled ? "Settled, paid" : expired ? (priced ? "Ended, not settled" : "Ended. The next price decides") : "Ends in"}{" "}
            <b className="num">{note.settled ? (BigInt(note.payout) ? usd(n7(note.payout), 4) : "nothing") : expired ? "" : countdown(Number(note.expiry), now)}</b>
            {paidIn && <TxLink hash={paidIn}>receipt</TxLink>}
          </p>
          {at !== undefined && (
            <p className="stands">
              {note.settled ? "at" : "now"} {priceStr(at)} <b className="num">{signedUsd(worth)}</b>
            </p>
          )}
          {expired && priced && !note.settled && (
            <Btn type="button" className="btn btn-primary btn-lg" onClick={() => act("settle")} disabled={busy}>
              {busy ? "Settling…" : "Settle it"}
            </Btn>
          )}
          {expired && !priced && late && !note.settled && (
            <Btn type="button" className="btn btn-primary btn-lg" onClick={() => act("refund")} disabled={busy}>
              {busy ? "Sending…" : "Premium back"}
            </Btn>
          )}
          {waits && (
            <Btn type="button" className="btn btn-primary btn-lg" onClick={() => act("claim")} disabled={busy}>
              {busy ? "Sending…" : note.owner === w.address ? "Claim it" : "Send it to them"}
            </Btn>
          )}
          {res && (
            <p className={res.ok ? "ok-line" : "error-line"} role={res.ok ? "status" : "alert"}>
              {res.text} {res.tx && <TxLink hash={res.tx}>receipt</TxLink>}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
