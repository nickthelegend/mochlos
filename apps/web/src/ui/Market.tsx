/** Landing: the ETFs and stocks as a list to pick from, the picked one's price and chart, and the way to trade it. */
import { useState } from "react";
import { assetInfo, priceSource } from "@mochlos/sdk";
import { priceStr, signedPct, trend } from "../lib/format";
import { useHistory } from "../lib/history";
import { useWidth } from "../lib/motion";
import { usePrice } from "../lib/ticks";
import { tradePath, type Market as Traded } from "../lib/trade";
import { TapButton, TapLink } from "../motion/kit";
import { AssetLogo } from "./FundPlate";
import { PriceBoard } from "./PriceBoard";
import { Btn, Shimmer } from "./primitives";
import { Spark } from "./Spark";

export function Market({ markets }: { markets: Traded[] }) {
  const [at, setAt] = useState(markets[0].id);
  const picked = markets.find((m) => m.id === at)!;
  const a = assetInfo(at);
  const { price, error } = usePrice(picked);
  const [ref, w] = useWidth<HTMLDivElement>(1200);
  return (
    <div className="mkt" ref={ref}>
      <div className="mkt-one">
        <PriceBoard
          key={at}
          id={at}
          live={{ price, error }}
          height={w < 700 ? 220 : 340}
          name={
            <h3>
              <AssetLogo id={at} size={52} />
              {a.label}
              <span>{a.name}</span>
            </h3>
          }
        />
        <div className="mkt-act">
          <Btn size="lg" to={tradePath(at)}>
            Trade {a.label}{picked.read ? ` up to ${picked.max}×` : ""}
          </Btn>
        </div>
      </div>
      <div className="mkt-list" role="group" aria-label="Stocks and ETFs">
        {markets.map((m) => (
          <Row key={m.id} m={m} on={m.id === at} pick={() => setAt(m.id)} />
        ))}
      </div>
      <p className="mkt-src">
        {priceSource(a)} These are test tokens of ours, with no claim on a real share.
      </p>
    </div>
  );
}

/** The price now, the week behind it, and how far it came. */
function useWeek(m: Traded) {
  const { price, error } = usePrice(m);
  const week = useHistory(assetInfo(m.id), "1W").data;
  return { price, week: week?.map((p) => p.v), change: week && price !== undefined ? price / week[0].v - 1 : undefined, error };
}

/** On the first screen: three to start with, with their price now. */
export function Tape({ markets }: { markets: Traded[] }) {
  return (
    <div className="tape">
      {markets.map((m) => (
        <TapeRow key={m.id} m={m} />
      ))}
    </div>
  );
}

function TapeRow({ m }: { m: Traded }) {
  const { price, week, change, error } = useWeek(m);
  return (
    <TapLink className="tape-row" to={tradePath(m.id)}>
      <AssetLogo id={m.id} size={36} />
      <b>{assetInfo(m.id).label}</b>
      <Spark points={week} up={(change ?? 0) >= 0} />
      <span className="num">{price !== undefined ? priceStr(price) : error ? "No price" : <Shimmer w={76} h={18} />}</span>
    </TapLink>
  );
}

function Row({ m, on, pick }: { m: Traded; on: boolean; pick: () => void }) {
  const { price, week, change, error } = useWeek(m);
  return (
    <TapButton type="button" className={`mkt-row ${on ? "on" : ""}`} aria-pressed={on} onClick={pick}>
      <AssetLogo id={m.id} size={44} />
      <span className="mkt-name">
        <b>{assetInfo(m.id).label}</b>
        {m.read && <span className="num">{m.max}×</span>}
      </span>
      <Spark points={week} up={(change ?? 0) >= 0} />
      <span className="mkt-price">
        <b className="num">{price !== undefined ? priceStr(price) : error ? "No price" : <Shimmer w={84} h={20} />}</b>
        {change !== undefined && <span className={`num ${trend(change)}`}>{signedPct(change)}</span>}
      </span>
    </TapButton>
  );
}
