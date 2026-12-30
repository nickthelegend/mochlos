import { Link } from "react-router-dom";
import { LIVE_FUNDS, STOCK_FUNDS, useFunds, type FundView } from "../lib/chain";
import { useDesk, withRules } from "../lib/desk";
import { useSize } from "../lib/motion";
import { TRADE_MARKETS } from "../lib/trade";
import { fundName } from "../ui/FundPlate";
import { Hero } from "../ui/Hero";
import { IconArrow } from "../ui/icons";
import { KeeperControl, KeeperRuns, useBench } from "../ui/KeeperBot";
import { LeverRow } from "../ui/LeverRow";
import { Market } from "../ui/Market";
import { NoteLine } from "../ui/NoteLine";
import { Rig } from "../ui/Rig";

export function Landing() {
  const funds = useFunds();
  const desk = useDesk().data;
  const markets = TRADE_MARKETS.map((m) => withRules(m, desk));
  const see = (list: typeof LIVE_FUNDS) => list.map((info): FundView => funds.data?.find((v) => v.info.key === info.key) ?? { info });

  return (
    <>
      <Hero markets={markets} />

      <section className="six" aria-labelledby="six-title">
        <div className="wrap six-top">
          <h2 id="six-title">Long or short, day and night.</h2>
          <div className="six-links">
            <Link to="/cover" className="text-link">
              Cover shares you hold <IconArrow size={18} />
            </Link>
            <Link to="/cheat" className="text-link">
              Try to cheat <IconArrow size={18} />
            </Link>
          </div>
        </div>
        <div className="wrap">
          <Market markets={markets} />
        </div>
      </section>

      <section className="six" aria-labelledby="hold-title">
        <div className="wrap six-top">
          <h2 id="hold-title">Or hold it at 3×.</h2>
          <Link to="/funds" className="text-link">
            All funds <IconArrow size={18} />
          </Link>
        </div>
        <LeverRow views={see(STOCK_FUNDS)} />
      </section>

      <NoteLine />
      <Keep views={see(LIVE_FUNDS)} />
    </>
  );
}

/** A fund that is due, or the one that has drifted the most, and the button that puts it back for a bounty. */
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
            <KeeperRuns fund={info.key} limit={3} />
          </div>
        </div>
      </div>
    </section>
  );
}
