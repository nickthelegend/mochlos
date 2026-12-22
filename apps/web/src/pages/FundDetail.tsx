import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { assetInfo, txUrl } from "@mochlos/sdk";
import { FIRST_FUNDS, LIVE_FUNDS, NET, borrowReserve, collateralSymbol, debtSymbol, fundByKey, liquidationLeverage, readFund, useFunds, useHoldings, useOracle, usePools } from "../lib/chain";
import { lastCrank, useChainEvents } from "../lib/events";
import { ago, lev, n7, num, pct, priceStr, signedPct, usd } from "../lib/format";
import { markSeries, moveTo, navSeries } from "../lib/math";
import { useNow } from "../lib/motion";
import { useLive } from "../lib/store";
import { useWallet } from "../lib/wallet";
import { BandGauge, fundState } from "../ui/BandGauge";
import { FundGlyph, FundLever, fundName, fundPath, fundPlain, fundTitle } from "../ui/FundPlate";
import { IconChevron } from "../ui/icons";
import { CrankBar, KeeperLog } from "../ui/KeeperLog";
import { LineChart } from "../ui/LineChart";
import { Chip, Num, Segmented, Shimmer, Stat, TxLink } from "../ui/primitives";
import { Sheet } from "../ui/Shell";
import { SpecSheet } from "../ui/SpecSheet";
import { Lost } from "../ui/Lost";
import { ErrorLine } from "../ui/StateCard";
import { StressCard } from "../ui/StressCard";
import { FundTicket } from "../ui/Ticket";
import { Btn, Indicator, useGroupId } from "../motion/kit";

