import { useEffect, useRef, useState } from "react";
import { ASSETS, BLOCKED_REASON } from "@mochlos/sdk";
import { FUNDS, borrowReserve, debtSymbol, useFunds, usePools, type FundView, type Pools } from "../lib/chain";
import { ago, n7, pct, usd } from "../lib/format";
import { useNow } from "../lib/motion";
import { TapLink } from "../motion/kit";
import { BandGauge, fundState } from "../ui/BandGauge";
import { AssetLogo, FundGlyph, fundName, fundPath, fundPlain } from "../ui/FundPlate";
import { IconSearch } from "../ui/icons";
import { Num, Segmented, Shimmer, Stat } from "../ui/primitives";
import { SceneHead } from "../ui/Scene";
import { ErrorLine, StateCard } from "../ui/StateCard";
import { BtnLink } from "../motion/kit";
import { IconArrow } from "../ui/icons";

const kindOf = (v: FundView) => ASSETS.find((a) => a.id === v.info.assetId)!.kind;
const sum = (vs: FundView[] | undefined, pick: (v: NonNullable<FundView["snap"]>) => bigint) => vs?.reduce((a, v) => a + (v.snap ? n7(pick(v.snap)) : 0), 0);

export default function Funds() {
  const funds = useFunds();
  const pools = usePools();
  const now = useNow(5000);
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
  const debt = sum(funds.data, (s) => s.debt_value);
  const usdcR = pools.data?.[2].find((r) => r.symbol === "USDC");
  const priceTime = funds.data?.find((f) => f.snap)?.snap?.price_time;
  const match = views.filter((v) => (side === "all" || (side === "long") === v.info.long) && `${v.info.name} ${v.info.symbol} ${ASSETS.find((a) => a.id === v.info.assetId)?.name}`.toLowerCase().includes(q.toLowerCase()));
  const groups: { name: string; note?: string; rows: FundView[] }[] = [
    { name: "Crypto", rows: match.filter((v) => v.info.version === 2 && kindOf(v) === "crypto") },
    { name: "Metals", rows: match.filter((v) => v.info.version === 2 && kindOf(v) === "metal") },
    { name: "First version", note: "Still live and redeemable. Cranks on these pay only past the ripcord.", rows: match.filter((v) => v.info.version === 1) },
  ];

  return (
    <div className="page wrap">
      <SceneHead scene="rack" title="Leverage funds" lede="Buy one token and it holds the leverage for you. Buy and sell at what the fund is worth, whenever you like." stats={<>
          <Stat label="In all funds" cap={priceTime ? `Prices ${ago(Number(priceTime) * 1000, now)}` : "Reading…"}>
            {total !== undefined ? <Num value={total} prefix="$" digits={0} /> : <Shimmer w={160} h={44} />}
          </Stat>
          <Stat label="Exposure they hold" cap={debt !== undefined ? `${usd(debt, 0)} of it borrowed` : "Reading…"}>
            {coll !== undefined ? <Num value={coll} prefix="$" digits={0} /> : <Shimmer w={160} h={44} />}
          </Stat>
          <Stat label="Cost to borrow USDC" cap={usdcR ? `a year, ${pct(usdcR.util, 0)} lent out` : "Reading…"}>
            {usdcR ? pct(usdcR.borrowApr) : <Shimmer w={110} h={44} />}
          </Stat>
        </>} />
      <ErrorLine error={funds.error} retry={funds.reload} />

      <section className="fund-table" aria-label="Fund list">
        <div className="filter-row">
          <Segmented
            label="Direction"
            value={side}
            onChange={setSide}
            options={[
              { value: "all", label: "All", count: FUNDS.length },
              { value: "long", label: "Long", count: FUNDS.filter((f) => f.long).length },
              { value: "short", label: "Short", count: FUNDS.filter((f) => !f.long).length },
            ]}
          />
          <label className="search">
            <IconSearch size={20} />
            <span className="sr-only">Search funds</span>
            <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search funds" />
            <kbd>/</kbd>
          </label>
        </div>
        <div className="card table" role="table" aria-label="Leverage funds">
          <div className="tr th" role="row">
            <span role="columnheader">Fund</span>
            <span role="columnheader">Price per share</span>
            <span role="columnheader">Leverage now</span>
            <span role="columnheader">In the fund</span>
            <span role="columnheader">Borrow cost</span>
            <span role="columnheader" className="sr-only">
              Open
            </span>
          </div>
          {groups.map(
            (g) =>
              g.rows.length > 0 && (
                <div key={g.name} role="rowgroup">
                  <div className="group-row">
                    <strong>{g.name}</strong> {g.note && <span>{g.note}</span>}
                  </div>
                  {g.rows.map((v, i) => (
                    <FundRow key={v.info.key} v={v} pools={pools.data} total={total} i={i} />
                  ))}
                </div>
              ),
          )}
          {side !== "short" && !q && (
            <div role="rowgroup">
              <div className="group-row">
                <strong>Stocks</strong>
              </div>
              <div className="tr is-blocked" role="row">
                <span role="cell" className="cell-name">
                  <AssetLogo id="NDX" size={48} />
                  <span>
                    <strong>3× Nasdaq-100</strong>
                    <span className="sub">Not built until there is a live price</span>
                  </span>
                </span>
                <span role="cell" className="blocked-why">
                  {BLOCKED_REASON}
                </span>
              </div>
            </div>
          )}
          {match.length === 0 && (
            <StateCard kind="empty" title="No fund matches" art="/art/empty.webp">
              Clear the search or pick All.
            </StateCard>
          )}
        </div>
      </section>

      <div className="page-foot">
        <p>The Blend pools' lenders and the swap desk's inventory are the Mochlos team plus anyone who joins. BTC, ETH and gold do not exist on Stellar testnet, so those funds hold stand-in tokens we issue, priced by Reflector's real feeds.</p>
        <BtnLink to="/try" className="btn btn-primary btn-md">
          Try one <IconArrow size={18} />
        </BtnLink>
      </div>
    </div>
  );
}

