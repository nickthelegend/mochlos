import { useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { notesContractOf } from "@mochlos/sdk";
import { NET, useHoldings, useNotesBook } from "../lib/chain";
import { useChainEvents } from "../lib/events";
import { n7, signedPct, usd } from "../lib/format";
import { useNow } from "../lib/motion";
import { TRADE_ID } from "../lib/ticks";
import { useWallet } from "../lib/wallet";
import { Btn } from "../motion/kit";
import { ErrorLine } from "../ui/ErrorLine";
import { KeeperLog } from "../ui/KeeperLog";
import { fixed, Wait } from "../ui/kit";
import { Big, Page, PANEL, Stat } from "../ui/Page";
import { Sheet } from "../ui/Shell";
import { OldVault, VaultTicket } from "../ui/Ticket";
import { NoteBook } from "./Notes";

/** The vault behind the notes. The pool of the traders has its place on Earn. */
export default function Vault() {
  return useParams().of === "notes" || !TRADE_ID ? <NotesVault /> : <Navigate to="/earn" replace />;
}

/** What the vault has, and how much of it notes could still claim. */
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

  const share = has && owed !== undefined ? Math.min(1, owed / has) : 0;
  return (
    <Page title="Notes vault">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <section aria-label="Notes vault" className={`${PANEL} flex min-w-0 flex-col gap-8 p-7 max-lg:gap-5 max-lg:p-5`}>
            <div>
              <div className="text-[16px] text-t2">Notes vault</div>
              <Big>{has !== undefined ? `$${fixed(has, 0)}` : book.error ? "--" : <Wait w={280} />}</Big>
            </div>
            <div>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-hover" role="meter" aria-label="Locked behind notes" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
                {share ? <i className="rounded-full bg-accent" style={{ width: `max(10px, ${share * 100}%)` }} /> : null}
              </div>
              <div className="num mt-2 flex justify-between text-[14px] text-t3">
                <span>
                  <span className="text-t1">{owed === undefined ? "--" : usd(owed, owed ? 2 : 0)}</span> locked behind notes
                </span>
                <span>
                  <span className="text-t1">{free === undefined ? "--" : usd(free, 0)}</span> free
                </span>
              </div>
            </div>
            <dl className="grid grid-cols-3 gap-6 max-lg:grid-cols-2 max-lg:gap-4">
              <Stat k="Share price" v={v ? usd(n7(v.share_price), 4) : "--"} sub={v && opened ? `${signedPct(n7(v.share_price) - 1)} since ${opened.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}` : undefined} />
              <Stat k="Premiums taken in" v={v ? usd(n7(v.premiums)) : "--"} sub={later >= 0.005 ? `${usd(later)} still to earn` : undefined} />
              <Stat k="Paid out to notes" v={v ? usd(n7(v.payouts)) : "--"} />
            </dl>
            <ErrorLine error={book.error} retry={book.reload} />
          </section>
          {owes.length > 0 && (
            <section className="mt-10" aria-labelledby="owes-title">
              <h2 id="owes-title" className="mb-4 text-[24px] font-medium">
                Open notes
              </h2>
              <NoteBook notes={owes} now={now} empty="" />
            </section>
          )}
          <section className="mt-10" aria-labelledby="moves-title">
            <h2 id="moves-title" className="mb-4 text-[24px] font-medium">
              In and out
            </h2>
            <KeeperLog rows={moves} loading={events.loading} error={events.error} retry={events.reload} />
          </section>
        </div>
        <aside className="sticky top-[72px] max-lg:hidden" aria-label="Deposit or withdraw">
          {ticket}
        </aside>
      </div>

      <div className="buybar is-one" role="group" aria-label="Deposit bar">
        <Btn type="button" className="btn btn-primary btn-lg" onClick={() => setSheet(true)}>
          Deposit
        </Btn>
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Vault">
        {ticket}
      </Sheet>
    </Page>
  );
}
