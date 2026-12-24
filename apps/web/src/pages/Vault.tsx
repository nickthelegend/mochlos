import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { notesContractOf } from "@mochlos/sdk";
import { NET, useHoldings, useNotesBook } from "../lib/chain";
import { poolAt, useDesk } from "../lib/desk";
import { useChainEvents } from "../lib/events";
import { FRESH, now, TRADE_ID, useTick } from "../lib/ticks";
import { n7, signedPct, usd } from "../lib/format";
import { useNow } from "../lib/motion";
import { useWallet } from "../lib/wallet";
import { KeeperLog } from "../ui/KeeperLog";
import { Num, Segmented, Shimmer } from "../ui/primitives";
import { Sheet } from "../ui/Shell";
import { ErrorLine } from "../ui/ErrorLine";
import { OldVault, PoolTicket, VaultTicket } from "../ui/Ticket";
import { Btn } from "../motion/kit";
import { NoteBook } from "./Notes";

/** Two pots: the pool that pays traders who win, and the vault behind the notes. */
export default function Vault() {
  const notes = useParams().of === "notes" || !TRADE_ID;
  return notes ? <NotesVault /> : <TradePool />;
}

function Which({ of }: { of: "trade" | "notes" }) {
  const nav = useNavigate();
  if (!TRADE_ID) return null;
  return (
    <div className="vwhich">
      <Segmented
        label="Which money"
        value={of}
        onChange={(v) => nav(v === "notes" ? "/vault/notes" : "/vault")}
        options={[
          { value: "trade", label: "Trading" },
          { value: "notes", label: "Notes" },
        ]}
      />
    </div>
  );
}

/** The most all open positions could win is locked before they open: the bar shows it against everything there is. */
function TradePool() {
  const desk = useDesk();
  const w = useWallet();
  const holdings = useHoldings(w.address);
  const tick = useTick();
  const [sheet, setSheet] = useState(false);
  const d = desk.data;
  const has = d ? n7(d.pool.usdc) : undefined;
  const locked = d ? n7(d.pool.locked) : undefined;
  const books = Object.values(d?.markets ?? {}).map((m) => m.book);
  const held = (side: "long" | "short") => books.reduce((t, b) => t + n7(b[side].size), 0);
  const fresh = tick && now() - tick.at <= FRESH ? tick : undefined;
  // while something open has no price, nobody knows what the pool is worth
  const worth = d && poolAt(d, fresh, true) !== undefined ? n7(poolAt(d, fresh, false)!) : undefined;
  const ticket = <PoolTicket desk={d} holdings={holdings.data} onDone={desk.reload} />;
  return (
    <div className="page wrap vaultp">
      <div className="vtop">
        <aside className="vside" aria-label="Deposit or withdraw">
          {ticket}
        </aside>
        <section className="vstage" aria-labelledby="vault-title">
          <Which of="trade" />
          <h1 tabIndex={-1} id="vault-title">
            Every win is locked first.
          </h1>
          <img src="/art/scene/vault.webp" alt="" width={1536} height={764} fetchPriority="high" decoding="async" />
          <Bar has={has} owed={locked} label="Free share of the pool" />
          <dl className="vread">
            <div>
              <dt>Traders can win</dt>
              <dd>{locked !== undefined ? <Num value={locked} prefix="$" digits={0} /> : desk.error ? "–" : <Shimmer w={90} h={40} />}</dd>
            </div>
            <div className="is-free">
              <dt>Free</dt>
              <dd>{has !== undefined ? <Num value={has - locked!} prefix="$" digits={0} /> : desk.error ? "–" : <Shimmer w={150} h={40} />}</dd>
            </div>
          </dl>
          <ErrorLine error={desk.error} retry={desk.reload} />
        </section>
      </div>
      {d && (
        <section className="vearn" aria-label="Open positions and the pool's result">
          <p>
            <b>
              <Num value={held("long")} prefix="$" digits={0} />
            </b>{" "}
            long
          </p>
          <p>
            <b>
              <Num value={held("short")} prefix="$" digits={0} />
            </b>{" "}
            short
          </p>
          {worth !== undefined && d.pool.shares > 0n && (
            <p>
              <b className="num">{signedPct(worth / n7(d.pool.shares) - 1)}</b> since the first deposit
            </p>
          )}
        </section>
      )}
      <div className="buybar is-one" role="group" aria-label="Deposit bar">
        <Btn type="button" className="btn btn-primary btn-lg" onClick={() => setSheet(true)}>
          Deposit
        </Btn>
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Trading pool">
        {ticket}
      </Sheet>
    </div>
  );
}

