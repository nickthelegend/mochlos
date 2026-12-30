import { FIRST_FUNDS, LIVE_FUNDS, useFunds, useNotesBook, type FundView } from "../lib/chain";
import { DEPLOY_LOG, mergeLogs, useChainEvents } from "../lib/events";
import { useNow } from "../lib/motion";
import { AgentConsole } from "../ui/AgentConsole";
import { IconChevron } from "../ui/icons";
import { KeeperBench, KeeperControl, KeeperRuns, OurKeeper, useBench } from "../ui/KeeperBot";
import { CrankBar, KeeperLog } from "../ui/KeeperLog";
import { ErrorLine } from "../ui/ErrorLine";
import { NoteBook } from "./Notes";

export default function Keeper() {
  const funds = useFunds();
  const book = useNotesBook();
  const events = useChainEvents();
  const now = useNow(1000);
  const focus = useBench(funds.data);
  const view = (key: string, info: FundView["info"]): FundView => funds.data?.find((v) => v.info.key === key) ?? { info };
  const open = book.data?.open ?? [];

  return (
    <div className="page keeperp">
      <section className="wrap kstage" aria-label="Keeper">
        <div className="kstage-copy">
          <h1 tabIndex={-1}>Level it. Get paid.</h1>
          <KeeperControl />
        </div>
        <KeeperBench focus={focus} />
      </section>
      <div className="wrap">
        <ErrorLine error={funds.error} retry={funds.reload} />
        <KeeperRuns fund={(focus?.info ?? LIVE_FUNDS[0]).key} />
        <OurKeeper />
        <section className="cranks" aria-label="Every fund">
          {LIVE_FUNDS.map((f) => (
            <CrankBar key={f.key} view={view(f.key, f)} onDone={funds.reload} />
          ))}
        </section>
        <details className="fold">
          <summary>
            First version <span className="num">{FIRST_FUNDS.length}</span> <IconChevron size={20} />
          </summary>
          <div className="cranks">
            {FIRST_FUNDS.map((f) => (
              <CrankBar key={f.key} view={view(f.key, f)} onDone={funds.reload} />
            ))}
          </div>
        </details>

        {open.length > 0 && (
          <section className="written" aria-labelledby="open-title">
            <div className="sec-head">
              <h2 id="open-title">Notes to settle</h2>
            </div>
            <NoteBook notes={open} now={now} empty="" />
          </section>
        )}
      </div>

      <AgentConsole />

      <section className="wrap flog" aria-labelledby="log-title">
        <h2 id="log-title">Every call</h2>
        <KeeperLog rows={mergeLogs(events.data, DEPLOY_LOG)} loading={events.loading} error={events.error} retry={events.reload} initial="rebalance" />
      </section>
    </div>
  );
}
