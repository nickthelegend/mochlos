import { useEffect, useRef, useState } from "react";
import { FUNDS, NET, borrowReserve, liquidationLeverage, useFunds, useOracle, usePool, type FundView } from "../lib/chain";
import { ago, compactUsd, n7, pct, usd } from "../lib/format";
import { useNow } from "../lib/motion";
import { FUND_META } from "../ui/FundPlate";
import { IconSearch } from "../ui/icons";
import { Num, Segmented, Shimmer, Stat } from "../ui/primitives";
import { StateCard, StateRow } from "../ui/StateCard";
import { FundRow } from "./Landing";

const COLORS = { XLM3L: "#2e3cf6", XLM2S: "#121a36", GOLD2L: "#a98a3c" } as const;

export default function Funds() {
  const funds = useFunds();
  const pool = usePool();
  const xlm = useOracle("XLM");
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
  const total = funds.data?.reduce((a, f) => a + (f.snap ? n7(f.snap.nav) : 0), 0);
  const coll = funds.data?.reduce((a, f) => a + (f.snap ? n7(f.snap.collateral_value) : 0), 0);
  const debt = funds.data?.reduce((a, f) => a + (f.snap ? n7(f.snap.debt_value) : 0), 0);
  const usdcR = pool.data?.find((r) => r.symbol === "USDC");
  const priceTime = funds.data?.find((f) => f.snap)?.snap?.price_time;
  const filtered = views.filter((v) => (side === "all" || (side === "long") === v.info.long) && `${v.info.name} ${v.info.key} ${v.info.asset}`.toLowerCase().includes(q.toLowerCase()));
  const groups: ("Crypto" | "Commodities")[] = ["Crypto", "Commodities"];

  return (
    <div className="page wrap">
      <header className="page-head with-art">
        <div>
          <h1 tabIndex={-1}>Leverage funds</h1>
          <p className="lede">Tokens that hold their leverage. Mint and redeem at NAV, inside our own Blend v2 pool priced by Reflector.</p>
        </div>
        <img className="page-head-art float" src="/art/more/funds-rack.webp" alt="Three porcelain lever instruments on a steel rail (3D render)" width={160} height={120} decoding="async" />
      </header>

      <section className="card summary" aria-label="Fund totals">
        <div className="summary-top">
          <span className="stat-label">Total NAV</span>
          <span className="big-num">{total !== undefined ? <Num value={total} prefix="$" digits={2} /> : funds.error ? <span className="err-text">Testnet RPC unreachable</span> : <Shimmer w={220} h={52} />}</span>
          <span className="cap">
            <span className="dot" aria-hidden="true" /> {priceTime ? `Reflector price ${ago(Number(priceTime) * 1000, now)}` : "reading…"} · across {FUNDS.length} funds · Blend pool {NET_POOL}
          </span>
          {funds.data && total ? (
            <>
              <div className="compo" aria-hidden="true">
                {funds.data.map((f) => (f.snap ? <span key={f.info.key} style={{ flexGrow: n7(f.snap.nav), background: COLORS[f.info.key] }} /> : null))}
              </div>
              <ul className="compo-legend">
                {funds.data.map((f) => (
                  <li key={f.info.key}>
                    <i style={{ background: COLORS[f.info.key] }} />
                    {f.info.key} {f.snap ? compactUsd(n7(f.snap.nav)) : "…"}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
        <div className="kpi-row">
          <Stat label="Funds live" cap={funds.data ? `${funds.data.filter((f) => f.snap?.wind_down).length} winding down` : "…"}>
            {funds.data ? funds.data.filter((f) => f.snap).length : <Shimmer w={30} h={22} />}
          </Stat>
          <Stat label="USDC borrow APR" cap={usdcR ? `utilisation ${pct(usdcR.util, 1)} · Blend rate model` : "Mochlos Blend pool"}>
            {usdcR ? pct(usdcR.borrowApr) : <Shimmer w={60} h={22} />}
          </Stat>
          <Stat label="Collateral in Blend" cap={debt !== undefined ? `against ${usd(debt)} borrowed` : "…"}>
            {coll !== undefined ? usd(coll) : <Shimmer w={80} h={22} />}
          </Stat>
          <Stat label="XLM · Reflector" cap={xlm.data?.last ? `${ago(Number(xlm.data.last.timestamp) * 1000, now)} · 5-min records` : "…"}>
            {xlm.data?.last ? usd(Number(xlm.data.last.price) / 1e14, 4) : <Shimmer w={60} h={22} />}
          </Stat>
        </div>
      </section>

      <section className="card fund-table" aria-label="Fund list">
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
            <IconSearch size={18} />
            <span className="sr-only">Search funds</span>
            <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search funds" />
            <kbd>/</kbd>
          </label>
        </div>
        <div className="table" role="table" aria-label="Leverage funds">
          <div className="tr th" role="row">
            <span role="columnheader">Fund</span>
            <span role="columnheader">NAV / share</span>
            <span role="columnheader">Live leverage</span>
            <span role="columnheader">TVL</span>
            <span role="columnheader">Borrow APR</span>
            <span role="columnheader" className="sr-only">
              Open
            </span>
          </div>
          {groups.map((g) => {
            const rows = filtered.filter((v) => FUND_META[v.info.key].group === g);
            if (!rows.length) return null;
            const tvl = rows.reduce((a, v) => a + (v.snap ? n7(v.snap.nav) : 0), 0);
            return (
              <div key={g} role="rowgroup">
                <div className="group-row">
                  {g} <span className="mono muted">{rows.length} · {compactUsd(tvl)}</span>
                </div>
                {rows.map((v) => (
                  <FundRow key={v.info.key} v={v} liq={liquidationLeverage(v.info, pool.data)} apr={borrowReserve(v.info, pool.data)?.borrowApr} />
                ))}
              </div>
            );
          })}
          {(side === "all" || side === "long") && !q && (
            <div role="rowgroup">
              <div className="group-row">
                Stocks <span className="mono muted">0 live</span>
              </div>
              <div className="tr">
                <StateRow kind="setup" title="3× Nasdaq-100 fund · needs a priced stock token" detail="Setup required: Pyth Pro key" art="/art/more/stock-index.webp" />
              </div>
            </div>
          )}
          {filtered.length === 0 && <StateCard kind="empty" title="No fund matches" art="/art/empty.webp">Clear the search or pick All.</StateCard>}
        </div>
      </section>
      <p className="honest wide">
        On testnet the Blend pool's lenders and the swap desk's inventory are the Mochlos team plus anyone who joins. The 2× Gold fund holds a GOLD stand-in token we issue, priced by Reflector's real XAU feed.
      </p>
    </div>
  );
}

const NET_POOL = `${NET.d.pool.slice(0, 4)}…${NET.d.pool.slice(-5)}`;
