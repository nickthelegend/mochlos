/** Landing: the shares and ETFs as a list to pick from, the picked one's price and chart, and the way to hold it at 3x. */
import { useState } from "react";
import { ASSETS, isShare, priceSource, type AssetInfo } from "@mochlos/sdk";
import { STOCK_FUNDS, useOracle } from "../lib/chain";
import { priceStr, px, signedPct, trend } from "../lib/format";
import { useHistory } from "../lib/history";
import { useWidth } from "../lib/motion";
import { TapButton, TapLink } from "../motion/kit";
import { AssetLogo, fundPath } from "./FundPlate";
import { PriceBoard } from "./PriceBoard";
import { Btn, Shimmer } from "./primitives";
import { Spark } from "./Spark";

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
              {f.long ? "Up" : "Down"} {Math.abs(f.target)}× {picked.label}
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

/** The feed's last price, and a week of Gate's to compare it with. */
function useQuote(a: AssetInfo) {
  const read = useOracle(a.id);
  const week = useHistory(a, "1W").data;
  const spot = read.data ? px(read.data.last!.price) : undefined;
  return { spot, week: week?.map((p) => p.v), change: week && spot !== undefined ? spot / week[0].v - 1 : undefined, error: read.error };
}

/** On the first screen: the shares that have a fund, with their price now. */
export function Tape() {
  return (
    <div className="tape">
      {SHARES.filter((a) => STOCK_FUNDS.some((f) => f.assetId === a.id)).map((a) => (
        <TapeRow key={a.id} a={a} />
      ))}
    </div>
  );
}

function TapeRow({ a }: { a: AssetInfo }) {
  const { spot, week, change, error } = useQuote(a);
  return (
    <TapLink className="tape-row" to={fundPath(STOCK_FUNDS.find((f) => f.assetId === a.id)!.key)}>
      <AssetLogo id={a.id} size={36} />
      <b>{a.label}</b>
      <Spark points={week} up={(change ?? 0) >= 0} />
      <span className="num">{spot !== undefined ? priceStr(spot) : error ? "–" : <Shimmer w={76} h={18} />}</span>
    </TapLink>
  );
}

function Row({ a, on, pick }: { a: AssetInfo; on: boolean; pick: () => void }) {
  const { spot, week, change, error } = useQuote(a);
  const sides = STOCK_FUNDS.filter((f) => f.assetId === a.id).map((f) => `${f.long ? "Up" : "Down"} ${Math.abs(f.target)}×`);
  return (
    <TapButton type="button" className={`mkt-row ${on ? "on" : ""}`} aria-pressed={on} onClick={pick}>
      <AssetLogo id={a.id} size={44} />
      <span className="mkt-name">
        <b>{a.label}</b>
        {sides.join(" · ") || "Notes"}
      </span>
      <Spark points={week} up={(change ?? 0) >= 0} />
      <span className="mkt-price">
        <b className="num">{spot !== undefined ? priceStr(spot) : error ? "–" : <Shimmer w={84} h={20} />}</b>
        {change !== undefined && <span className={`num ${trend(change)}`}>{signedPct(change)}</span>}
      </span>
    </TapButton>
  );
}
