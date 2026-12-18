import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { txUrl } from "@mochlos/sdk";
import { FUNDS, NET, borrowReserve, liquidationLeverage, readFund, useHoldings, useOracle, usePool } from "../lib/chain";
import { mergeLogs, KEEPER_LOG, useChainEvents } from "../lib/events";
import { ago, lev, n7, num, pct, priceStr, signedPct, usd } from "../lib/format";
import { markSeries, moveTo, navSeries } from "../lib/math";
import { useNow } from "../lib/motion";
import { useLive } from "../lib/store";
import { useWallet } from "../lib/wallet";
import { BandGauge, stateLabel, stateTone } from "../ui/BandGauge";
import { FUND_META, FundGlyph, fundName, fundPath } from "../ui/FundPlate";
import { KeeperLog } from "../ui/KeeperLog";
import { LineChart } from "../ui/LineChart";
import { Chip, Num, Segmented, Shimmer, Stamp, Stat } from "../ui/primitives";
import { Sheet } from "../ui/Shell";
import { SpecSheet } from "../ui/SpecSheet";
import { ErrorLine, StateCard } from "../ui/StateCard";
import { FundTicket } from "../ui/Ticket";
import { Btn, BtnLink, Indicator, useGroupId } from "../motion/kit";

export default function FundDetail() {
  const { key } = useParams();
  const info = FUNDS.find((f) => f.key === key);
  // each fund page is its own route, so its switch indicator is its own (no slide across the page change)
  const levGroup = useGroupId("lev-switch");
  const fund = useLive(info ? `fund:${info.key}` : null, () => readFund(info!), 20_000);
  const pool = usePool();
  const oracle = useOracle(info ? (info.asset === "Gold" ? "GOLD" : "XLM") : null);
  const events = useChainEvents();
  const w = useWallet();
  const holdings = useHoldings(w.address);
  const now = useNow(5000);
  const [series, setSeries] = useState<"price" | "nav" | "lev">("price");
  const [sheet, setSheet] = useState(false);

  if (!info)
    return (
      <div className="page wrap">
        <StateCard kind="empty" title="No such fund" art="/art/more/lost-pivot.webp" action={<BtnLink to="/funds" className="btn btn-ghost btn-sm">All funds</BtnLink>}>
          Mochlos has three funds on testnet: 3× XLM, −2× XLM and 2× Gold.
        </StateCard>
      </div>
    );

  const v = fund.data;
  const s = v?.snap;
  const c = v?.cfg;
  const m = FUND_META[info.key];
  const reserve = borrowReserve(info, pool.data);
  const liq = liquidationLeverage(info, pool.data);
  const levNow = s ? n7(s.leverage) : undefined;
  const myEvents = (events.data ?? []).filter((e) => e.target === info.key);
  const lastChange = myEvents.find((e) => ["MINT", "REDEEM", "ROUTINE", "RIPCORD", "UNWIND"].includes(e.kind))?.at.getTime() ?? 0;
  const marks = s && oracle.data ? markSeries(info, s, oracle.data.history, lastChange) : [];
  const evPts = navSeries(myEvents.filter((e) => e.navPerShare !== undefined || e.leverage !== undefined), s);
  const merged = [...evPts, ...marks].sort((a, b) => a.t - b.t);
  const rebalances = myEvents.filter((e) => ["ROUTINE", "RIPCORD", "UNWIND"].includes(e.kind));
  const hist = oracle.data?.history ?? [];
  const priceData = hist.map((p) => ({ t: Number(p.timestamp) * 1000, v: Number(p.price) / 1e14 }));
  const chartData = series === "price" ? priceData : merged.map((p) => ({ t: p.t, v: series === "nav" ? p.nav : Math.abs(p.lev) })).filter((p) => Number.isFinite(p.v));
  const markers = myEvents
    .filter((e) => (series === "nav" ? e.navPerShare !== undefined : series === "lev" ? e.leverage !== undefined : false))
    .map((e) => ({ t: e.at.getTime(), v: series === "nav" ? e.navPerShare! : Math.abs(e.leverage!), label: `${e.kind} ${e.detail}`, href: txUrl(NET, e.tx) }));
  const first = chartData[0]?.v;
  const lastV = chartData.at(-1)?.v;
  const priceAge = s ? ago(Number(s.price_time) * 1000, now) : "…";
  const asset = info.asset === "Gold" ? "Gold (XAU)" : "XLM";
  const rows = (v: number | null, what: string) => (v === null ? "–" : `${what} if ${info.asset} moves ${signedPct(v, 1)}`);
  const lo = c ? n7(c.band_lo) : info.band[0];
  const hi = c ? n7(c.band_hi) : info.band[1];
  const rip = c ? n7(c.ripcord) : Math.abs(info.ripcord);
  const shares = holdings.data?.shares[info.key];

  return (
    <div className="page wrap detail">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/funds">Funds</Link> <span aria-hidden="true">/</span> <span aria-current="page">{fundName(info)}</span>
      </nav>
      <header className="detail-head">
        <FundGlyph info={info} size={72} />
        <div>
          <h1 tabIndex={-1}>
            {fundName(info)} <Stamp tone={m.tone}>{m.stamp}</Stamp>
          </h1>
          <p className="muted">
            {m.line}, SEP-41 token {info.key}
            {info.standIn && ". Collateral is a GOLD stand-in token we issue, priced by Reflector XAU"}
          </p>
        </div>
        <div className="detail-head-side">
          <Chip tone={stateTone(v?.state)} dot>
            {stateLabel(v?.state)}
          </Chip>
          <nav className="seg lev-switch" aria-label="Switch fund">
            {FUNDS.map((f) => (
              <Link key={f.key} to={fundPath(f.key)} className={f.key === info.key ? "on" : ""} aria-current={f.key === info.key ? "page" : undefined}>
                {f.key === info.key && <Indicator group={levGroup} />}
                {fundName(f)}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      {fund.error && <ErrorLine error={fund.error} retry={fund.reload} />}
      {v?.error && <ErrorLine error={`Can't read fund: ${v.error}`} retry={fund.reload} />}

      <section className="card stat-strip" aria-label="Fund stats">
        <Stat label="NAV / share" cap={s ? `as of ${priceAge}` : "…"}>
          {s ? <Num value={n7(s.nav_per_share)} digits={4} prefix="$" /> : <Shimmer w={80} h={22} />}
        </Stat>
        <Stat label="Live leverage" cap={`target ${lev(info.target)} · ${stateLabel(v?.state)}`}>
          {levNow !== undefined ? lev(levNow) : <Shimmer w={60} h={22} />}
        </Stat>
        <Stat label="TVL" cap={s ? `${num(n7(s.supply), 2)} shares` : "…"}>
          {s ? usd(n7(s.nav)) : <Shimmer w={70} h={22} />}
        </Stat>
        <Stat label={`${asset} price`} cap={`Reflector · ${priceAge}`}>
          {s ? priceStr(Number(info.long ? s.collateral_price : s.debt_price) / 1e14) : <Shimmer w={70} h={22} />}
        </Stat>
        <Stat label="Borrow APR" cap={`${info.long ? "USDC" : "XLM"} · Blend, variable`}>
          {reserve ? pct(reserve.borrowApr) : <Shimmer w={50} h={22} />}
        </Stat>
        <Stat label="Rebalances" cap={rebalances[0] ? `last ${ago(rebalances[0].at, now)}` : "none since deploy"}>
          {events.data ? rebalances.length : <Shimmer w={30} h={22} />}
        </Stat>
      </section>

      <div className="detail-grid">
        <div className="detail-main">
          <section className="card chart-card" aria-label="Chart">
            <div className="chart-head">
              <div>
                <span className="stat-label">{series === "price" ? `${asset} · Reflector` : series === "nav" ? "NAV per share" : "Live leverage"}</span>
                <span className="big-num">{lastV !== undefined ? (series === "lev" ? `${lastV.toFixed(3)}×` : series === "price" ? priceStr(lastV) : <Num value={lastV} digits={6} prefix="$" tick={false} />) : <Shimmer w={140} h={40} />}</span>
                <span className="cap">
                  {first !== undefined && lastV !== undefined && series !== "lev" ? <span className={lastV >= first ? "up" : "down"}>{signedPct(lastV / first - 1)}</span> : null}{" "}
                  {series === "price" ? `last ${hist.length} Reflector records (5 min each)` : "fund events (hollow markers) + the current position marked to each Reflector record since its last change"}
                </span>
              </div>
              <Segmented
                label="Series"
                value={series}
                onChange={setSeries}
                options={[
                  { value: "price", label: "Price" },
                  { value: "nav", label: "NAV" },
                  { value: "lev", label: "Leverage" },
                ]}
              />
            </div>
            {chartData.length >= 2 ? (
              <LineChart data={chartData} markers={markers} fmt={(x) => (series === "lev" ? `${x.toFixed(2)}×` : series === "price" ? priceStr(x) : `$${x.toFixed(4)}`)} ariaLabel={`${series} chart`} height={280} />
            ) : oracle.error ? (
              <ErrorLine error={oracle.error} retry={oracle.reload} />
            ) : (
              <div className="chart-wait drafting">
                <span className="g-wait">{oracle.loading || events.loading ? "Reading Reflector history and fund events…" : "Not enough points yet"}</span>
              </div>
            )}
          </section>

          <div className="two-up">
            <section className="card" aria-label="Balance sheet">
              <h2 className="card-title">Balance sheet</h2>
              <p className="muted small">Blend position of the fund contract</p>
              {s ? (
                <BalanceSheet coll={n7(s.collateral_value)} debt={n7(s.debt_value)} nav={n7(s.nav)} collAmt={n7(s.collateral)} debtAmt={n7(s.debt)} collSym={info.long ? (info.asset === "Gold" ? "GOLD" : "XLM") : "USDC"} debtSym={info.long ? "USDC" : "XLM"} />
              ) : (
                <div className="bs-wait">
                  <Shimmer w="100%" h={10} />
                  <Shimmer w="70%" h={10} />
                  <Shimmer w="40%" h={10} />
                </div>
              )}
            </section>
            <section className="card" aria-label="Rebalance controller">
              <div className="ctrl-mini-head">
                <h2 className="card-title">Rebalance controller</h2>
                <Chip tone={stateTone(v?.state)} dot>
                  {stateLabel(v?.state)}
                </Chip>
              </div>
              <BandGauge value={levNow !== undefined ? Math.abs(levNow) : undefined} target={Math.abs(info.target)} lo={lo} hi={hi} ripcord={rip} liq={liq} inverse={!info.long} state={v?.state} error={!!v?.error} />
              <dl className="fee-rows">
                {s ? (
                  <>
                    <div>
                      <dt>Relevers</dt>
                      <dd className="mono">{rows(moveTo(info, s, lo), "below " + lo.toFixed(2) + "×")}</dd>
                    </div>
                    <div>
                      <dt>Delevers</dt>
                      <dd className="mono">{rows(moveTo(info, s, hi), "above " + hi.toFixed(2) + "×")}</dd>
                    </div>
                    <div>
                      <dt>Ripcord</dt>
                      <dd className="mono">{rows(moveTo(info, s, rip), rip.toFixed(2) + "×")}</dd>
                    </div>
                    <div>
                      <dt>Blend liquidation</dt>
                      <dd className="mono">{liq ? rows(moveTo(info, s, liq), liq.toFixed(2) + "×") : "…"}</dd>
                    </div>
                  </>
                ) : (
                  <div>
                    <dt>Moves</dt>
                    <dd className="mono">reading…</dd>
                  </div>
                )}
              </dl>
              <p className="footnote">Moves hold today's collateral and debt fixed and ignore interest. Anyone can rebalance outside the band; the ripcord pays {c ? `${c.bounty_bps} bps` : "a bounty"} of NAV.</p>
            </section>
          </div>

          <div>
            <h2 className="section-title">Rebalance history and fund events</h2>
            <KeeperLog rows={mergeLogs(myEvents, KEEPER_LOG.filter((r) => r.target === info.key))} loading={events.loading} error={events.error} retry={events.reload} />
          </div>

          <SpecSheet
            title="Parameters and contracts"
            rev={info.key}
            groups={[
              {
                head: "Fund",
                rows: [
                  { label: "Fund contract (SEP-41)", id: info.id },
                  { label: "Target leverage", value: lev(info.target) },
                  { label: "Band", value: `${lo.toFixed(2)}–${hi.toFixed(2)}×`, loading: !c },
                  { label: "Ripcord · bounty", value: c ? `${rip.toFixed(2)}× · ${c.bounty_bps} bps of NAV` : "", loading: !c },
                  { label: "Wind-down", value: s ? (s.wind_down ? "on" : "off") : "", loading: !s },
                  { label: "Admin", id: c?.admin, account: true, loading: !c },
                ],
              },
              {
                head: "Blend pool",
                rows: [
                  { label: "Pool", id: c?.pool, loading: !c },
                  { label: "Collateral token", id: c?.collateral, loading: !c },
                  { label: "Debt token", id: c?.debt, loading: !c },
                  { label: "Liquidation leverage", value: liq ? `${liq.toFixed(2)}× (c × l factor)` : "", loading: !liq },
                ],
              },
              {
                head: "Oracle",
                rows: [
                  { label: "Reflector adapter", id: c?.oracle, loading: !c },
                  { label: "Max price age", value: c ? `${Number(c.max_age)} s` : "", loading: !c },
                  { label: "Last price time", value: s ? new Date(Number(s.price_time) * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "", loading: !s },
                  { label: "Fresh", value: s ? (s.fresh ? "yes" : "no: stale") : "", loading: !s },
                ],
              },
              {
                head: "Swap",
                rows: [
                  { label: "Swap desk", id: c?.desk, loading: !c },
                  { label: "USDC", id: c?.usdc, loading: !c },
                ],
              },
            ]}
          />
        </div>
        <aside className="detail-side">
          {v ? <FundTicket view={v} holdings={holdings.data} borrowApr={reserve?.borrowApr} onDone={fund.reload} /> : <div className="ticket ticket-wait"><Shimmer w="100%" h={300} /></div>}
          {w.address && shares !== undefined && (
            <p className="your-pos mono">
              You hold {num(n7(shares), 4)} {info.key}
              {s ? ` ≈ ${usd(n7(shares) * n7(s.nav_per_share))}` : ""}
            </p>
          )}
        </aside>
      </div>

      <div className="dock" aria-label="Trade bar">
        <div>
          <strong>{fundName(info)}</strong>
          <span className="mono muted">{s ? usd(n7(s.nav_per_share), 4) : "…"}</span>
        </div>
        <Btn type="button" className="btn btn-primary btn-md" onClick={() => setSheet(true)}>
          Mint
        </Btn>
        <Btn type="button" className="btn btn-ghost btn-md" onClick={() => setSheet(true)}>
          Redeem
        </Btn>
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title={`${fundName(info)} · mint or redeem`}>
        {v && <FundTicket view={v} holdings={holdings.data} borrowApr={reserve?.borrowApr} onDone={fund.reload} />}
      </Sheet>
    </div>
  );
}

function BalanceSheet({ coll, debt, nav, collAmt, debtAmt, collSym, debtSym }: { coll: number; debt: number; nav: number; collAmt: number; debtAmt: number; collSym: string; debtSym: string }) {
  const max = Math.max(coll, 1e-9);
  const bars: [string, number, string, string][] = [
    ["Collateral", coll, `${num(collAmt, collSym === "GOLD" ? 5 : 2)} ${collSym}`, "bs-coll"],
    ["Debt", debt, `${num(debtAmt, 2)} ${debtSym}`, "bs-debt"],
    ["Equity (NAV)", nav, "collateral − debt", "bs-eq"],
  ];
  return (
    <div className="bs">
      {bars.map(([k, val, sub, cls]) => (
        <div className="bs-row" key={k}>
          <div className="bs-top">
            <span>{k}</span>
            <span className="mono">{usd(val)}</span>
          </div>
          <div className="bs-track">
            <span className={cls} style={{ width: `${Math.max(1, (val / max) * 100)}%` }} />
          </div>
          <span className="cap">{sub}</span>
        </div>
      ))}
    </div>
  );
}
