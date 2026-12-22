import { useState } from "react";
import { Link } from "react-router-dom";
import { fundByKey, LIVE_FUNDS, useFunds, type FundView } from "../lib/chain";
import { useChainEvents } from "../lib/events";
import { useSize } from "../lib/motion";
import { AssetLogo, fundName } from "../ui/FundPlate";
import { Hero } from "../ui/Hero";
import { IconArrow } from "../ui/icons";
import { KeeperControl, KeeperRuns, useBench } from "../ui/KeeperBot";
import { LeverRow } from "../ui/LeverRow";
import { NoteLine } from "../ui/NoteLine";
import { Segmented } from "../ui/primitives";
import { Rig } from "../ui/Rig";
import { StressCard } from "../ui/StressCard";

export function Landing() {
  const funds = useFunds();
  const events = useChainEvents();
  const views = (funds.data ?? LIVE_FUNDS.map((info): FundView => ({ info }))).filter((v) => v.info.version === 2);

  return (
    <>
      <Hero fund={views.find((f) => f.info.key === "XLM3L")} events={events.data} rpcError={!!funds.error} />

      <section className="six" aria-labelledby="six-title">
        <div className="wrap six-top">
          <h2 id="six-title">Six levers, live.</h2>
          <Link to="/funds" className="text-link">
            All funds <IconArrow size={18} />
          </Link>
        </div>
        <LeverRow views={views} />
      </section>

      <NoteLine />
      <Stress />
      <Keep views={views} />
    </>
  );
}

/** The stress slider on the navy deck, with a switch between funds. */
function Stress() {
  const [key, setKey] = useState("XLM3L");
  return (
    <section className="paper worse" aria-labelledby="stress-title">
      <div className="wrap">
        <div className="worse-top">
          <h2 id="stress-title">Make today worse.</h2>
          <Segmented
            label="Fund to stress"
            value={key}
            onChange={setKey}
            options={LIVE_FUNDS.map((f) => ({
              value: f.key,
              label: (
                <span className="opt" aria-label={fundName(f)}>
                  <AssetLogo id={f.assetId} size={22} />
                  {f.long ? "" : "−"}
                  {Math.abs(f.target)}×
                </span>
              ),
            }))}
          />
        </div>
        <StressCard info={fundByKey(key)!} big />
      </div>
    </section>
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
            <div style={{ paddingTop: beam * 0.24, height: beam * 0.62 }}>
              <Rig
                lev={info.target}
                drift={focus ? focus.value / target - 1 : 0}
                width={beam}
                scale={beam * 0.0006}
                leg={beam * 0.37}
                label={`${fundName(info)} at ${focus ? focus.value.toFixed(2) : "…"} times, target ${target}`}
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
