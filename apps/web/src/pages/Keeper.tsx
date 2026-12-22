import { FIRST_FUNDS, LIVE_FUNDS, useFunds, useNotesBook, type FundView } from "../lib/chain";
import { DEPLOY_LOG, mergeLogs, useChainEvents } from "../lib/events";
import { useNow } from "../lib/motion";
import { AgentConsole } from "../ui/AgentConsole";
import { KeeperBench, KeeperControl, KeeperRuns, useBench } from "../ui/KeeperBot";
import { CrankBar, KeeperLog } from "../ui/KeeperLog";
import { ErrorLine } from "../ui/StateCard";
import { NoteBook } from "./Notes";

export default function Keeper() {
  const funds = useFunds();
  const book = useNotesBook();
  const events = useChainEvents();
  const now = useNow(1000);
  const focus = useBench(funds.data);
  const view = (key: string, info: FundView["info"]): FundView => funds.data?.find((v) => v.info.key === key) ?? { info };

  return (
    <div className="page wrap">
      <section className="kbot" aria-label="Keeper">
        <div className="kbot-copy">
          <h1 tabIndex={-1}>Level a fund. Get paid.</h1>
          <p className="lede">A fund that drifts pays the first person to put it back. Press the button and this tab does it for every fund, until you stop it.</p>
          <KeeperControl />
        </div>
        <KeeperBench focus={focus} />
      </section>
      <KeeperRuns />
      <ErrorLine error={funds.error} retry={funds.reload} />

      <section className="card" aria-labelledby="crank-title">
        <h2 id="crank-title" className="card-title">
          Or crank one by hand
        </h2>
        <div className="cranks">
          {LIVE_FUNDS.map((f) => (
            <CrankBar key={f.key} view={view(f.key, f)} onDone={funds.reload} />
          ))}
        </div>
        <details className="fold is-flat">
          <summary>The first {FIRST_FUNDS.length} funds, which pay only past the ripcord</summary>
          <div className="cranks">
            {FIRST_FUNDS.map((f) => (
              <CrankBar key={f.key} view={view(f.key, f)} onDone={funds.reload} />
            ))}
          </div>
        </details>
      </section>

      <div className="keeper-grid">
        <div className="keeper-col">
        <section className="card" aria-labelledby="open-title">
          <h2 id="open-title" className="card-title">
            Notes waiting to settle
          </h2>
          <p className="muted">Anyone can settle an expired note; the keeper above does it too. The holder is paid, not the caller.</p>
          <NoteBook notes={book.data?.open ?? []} now={now} loading={book.loading} empty="No note is open, so there is nothing to settle." />
        </section>
        <section>
          <h2 className="section-title">What keepers have done</h2>
          <KeeperLog rows={mergeLogs(events.data, DEPLOY_LOG)} loading={events.loading} error={events.error} retry={events.reload} initial="rebalance" />
        </section>
        </div>
        <AgentConsole />
      </div>
    </div>
  );
}
