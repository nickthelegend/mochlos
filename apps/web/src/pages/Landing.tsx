import { Link } from "react-router-dom";
import { COIN_FUNDS, LIVE_FUNDS, STOCK_FUNDS, useFunds, type FundView } from "../lib/chain";
import { useChainEvents } from "../lib/events";
import { useSize } from "../lib/motion";
import { fundName } from "../ui/FundPlate";
import { Hero } from "../ui/Hero";
import { IconArrow } from "../ui/icons";
import { KeeperControl, KeeperRuns, useBench } from "../ui/KeeperBot";
import { LeverRow } from "../ui/LeverRow";
import { NoteLine } from "../ui/NoteLine";
import { Rig } from "../ui/Rig";

export function Landing() {
  const funds = useFunds();
  const events = useChainEvents();
  const see = (list: typeof LIVE_FUNDS) => list.map((info): FundView => funds.data?.find((v) => v.info.key === info.key) ?? { info });
  const stocks = see(STOCK_FUNDS);

  return (
    <>
      <Hero fund={stocks[0]} events={events.data} rpcError={!!funds.error} />

      <section className="six" aria-labelledby="six-title">
        <div className="wrap six-top">
          <h2 id="six-title">Stocks and ETFs, live.</h2>
          <Link to="/funds" className="text-link">
            All funds <IconArrow size={18} />
          </Link>
        </div>
        <LeverRow views={stocks} />
        <p className="wrap page-note">These are test tokens of ours, with no claim on a real share.</p>
        <h3 className="wrap six-more">Crypto and gold</h3>
        <LeverRow views={see(COIN_FUNDS)} />
      </section>

      <NoteLine />
      <Keep views={see(LIVE_FUNDS)} />
    </>
  );
}

/** The fund that has drifted the most, and the button that puts it back for a bounty. */
function Keep({ views }: { views: FundView[] }) {
  const focus = useBench(views);
  const [ref, box] = useSize<HTMLDivElement>();
  const info = focus?.info ?? LIVE_FUNDS[0];
  const beam = Math.min(760, box.w);
  const target = Math.abs(info.target);
  return (
    <section className="keep" aria-labelledby="keep-title">
      <div className="wrap">
        <h2 id="keep-title">
          Level a lever. <span>Get paid.</span>
        </h2>
        <div className="keep-in">
          <div className="keep-rig" ref={ref}>
            <div style={{ paddingTop: beam * 0.24, height: beam * 0.68 }}>
              <Rig
                lev={info.target}
                drift={focus ? focus.value / target - 1 : 0}
                width={beam}
                scale={beam * 0.00057}
                leg={beam * 0.37}
                label={`${fundName(info)} at ${focus ? focus.value.toFixed(2) : "…"} times, target ${target}`}
                floor
                tags={() => ({ mine: null, held: <b className="num">{fundName(info)}</b> })}
              />
            </div>
          </div>
          <div className="keep-act">
            <KeeperControl />
            <KeeperRuns limit={3} />
          </div>
        </div>
      </div>
    </section>
  );
}