export default function FundDetail() {
  const { key } = useParams();
  const info = fundByKey(key);
  const group = useGroupId("fund-switch");
  const fund = useLive(info ? `fund:${info.key}` : null, () => readFund(info!), 20_000);
  const all = useFunds();
  const pools = usePools();
  const oracle = useOracle(info?.assetId ?? null);
  const events = useChainEvents();
  const w = useWallet();
  const holdings = useHoldings(w.address);
  const now = useNow(5000);
  const [series, setSeries] = useState<"price" | "nav" | "lev">("price");
  const [sheet, setSheet] = useState(false);

  if (!info)
    return (
      <Lost title="No such fund" to="/funds" action="All funds">
        The live funds are {LIVE_FUNDS.map(fundName).join(", ")}.
      </Lost>
    );

  // switching funds keeps this page, so the lever swings over; the list already knows the next fund
  const v = fund.data ?? all.data?.find((f) => f.info.key === info.key);
  const s = v?.snap;
  const c = v?.cfg;
  const st = fundState(v ?? {});
  const reserve = borrowReserve(info, pools.data);
  const liq = liquidationLeverage(info, pools.data);
  const levNow = s ? Math.abs(n7(s.leverage)) : undefined;
  const target = Math.abs(info.target);
  const asset = assetInfo(info.assetId);
  const mine = events.data.filter((e) => e.target === info.key);
  const lastChange = mine.find((e) => ["MINT", "REDEEM", "ROUTINE", "RIPCORD", "UNWIND"].includes(e.kind))?.at.getTime() ?? 0;
  const marks = s && oracle.data ? markSeries(info, s, oracle.data.history, lastChange) : [];
  const evPts = navSeries(mine.filter((e) => e.navPerShare !== undefined || e.leverage !== undefined), s);
  const merged = [...evPts, ...marks].sort((a, b) => a.t - b.t);
  const cranks = mine.filter((e) => ["ROUTINE", "RIPCORD", "UNWIND"].includes(e.kind));
  const crank = lastCrank(mine);
  const hist = oracle.data?.history ?? [];
  const chartData = series === "price" ? hist.map((p) => ({ t: Number(p.timestamp) * 1000, v: Number(p.price) / 1e14 })) : merged.map((p) => ({ t: p.t, v: series === "nav" ? p.nav : Math.abs(p.lev) })).filter((p) => Number.isFinite(p.v));
  const markers = mine
    .filter((e) => (series === "nav" ? e.navPerShare !== undefined : series === "lev" ? e.leverage !== undefined : false))
    .map((e) => ({ t: e.at.getTime(), v: series === "nav" ? e.navPerShare! : Math.abs(e.leverage!), label: e.detail, href: txUrl(NET, e.tx) }));
  const first = chartData[0]?.v;
  const lastV = chartData.at(-1)?.v;
  const lo = c ? n7(c.band_lo) : info.long ? info.band[0] : -info.band[1];
  const hi = c ? n7(c.band_hi) : info.long ? info.band[1] : -info.band[0];
  const rip = c ? n7(c.ripcord) : Math.abs(info.ripcord);
  const shares = holdings.data?.shares[info.key];
  const move = (to: number) => {
    const m = s ? moveTo(info, s, to) : null;
    return m === null ? "…" : `${asset.label} ${signedPct(m, 1)}`;
  };
  const price = s ? Number(info.long ? s.collateral_price : s.debt_price) / 1e14 : undefined;
  const siblings = info.version === 2 ? LIVE_FUNDS : FIRST_FUNDS;

  return (
    <div className="page wrap detail">
      {fund.error && <ErrorLine error={fund.error} retry={fund.reload} />}
      {v?.error && <ErrorLine error={`Can't read this fund: ${v.error}`} retry={fund.reload} />}

      <div className="detail-grid">
        <div className="detail-main">
          <nav className="seg fund-switch" aria-label="Switch fund">
            {siblings.map((f) => (
              <Link key={f.key} to={fundPath(f.key)} className={f.key === info.key ? "on" : ""} aria-current={f.key === info.key ? "page" : undefined}>
                {f.key === info.key && <Indicator group={group} />}
                {fundName(f)}
              </Link>
            ))}
          </nav>
          <section className="fund-top" aria-label={`${fundTitle(info)} right now`}>
            <div className="fund-top-copy">
              <header className="fund-title">
                <FundGlyph info={info} size={60} />
                <div>
                  <h1 tabIndex={-1}>{fundName(info)}</h1>
                  <p>{info.version === 1 ? "First version, still live" : fundPlain(info)}</p>
                </div>
              </header>
              <div className="fund-big">
                <strong>{levNow !== undefined ? <Num value={levNow} digits={2} prefix={info.long ? "" : "−"} suffix="×" /> : <Shimmer w={220} h={84} />}</strong>
                <Chip tone={st.tone} dot>
                  {st.text}
                </Chip>
              </div>
              <p className="fund-say">
                {crank ? (
                  <>
                    Last levelled {ago(crank.at, now)}, from {Math.abs(crank.levBefore!).toFixed(2)}× to {Math.abs(crank.levAfter!).toFixed(2)}×. <TxLink hash={crank.tx}>receipt</TxLink>
                  </>
                ) : (
                  v?.crank && v.crank.due !== "none" ? `Built to sit at ${target}×. It has drifted, so anyone can put it back now.` : `Built to sit at ${target}×. It has not needed a crank yet.`
                )}
              </p>
            </div>
            <div className="fund-top-lever">
              <FundLever view={v ?? { info }} pools={pools.data} marks />
            </div>
          </section>
          {v && <CrankBar key={info.key} view={v} onDone={fund.reload} />}
      <section className="stat-strip" aria-label="Fund numbers">
        <Stat label="Price per share" cap={s ? `read ${ago(Number(s.price_time) * 1000, now)}` : "…"}>
          {s ? <Num value={n7(s.nav_per_share)} digits={4} prefix="$" /> : <Shimmer w={120} h={36} />}
        </Stat>
        <Stat label="In the fund" cap={s ? `${num(n7(s.supply), 0)} shares` : "…"}>
          {s ? <Num value={n7(s.nav)} digits={2} prefix="$" /> : <Shimmer w={120} h={36} />}
        </Stat>
        <Stat label={`${asset.label} on Reflector`} cap={asset.name}>
          {price !== undefined ? priceStr(price) : <Shimmer w={120} h={36} />}
        </Stat>
        <Stat label="Borrow cost" cap={`a year, in ${debtSymbol(info)}`}>
          {reserve ? pct(reserve.borrowApr) : <Shimmer w={90} h={36} />}
        </Stat>
        <Stat label="Times levelled" cap={cranks.length ? "since it launched" : "none needed yet"}>
          {cranks.length}
        </Stat>
      </section>
        </div>
        <aside className="detail-side">
          {v ? (
            <FundTicket key={info.key} view={v} holdings={holdings.data} borrowApr={reserve?.borrowApr} onDone={fund.reload} />
          ) : (
            <div className="ticket ticket-wait">
              <Shimmer w="100%" h={300} />
            </div>
          )}
          {w.address && shares !== undefined && shares > 0n && (
            <p className="your-pos">
              You hold {num(n7(shares), 4)} shares{s ? `, worth ${usd(n7(shares) * n7(s.nav_per_share))}` : ""}.
            </p>
          )}
        </aside>
      </div>

      <section className="stress-wrap" aria-labelledby="fund-stress">
        <h2 id="fund-stress">Would it survive a worse day?</h2>
        <StressCard key={info.key} info={info} big />
      </section>

      <section className="card chart-card" aria-label="Chart">
        <div className="chart-head">
          <div>
            <h2 className="card-title">{series === "price" ? `${asset.name} price` : series === "nav" ? "Price per share" : "Leverage"}</h2>
            <span className="big-num">{lastV !== undefined ? series === "lev" ? `${lastV.toFixed(3)}×` : series === "price" ? priceStr(lastV) : <Num value={lastV} digits={4} prefix="$" tick={false} /> : <Shimmer w={180} h={48} />}</span>
            <p className="cap">
              {first !== undefined && lastV !== undefined && series !== "lev" ? <span className={lastV >= first ? "up" : "down"}>{signedPct(lastV / first - 1)} </span> : null}
              {series === "price" ? `over Reflector's last ${hist.length} records, 5 minutes apart` : "Dots are real buys, sells and cranks; click one for its receipt"}
            </p>
          </div>
          <Segmented
            label="Series"
            value={series}
            onChange={setSeries}
            options={[
              { value: "price", label: asset.label },
              { value: "nav", label: "Share price" },
              { value: "lev", label: "Leverage" },
            ]}
          />
        </div>
        {chartData.length >= 2 ? (
          <LineChart data={chartData} markers={markers} fmt={(x) => (series === "lev" ? `${x.toFixed(2)}×` : series === "price" ? priceStr(x) : `$${x.toFixed(4)}`)} ariaLabel={`${series} chart`} height={320} />
        ) : oracle.error ? (
          <ErrorLine error={oracle.error} retry={oracle.reload} />
        ) : (
          <div className="chart-wait">{oracle.loading ? "Reading Reflector's history…" : "Not enough points yet"}</div>
        )}
      </section>

      <div className="two-up">
        <section className="card" aria-label="What the fund holds">
          <h2 className="card-title">What it holds</h2>
          {s ? (
            <BalanceSheet coll={n7(s.collateral_value)} debt={n7(s.debt_value)} nav={n7(s.nav)} collAmt={n7(s.collateral)} debtAmt={n7(s.debt)} collSym={collateralSymbol(info)} debtSym={debtSymbol(info)} />
          ) : (
            <div className="bs-wait">
              <Shimmer w="100%" h={14} />
              <Shimmer w="70%" h={14} />
              <Shimmer w="40%" h={14} />
            </div>
          )}
          {info.standIn && <p className="muted hold-note">{info.asset} here is a test token we issue, because Stellar testnet has none. Its price is Reflector's.</p>}
        </section>
        <section className="card" aria-label="When it acts">
          <h2 className="card-title">When it acts</h2>
          <BandGauge value={levNow} target={target} lo={lo} hi={hi} ripcord={rip} liq={liq} inverse={!info.long} state={v?.state} error={!!v?.error} />
          <dl className="fee-rows">
            {(
              [
                [`Adds leverage below ${lo.toFixed(2)}×`, move(lo)],
                [`Sheds leverage above ${hi.toFixed(2)}×`, move(hi)],
                [`Ripcord at ${rip.toFixed(1)}×`, move(rip)],
                [`Blend would liquidate at ${liq ? liq.toFixed(1) : "…"}×`, liq ? move(liq) : "…"],
              ] as const
            ).map(([k, val]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd className="mono">{val}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <section>
        <h2 className="section-title">Everything this fund has done</h2>
        <KeeperLog rows={mine} loading={events.loading} error={events.error} retry={events.reload} />
      </section>

      <details className="fold">
        <summary>
          Settings and contract addresses <IconChevron size={20} />
        </summary>
        <SpecSheet
          groups={[
            {
              head: "Fund",
              rows: [
                { label: `${info.symbol} token and fund`, id: info.id },
                { label: "Target", value: lev(info.target) },
                { label: "Band", value: `${lo.toFixed(2)} to ${hi.toFixed(2)}×`, loading: !c },
                { label: "Crank pays", value: c?.crank_bps ? `${(c.crank_bps / 100).toFixed(2)}% of the trade` : "nothing on this version", loading: !c },
                { label: "Schedule", value: c?.period ? `after ${Number(c.period) / 60} min and ${(c.min_drift_bps! / 100).toFixed(1)}% drift` : "band only", loading: !c },
                { label: "Ripcord pays", value: c ? `${(c.bounty_bps / 100).toFixed(2)}% of the fund` : "", loading: !c },
                { label: "Admin (wind-down only)", id: c?.admin, account: true, loading: !c },
              ],
            },
            {
              head: "Blend pool",
              rows: [
                { label: "Pool", id: c?.pool, loading: !c },
                { label: `Collateral: ${collateralSymbol(info)}${info.standIn && info.long ? " stand-in" : ""}`, id: c?.collateral, loading: !c },
                { label: `Debt: ${debtSymbol(info)}${info.standIn && !info.long ? " stand-in" : ""}`, id: c?.debt, loading: !c },
                { label: "Swap desk", id: c?.desk, loading: !c },
              ],
            },
            {
              head: "Price",
              rows: [
                { label: "Reflector adapter", id: c?.oracle, loading: !c },
                { label: "Oldest price it accepts", value: c ? `${Number(c.max_age) / 60} min` : "", loading: !c },
                { label: "Last price", value: s ? new Date(Number(s.price_time) * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "", loading: !s },
              ],
            },
          ]}
        />
      </details>

      <div className="dock" aria-label="Trade bar">
        <div>
          <strong>{fundName(info)}</strong>
          <span className="mono muted">{s ? usd(n7(s.nav_per_share), 4) : "…"}</span>
        </div>
        <Btn type="button" className="btn btn-primary btn-md" onClick={() => setSheet(true)}>
          Buy or redeem
        </Btn>
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title={fundName(info)}>
        {v && <FundTicket key={info.key} view={v} holdings={holdings.data} borrowApr={reserve?.borrowApr} onDone={fund.reload} />}
      </Sheet>
    </div>
  );
}

function BalanceSheet({ coll, debt, nav, collAmt, debtAmt, collSym, debtSym }: { coll: number; debt: number; nav: number; collAmt: number; debtAmt: number; collSym: string; debtSym: string }) {
  const max = Math.max(coll, 1e-9);
  const bars: [string, number, string, string][] = [
    ["Posted as collateral", coll, `${num(collAmt, collAmt < 10 ? 5 : 2)} ${collSym}`, "bs-coll"],
    ["Borrowed", debt, `${num(debtAmt, debtAmt < 10 ? 5 : 2)} ${debtSym}`, "bs-debt"],
    ["Belongs to holders", nav, "what is left after the debt", "bs-eq"],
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
