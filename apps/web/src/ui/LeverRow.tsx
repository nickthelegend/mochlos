/** The six live funds as six small levers on one rail, edge to edge. Where each fulcrum stands is its leverage. */
import { useState } from "react";
import type { FundView } from "../lib/chain";
import { n7 } from "../lib/format";
import { useSize } from "../lib/motion";
import { TapLink } from "../motion/kit";
import { AssetLogo, fundName, fundPath, leverLabel } from "./FundPlate";
import { Num, Shimmer } from "./primitives";
import { Rig } from "./Rig";

export function LeverRow({ views }: { views: FundView[] }) {
  const [ref, box] = useSize<HTMLDivElement>();
  const item = box.w < 768 ? Math.round(box.w * 0.64) : Math.max(210, box.w / views.length);
  return (
    <div className="lrow" ref={ref}>
      <div className="lrow-in">
        {views.map((v, i) => (
          <Small key={v.info.key} view={v} i={i} width={item} />
        ))}
      </div>
    </div>
  );
}

function Small({ view, i, width }: { view: FundView; i: number; width: number }) {
  const { info, snap, error } = view;
  const [over, setOver] = useState(false);
  const live = snap && snap.supply > 0n ? Math.abs(n7(snap.leverage)) / Math.abs(info.target) - 1 : 0;
  const beam = Math.min(320, width - 18);
  const leg = beam * 0.46;
  return (
    <TapLink i={i} press={0.985} to={fundPath(info.key)} className="lrow-item" style={{ width }} aria-label={`${leverLabel(view)}. Open the fund`} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}>
      <span className="lrow-stage" style={{ paddingBottom: leg }}>
        <Rig lev={info.target} drift={over ? live + 0.14 : live} width={beam} scale={beam * 0.00058} leg={leg} label="" />
      </span>
      <span className="lrow-name">
        <AssetLogo id={info.assetId} size={40} />
        <strong>{fundName(info)}</strong>
        <span>{snap ? <Num value={n7(snap.nav_per_share)} digits={4} prefix="$" /> : view.unpriced ? "No price now" : error ? <span className="err-text">Can't read</span> : <Shimmer w={74} h={18} />}</span>
      </span>
    </TapLink>
  );
}