function FundRow({ v, pools, total, i }: { v: FundView; pools?: Pools; total?: number; i: number }) {
  const { info, snap, cfg, state, error } = v;
  const l = snap ? Math.abs(n7(snap.leverage)) : undefined;
  const st = fundState(v);
  const apr = borrowReserve(info, pools)?.borrowApr;
  return (
    <TapLink i={i} press={0.995} className="tr" role="row" to={fundPath(info.key)} aria-label={`${fundName(info)}: open`}>
      <span role="cell" className="cell-name">
        <FundGlyph info={info} size={48} />
        <span>
          <strong>{fundName(info)}</strong>
          <span className="sub">{fundPlain(info)}</span>
        </span>
      </span>
      <span role="cell" className="num-cell price-cell">
        {snap ? <Num value={n7(snap.nav_per_share)} digits={4} prefix="$" /> : error ? <span className="err-text">can't read</span> : <Shimmer w={80} h={20} />}
      </span>
      <span role="cell" className="lev-cell">
        <span className="lev-top">
          {l !== undefined ? <Num value={l} digits={2} prefix={info.long ? "" : "−"} suffix="×" /> : <Shimmer w={60} h={20} />}
          <span className={`tone-${st.tone}`}>{st.text}</span>
        </span>
        {cfg && <BandGauge size="mini" value={l} target={Math.abs(info.target)} lo={n7(cfg.band_lo)} hi={n7(cfg.band_hi)} ripcord={n7(cfg.ripcord)} state={state} />}
      </span>
      <span role="cell" className="num-cell tvl-cell">
        {snap ? <Num value={n7(snap.nav)} digits={0} prefix="$" /> : <Shimmer w={60} h={20} />}
        {snap && total ? <i style={{ width: `${(n7(snap.nav) / total) * 100}%` }} aria-hidden="true" /> : null}
      </span>
      <span role="cell" className="num-cell cost-cell">
        {apr !== undefined ? pct(apr) : <Shimmer w={60} h={20} />}
        <span className="sub">in {debtSymbol(info)}</span>
      </span>
      <span role="cell" className="row-go" aria-hidden="true">
        <IconArrow size={20} />
      </span>
    </TapLink>
  );
}
