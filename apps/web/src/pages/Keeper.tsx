import { useState } from "react";
import { FUNDS, useFunds, useNotesBook, type FundView } from "../lib/chain";
import { DEPLOY_LOG, KEEPER_LOG, mergeLogs, useChainEvents } from "../lib/events";
import { useNow } from "../lib/motion";
import { AgentConsole } from "../ui/AgentConsole";
import { CrankBar, KeeperLog } from "../ui/KeeperLog";
import { Segmented } from "../ui/primitives";
import { ErrorLine } from "../ui/StateCard";
import { NoteBook } from "./Notes";

export default function Keeper() {
  const funds = useFunds();
  const book = useNotesBook();
  const events = useChainEvents();
  const now = useNow(1000);
  const [pane, setPane] = useState<"log" | "agent">("log");
  const rows = mergeLogs(events.data, [...KEEPER_LOG, ...DEPLOY_LOG]);
  const views: FundView[] = funds.data ?? FUNDS.map((info) => ({ info }));

  return (
    <div className="page wrap">
      <header className="page-head">
        <h1 tabIndex={-1}>Keeper</h1>
        <p className="lede">Anyone can rebalance a fund that leaves its band, and is paid a bounty for a ripcord. Anyone can settle an expired note.</p>
      </header>
      <div className="keeper-switch">
        <Segmented
          label="Panel"
          value={pane}
          onChange={setPane}
          options={[
            { value: "log", label: "Log" },
            { value: "agent", label: "Agent" },
          ]}
        />
      </div>
      <div className={`keeper-grid show-${pane}`}>
        <div className="keeper-main">
          <section className="card" aria-labelledby="crank-title">
            <h2 id="crank-title" className="card-title">
              Band state, live from chain
            </h2>
            <ErrorLine error={funds.error} retry={funds.reload} />
            <div className="cranks">
              {views.map((v) => (
                <CrankBar key={v.info.key} view={v} onDone={funds.reload} />
              ))}
            </div>
          </section>
          <section className="card" aria-labelledby="open-title">
            <h2 id="open-title" className="card-title with-icon">
              <img className="title-icon" src="/art/more/stopwatch.webp" alt="" width={40} height={40} loading="lazy" decoding="async" />
              Open notes and their expiry
            </h2>
            <NoteBook notes={book.data?.open ?? []} now={now} loading={book.loading} empty="No open notes, so nothing to settle." />
          </section>
          <div>
            <h2 className="section-title with-icon">
              <img className="title-icon" src="/art/more/log-tape.webp" alt="" width={40} height={40} loading="lazy" decoding="async" />
              Keeper log
            </h2>
            <p className="muted small">Live contract events from Soroban RPC since the deployment ledger, plus the repo's own deployment and keeper logs bundled with this build. Every row links to stellar.expert.</p>
            <KeeperLog rows={rows} loading={events.loading} error={events.error} retry={events.reload} />
          </div>
        </div>
        <aside className="keeper-side">
          <AgentConsole />
        </aside>
      </div>
    </div>
  );
}