function Bar({ has, owed, label }: { has?: number; owed?: number; label: string }) {
  const share = has && owed !== undefined ? Math.min(1, owed / has) : 0;
  return (
    <div className="vbar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((1 - share) * 100)}>
      {!!owed && <i className="is-owed" style={{ width: `max(10px, ${share * 100}%)` }} />}
      <i className="is-free" style={{ flex: has ? 1 : 0 }} />
    </div>
  );
}

/** One question, answered by a picture: the vault stands on its own money, and what notes could claim is cut out of it. */
function NotesVault() {
  const book = useNotesBook();
  const events = useChainEvents();
  const w = useWallet();
  const holdings = useHoldings(w.address);
  const now = useNow(1000);
  const [sheet, setSheet] = useState(false);
  const b = book.data;
  const v = b?.vault;
  // this vault only: the first contract keeps its own notes and its own money
  const moves = events.data.filter((e) => !e.first && (e.kind === "NOTE BUY" || e.kind === "VAULT" || e.kind === "SETTLE" || e.kind === "BOOKED"));
  const owes = (b?.open ?? []).filter((n) => notesContractOf(NET, n.id) === NET.d.notes);
  const has = v ? n7(v.assets) : undefined;
  const owed = v ? n7(v.locked) : undefined;
  // a premium is earned over its note's life: what is still to earn isn't in the share's price
  const later = v?.unearned ? n7(v.unearned) : 0;
  const free = v ? n7(v.free) : undefined;
  // one share cost $1.00 on the day of the first deposit
  const opened = events.data.filter((e) => e.kind === "VAULT" && !e.first).at(-1)?.at;
  const ticket = (
    <>
      <VaultTicket vault={v} holdings={holdings.data} onDone={book.reload} />
      <OldVault vault={b?.old} holdings={holdings.data} onDone={book.reload} />
    </>
  );

  return (
    <div className="page wrap vaultp">
      <div className="vtop">
        <aside className="vside" aria-label="Deposit or withdraw">
          {ticket}
        </aside>
        <section className="vstage" aria-labelledby="vault-title">
          <Which of="notes" />
          <h1 tabIndex={-1} id="vault-title">
            Can it pay everyone?
            {has !== undefined && owed !== undefined && <em>{has >= owed ? " Yes." : " No."}</em>}
          </h1>
          <img src="/art/scene/vault.webp" alt="" width={1536} height={764} fetchPriority="high" decoding="async" />
          <Bar has={has} owed={owed} label="Free share of the vault" />
          <dl className="vread">
            <div>
              <dt>Owed at most</dt>
              <dd>{owed !== undefined ? <Num value={owed} prefix="$" digits={owed ? 2 : 0} /> : book.error ? "–" : <Shimmer w={90} h={40} />}</dd>
            </div>
            <div className="is-free">
              <dt>Free</dt>
              <dd>{free !== undefined ? <Num value={free} prefix="$" digits={0} /> : book.error ? "–" : <Shimmer w={150} h={40} />}</dd>
            </div>
          </dl>
          <ErrorLine error={book.error} retry={book.reload} />
        </section>
      </div>

      <section className="vearn" aria-label="What the vault has earned">
        <p>
          <b>{v ? <Num value={n7(v.premiums)} prefix="$" /> : <Shimmer w={150} h={64} />}</b> taken in{later >= 0.005 && `, ${usd(later)} still to earn`}
        </p>
        <p>
          <b>{v ? <Num value={n7(v.payouts)} prefix="$" /> : <Shimmer w={150} h={64} />}</b> paid out
        </p>
        <p>
          <b className="num">{v ? signedPct(n7(v.share_price) - 1) : <Shimmer w={150} h={64} />}</b> {opened && `since ${opened.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`}
        </p>
      </section>

      {owes.length > 0 && (
        <section className="written" aria-labelledby="owes-title">
          <div className="sec-head">
            <h2 id="owes-title">What it could owe</h2>
          </div>
          <NoteBook notes={owes} now={now} empty="" />
        </section>
      )}
      <section className="flog vlog" aria-labelledby="moves-title">
        <h2 id="moves-title">In and out</h2>
        <KeeperLog rows={moves} loading={events.loading} error={events.error} retry={events.reload} />
      </section>

      <div className="buybar is-one" role="group" aria-label="Deposit bar">
        <Btn type="button" className="btn btn-primary btn-lg" onClick={() => setSheet(true)}>
          Deposit
        </Btn>
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Vault">
        {ticket}
      </Sheet>
    </div>
  );
}
