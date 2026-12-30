/** One price, large, with its chart. Used wherever somebody can buy, so nobody has to scroll for it. */
import { useState, type ReactNode } from "react";
import { assetInfo } from "@mochlos/sdk";
import { useOracle } from "../lib/chain";
import { ago, priceStr, px, signedPct, trend } from "../lib/format";
import { dateOn, gatePair, RANGES, useHistory, type Range } from "../lib/history";
import { useNow } from "../lib/motion";
import { ErrorLine } from "./ErrorLine";
import { LineChart, type Marker, type Pt } from "./LineChart";
import { Segmented, Shimmer } from "./primitives";

/** Another line for the same board, such as what a share of the fund was worth. */
export interface OtherLine {
  value: string;
  label: string;
  data: Pt[];
  markers?: Marker[];
  fmt: (v: number) => string;
  change?: boolean;
}

/** `bare`: the chart alone, where the page already says the price. `live`: the price orders fill at, in place of the feed's. */
export function PriceBoard({ id, height, name, others = [], bare, live, start = "1W" }: { id: string; height: number; name?: ReactNode; others?: OtherLine[]; bare?: boolean; live?: { price?: number; error?: string }; start?: Range }) {
  const asset = assetInfo(id);
  const listed = !!gatePair(asset);
  const [range, setRange] = useState<Range>(start);
  const [line, setLine] = useState("price");
  const now = useNow(30_000);
  const oracle = useOracle(id);
  const past = useHistory(asset, range);
  const other = others.find((o) => o.value === line);
  // what the contracts act on is the number; Gate's history is only the line behind it
  const read = oracle.data?.last;
  const spot = live ? live.price : read ? px(read.price) : undefined;
  const own = (oracle.data?.history ?? []).map((p) => ({ t: Number(p.timestamp) * 1000, v: px(p.price) })).reverse();
  const data = other ? other.data : listed && !past.error ? (past.data ?? []) : own;
  const big = other ? data.at(-1)?.v : spot;
  const first = data[0]?.v;
  const fmt = other?.fmt ?? priceStr;
  const change = first !== undefined && big !== undefined && other?.change !== false ? big / first - 1 : undefined;
  return (
    <div className="board">
      {!bare && (
      <div className="board-head">
        {name}
        <p className="board-now">
          <strong className="num">{big !== undefined ? fmt(big) : live?.error ? <span role="status" style={{ fontSize: 20 }}>No price now</span> : live || past.loading || oracle.loading ? <Shimmer w={220} h={60} /> : "–"}</strong>
          {change !== undefined && (
            <span className={`num ${trend(change)}`}>
              {signedPct(change)} <i>{other || !listed || past.error ? "" : range}</i>
            </span>
          )}
        </p>
        {others.length > 0 && <Segmented label="Line" value={line} onChange={setLine} options={[{ value: "price", label: asset.label }, ...others.map((o) => ({ value: o.value, label: o.label }))]} />}
      </div>
      )}
      {oracle.error && !other && !live && <ErrorLine error={oracle.error} retry={oracle.reload} />}
      {data.length >= 2 ? (
        <LineChart data={data} markers={other?.markers} fmt={fmt} ariaLabel={`${other?.label ?? asset.label} chart`} height={height} xFmt={!other && listed && !past.error ? dateOn(range) : undefined} />
      ) : (
        <div className="chart-wait" style={{ height }}>{past.loading || oracle.loading ? "Reading prices…" : "Not enough points yet"}</div>
      )}
      <div className="board-foot">
        {!other && listed && <Segmented label="Range" value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r, label: r }))} />}
        {!other && read && !live && (
          <span className="board-when">
            {bare ? "" : `Price ${ago(Number(read.timestamp) * 1000, now)}`}
            {listed && !past.error ? (bare ? "Line from Gate" : ", line from Gate") : ""}
          </span>
        )}
      </div>
    </div>
  );
}
