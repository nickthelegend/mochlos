import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ASSETS, assetInfo } from "@mochlos/sdk";
import { COIN_FUNDS, FIRST_FUNDS, FUNDS, STOCK_FUNDS, useFunds, type FundView } from "../lib/chain";
import { n7, priceStr, px, signedPct, trend, usd } from "../lib/format";
import { useHistory } from "../lib/history";
import { TapLink } from "../motion/kit";
import { fundState } from "../ui/BandGauge";
import { AssetLogo, fundName, fundPath, fundPlain } from "../ui/FundPlate";
import { IconChevron, IconSearch } from "../ui/icons";
import { Num, Segmented, Shimmer } from "../ui/primitives";
import { Spark } from "../ui/Spark";
import { ErrorLine } from "../ui/ErrorLine";

const sum = (vs: FundView[] | undefined, pick: (v: NonNullable<FundView["snap"]>) => bigint) => vs?.reduce((a, v) => a + (v.snap ? n7(pick(v.snap)) : 0), 0);
/** Every gauge has the same scale, so the knobs can be compared down the page. */
const FULL = 4;

export default function Funds() {
  const funds = useFunds();
  const [side, setSide] = useState<"all" | "long" | "short">("all");
  const [q, setQ] = useState("");
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        search.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const views: FundView[] = funds.data ?? FUNDS.map((info) => ({ info }));
  const total = sum(funds.data, (s) => s.nav);
  const coll = sum(funds.data, (s) => s.collateral_value);
  const hit = (words: string) => words.toLowerCase().includes(q.trim().toLowerCase());
  const match = views.filter((v) => (side === "all" || (side === "long") === v.info.long) && hit(`${v.info.name} ${v.info.symbol} ${ASSETS.find((a) => a.id === v.info.assetId)?.name}`));
  const of = (list: typeof FUNDS) => match.filter((v) => list.some((f) => f.key === v.info.key));
  const groups = [
    { name: "Stocks and ETFs", rows: of(STOCK_FUNDS) },
    { name: "Crypto and gold", rows: of(COIN_FUNDS) },
  ].filter((g) => g.rows.length);
  const first = of(FIRST_FUNDS);

  return (
    <div className="page wrap fundsp">
      <header className="ph">
        <h1 tabIndex={-1}>Funds</h1>
        <p className="ph-sum">
          <b>{total !== undefined ? <Num value={total} prefix="$" digits={0} /> : <Shimmer w={150} h={48} />}</b> in,{" "}
          <b>{coll !== undefined ? <Num value={coll} prefix="$" digits={0} /> : <Shimmer w={150} h={48} />}</b> at work
        </p>
      </header>
      <div className="filters">
        <Segmented
          label="Direction"
          value={side}
          onChange={setSide}
          size="lg"
          options={[
            { value: "all", label: "All" },
            { value: "long", label: "Up" },
            { value: "short", label: "Down" },
          ]}
        />
        <label className="search">
          <IconSearch size={20} />
          <span className="sr-only">Search funds</span>
          <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
          <kbd>/</kbd>
        </label>
      </div>
      <ErrorLine error={funds.error} retry={funds.reload} />

      {groups.map((g) => (
      <div className="frows" role="table" aria-label={g.name} key={g.name}>
        <div className="frow is-head" role="row">
          <span role="columnheader">{g.name}</span>
          <span role="columnheader">Price, 1 week</span>
          <span role="columnheader">Leverage</span>
          <span role="columnheader">Share</span>
          <span role="columnheader">Inside</span>
        </div>
        {g.rows.map((v, i) => (
          <FundRow key={v.info.key} v={v} i={i} />
        ))}
      </div>
      ))}
      {match.length === 0 && (
        <p className="none">
          Nothing matches.{" "}
          <button type="button" className="link-btn" onClick={() => { setQ(""); setSide("all"); }}>
            Clear
          </button>
        </p>
      )}

      {first.length > 0 && (
        <details className="fold fr-old" open={!!q}>
          <summary>
            First version <span className="num">{first.length}</span> <IconChevron size={20} />
          </summary>
          <div className="frows" role="table" aria-label={`The first ${FIRST_FUNDS.length} funds`}>
            {first.map((v, i) => (
              <FundRow key={v.info.key} v={v} i={i} />
            ))}
          </div>
        </details>
      )}
      <p className="page-note">
        Test tokens of ours, with no claim on a real share or coin. <Link to="/docs#risks">Risks</Link>
      </p>
    </div>
  );
}

function FundRow({ v, i }: { v: FundView; i: number }) {
  const { info, snap, cfg, error } = v;
  const l = snap ? Math.abs(n7(snap.leverage)) : undefined;
  const st = fundState(v);
  const spot = snap ? px(info.long ? snap.collateral_price : snap.debt_price) : undefined;
  const week = useHistory(assetInfo(info.assetId), "1W").data;
  const change = week && spot !== undefined ? spot / week[0].v - 1 : undefined;
  const at = (x: number) => `${Math.min(100, (x / FULL) * 100)}%`;
  const say = l === undefined ? (v.unpriced ? "no price now" : "reading") : `${l.toFixed(2)} times now`;
  return (
    <TapLink i={i} press={0.995} className="frow" role="row" to={fundPath(info.key)} title={fundPlain(info)} aria-label={`${fundName(info)}: ${say}. Open the fund`}>
      <span role="cell" className="fr-name">
        <AssetLogo id={info.assetId} size={52} />
        <strong>{fundName(info)}</strong>
      </span>
      <span role="cell" className="fr-price">
        <Spark points={week?.map((p) => p.v)} up={(change ?? 0) >= 0} />
        <span>
          <b className="num">{spot !== undefined ? priceStr(spot) : error ? "–" : <Shimmer w={90} h={22} />}</b>
          {change !== undefined && <span className={`num ${trend(change)}`}>{signedPct(change)}</span>}
        </span>
      </span>
      <span role="cell" className="fr-lev">
        <b>{l !== undefined ? <Num value={l} digits={2} prefix={info.long ? "" : "−"} suffix="×" /> : v.unpriced ? "–" : error ? <span className="err-text">Can't read</span> : <Shimmer w={92} h={30} />}</b>
        <span className="fr-gauge" aria-hidden="true">
          {cfg && (
            <>
              <i className="is-band" style={{ left: at(n7(cfg.band_lo)), right: `calc(100% - ${at(n7(cfg.band_hi))})` }} />
              <i className="is-rip" style={{ left: at(n7(cfg.ripcord)) }} />
            </>
          )}
          {l !== undefined && <img src="/art/rig/knob.webp" alt="" width={34} height={34} style={{ left: at(l) }} />}
        </span>
        {st.tone !== "teal" && (snap || v.unpriced) && <span className={`fr-state tone-${st.tone}`}>{v.unpriced ? "No price now" : st.text}</span>}
      </span>
      <span role="cell" className="num fr-share" data-label="Share">
        {snap ? usd(n7(snap.nav_per_share), 4) : error ? "–" : <Shimmer w={80} h={22} />}
      </span>
      <span role="cell" className="num fr-in" data-label="Inside">
        {snap ? usd(n7(snap.nav), 0) : error ? "–" : <Shimmer w={60} h={22} />}
      </span>
    </TapLink>
  );
}
