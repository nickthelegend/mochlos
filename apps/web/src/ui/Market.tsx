/** Landing: the shares and ETFs as a list to pick from, the picked one's price and chart, and the way to hold it at 3x. */
import { useState } from "react";
import { ASSETS, isShare, priceSource, type AssetInfo } from "@mochlos/sdk";
import { STOCK_FUNDS, useOracle } from "../lib/chain";
import { priceStr, px, signedPct, trend } from "../lib/format";
import { useHistory } from "../lib/history";
import { useWidth } from "../lib/motion";
import { TapButton } from "../motion/kit";
import { AssetLogo, fundPath } from "./FundPlate";
import { PriceBoard } from "./PriceBoard";
import { Btn, Shimmer } from "./primitives";

const SHARES = ASSETS.filter((a) => isShare(a.id));

export function Market() {
  const [picked, setPicked] = useState(SHARES[0]);
  const [ref, w] = useWidth<HTMLDivElement>(1200);
  const funds = STOCK_FUNDS.filter((f) => f.assetId === picked.id);
  return (
    <div className="mkt" ref={ref}>
      <div className="mkt-one">
        <PriceBoard
          key={picked.id}
          id={picked.id}
          height={w < 700 ? 220 : 340}
          name={
            <h3>
              <AssetLogo id={picked.id} size={52} />
              {picked.label}
              <span>{picked.name}</span>
            </h3>
          }
        />
        <div className="mkt-act">
          {funds.map((f) => (
            <Btn key={f.key} size="lg" variant={f.long ? "primary" : "ghost"} to={fundPath(f.key)}>
              {f.long ? `Buy ${f.target}× ${picked.label}` : `${Math.abs(f.target)}× short`}
            </Btn>
          ))}
          {funds.length === 0 && (
            <Btn size="lg" to={`/notes/${picked.id}`}>
              Buy a capped note
            </Btn>
          )}
          <p>{funds.length ? "Resets once a day. You can lose most of it." : "The most you can lose is what you pay."}</p>
        </div>
      </div>
      <div className="mkt-list" role="group" aria-label="Stocks and ETFs">
        {SHARES.map((a) => (
          <Row key={a.id} a={a} on={a.id === picked.id} pick={() => setPicked(a)} />
        ))}
      </div>
      <p className="mkt-src">
        {priceSource(picked)} These are test tokens of ours, with no claim on a real share.
      </p>
    </div>
  );
}

function Row({ a, on, pick }: { a: AssetInfo; on: boolean; pick: () => void }) {
  const read = useOracle(a.id);
  const week = useHistory(a, "1W").data;
  const spot = read.data ? px(read.data.last!.price) : undefined;
  const change = week && spot !== undefined ? spot / week[0].v - 1 : undefined;
  const long = STOCK_FUNDS.some((f) => f.assetId === a.id);
  return (
    <TapButton type="button" className={`mkt-row ${on ? "on" : ""}`} aria-pressed={on} onClick={pick}>
      <AssetLogo id={a.id} size={44} />
      <span className="mkt-name">
        <b>{a.label}</b>
        {long ? "3× fund" : "Notes"}
      </span>
      <Spark points={week?.map((p) => p.v)} up={(change ?? 0) >= 0} />
      <span className="mkt-price">
        <b className="num">{spot !== undefined ? priceStr(spot) : read.error ? "–" : <Shimmer w={84} h={20} />}</b>
        {change !== undefined && <span className={`num ${trend(change)}`}>{signedPct(change)}</span>}
      </span>
    </TapButton>
  );
}

/** A week in 96 by 34 pixels. */
function Spark({ points, up }: { points?: number[]; up: boolean }) {
  if (!points) return <span className="spark" />;
  const [lo, hi] = [Math.min(...points), Math.max(...points)];
  const d = points.map((v, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * 96).toFixed(1)},${(32 - ((v - lo) / (hi - lo || 1)) * 30).toFixed(1)}`).join("");
  return (
    <svg className={`spark ${up ? "up" : "down"}`} viewBox="0 0 96 34" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
