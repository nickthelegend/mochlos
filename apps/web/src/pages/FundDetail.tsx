import { useState } from "react";
import { useParams } from "react-router-dom";
import { assetInfo, priceSource, txUrl } from "@mochlos/sdk";
import { COIN_FUNDS, FIRST_FUNDS, NET, STOCK_FUNDS, borrowReserve, collateralSymbol, debtSymbol, fundByKey, liquidationLeverage, readFund, useFunds, useHoldings, useOracle, usePools, useRoom } from "../lib/chain";
import { lastCrank, useChainEvents } from "../lib/events";
import { lev, n7, num, priceStr, signedPct, trend, usd } from "../lib/format";
import { markSeries, navSeries } from "../lib/math";
import { useLive } from "../lib/store";
import { useWallet } from "../lib/wallet";
import { Bench } from "../ui/Bench";
import { Inside, Ruler } from "../ui/FundFacts";
import { fundName } from "../ui/FundPlate";
import { IconChevron } from "../ui/icons";
import { KeeperLog } from "../ui/KeeperLog";
import { LineChart } from "../ui/LineChart";
import { Segmented, Shimmer } from "../ui/primitives";
import { Sheet } from "../ui/Shell";
import { SpecSheet } from "../ui/SpecSheet";
import { Lost } from "../ui/Lost";
import { ErrorLine } from "../ui/ErrorLine";
import { StressCard } from "../ui/StressCard";
import { FundTicket, Largest, Presets, ranOut, type Order } from "../ui/Ticket";
import { Btn } from "../motion/kit";

export default function FundDetail() {
  const { key } = useParams();
  const info = fundByKey(key);
  const fund = useLive(info ? `fund:${info.key}` : null, () => readFund(info!), 20_000);
  const all = useFunds();
  const pools = usePools();
  const oracle = useOracle(info?.assetId ?? null);
  const events = useChainEvents();
  const w = useWallet();
  const holdings = useHoldings(w.address);
  const room = useRoom(info).data;
  const [series, setSeries] = useState<"price" | "nav" | "lev">("price");
  const [sheet, setSheet] = useState(false);
  const [order, setOrder] = useState<Order>({ side: "mint", amt: "100" });

  if (!info)
    return <Lost title="No such fund." to="/funds" action="All funds" />;

  const most = room ? Math.floor(n7(room.buy)) : Infinity;
  // switching funds keeps this page, so the lever swings over; the list already knows the next fund
  const v = fund.data ?? all.data?.find((f) => f.info.key === info.key);
  const s = v?.snap;
  const c = v?.cfg;
  const reserve = borrowReserve(info, pools.data);
  const liq = liquidationLeverage(info, pools.data);
  const asset = assetInfo(info.assetId);
  const mine = events.data.filter((e) => e.target === info.key);
  const lastChange = mine.find((e) => ["MINT", "REDEEM", "ROUTINE", "RIPCORD", "UNWIND"].includes(e.kind))?.at.getTime() ?? 0;
  const marks = s && oracle.data ? markSeries(info, s, oracle.data.history, lastChange) : [];
  const evPts = navSeries(mine.filter((e) => e.navPerShare !== undefined || e.leverage !== undefined), s);
  const merged = [...evPts, ...marks].sort((a, b) => a.t - b.t);
  const crank = lastCrank(mine);
  const hist = oracle.data?.history ?? []; // newest first
  const chartData = series === "price" ? hist.map((p) => ({ t: Number(p.timestamp) * 1000, v: Number(p.price) / 1e14 })).reverse() : merged.map((p) => ({ t: p.t, v: series === "nav" ? p.nav : Math.abs(p.lev) })).filter((p) => Number.isFinite(p.v));
  const markers = mine
    .filter((e) => (series === "nav" ? e.navPerShare !== undefined : series === "lev" ? e.leverage !== undefined : false))
    .map((e) => ({ t: e.at.getTime(), v: series === "nav" ? e.navPerShare! : Math.abs(e.leverage!), label: e.detail, href: txUrl(NET, e.tx) }));
  const first = chartData[0]?.v;
  const lastV = chartData.at(-1)?.v;
  const lo = c ? n7(c.band_lo) : info.long ? info.band[0] : -info.band[1];
  const hi = c ? n7(c.band_hi) : info.long ? info.band[1] : -info.band[0];
  const rip = c ? n7(c.ripcord) : Math.abs(info.ripcord);
  const shares = holdings.data?.shares[info.key];
  const siblings = [STOCK_FUNDS, COIN_FUNDS, FIRST_FUNDS].find((l) => l.some((f) => f.key === info.key))!;
  // the same money sits in the buy box and on the lever
  const typed = Number(order.amt) || 0;
  const dollars = order.side === "mint" ? typed : typed * (s ? n7(s.nav_per_share) : 1);
  const ticket = v ? (
    <>
      <FundTicket key={info.key} view={v} holdings={holdings.data} borrowApr={reserve?.borrowApr} onDone={fund.reload} order={order} setOrder={setOrder} />
      {w.address && shares !== undefined && shares > 0n && (
        <p className="fund-mine">
          Yours <b className="num">{num(n7(shares), 4)}</b>
          {s && <span className="num">{usd(n7(shares) * n7(s.nav_per_share))}</span>}
        </p>
      )}
    </>
  ) : (
    <div className="ticket ticket-wait" aria-busy="true">
      <Shimmer w="100%" h={52} />
      <span className="shimmer ticket-fill" />
      <span className="shimmer ticket-fill" />
      <Shimmer w="100%" h={44} />
      <Shimmer w="100%" h={108} />
      <Shimmer w="100%" h={56} />
    </div>
  );
  const fmt = (x: number) => (series === "lev" ? `${x.toFixed(2)}×` : series === "price" ? priceStr(x) : `$${x.toFixed(4)}`);

  return (
    <div className="fundp">
      <div className="wrap">
        <div className="fundp-top">
          <Bench info={info} view={v} siblings={siblings} amount={dollars || 100} crank={crank} error={fund.error?.message ?? v?.error} onDone={fund.reload} />
          <aside className="fundp-side" aria-label="Trade">
            {ticket}
          </aside>
        </div>
      </div>

      <section className="paper worse" aria-labelledby="fund-stress">
        <div className="wrap">
          <h2 id="fund-stress">Make the day worse.</h2>
          <StressCard key={info.key} info={info} big />
        </div>
      </section>

      <section className="wrap fchart" aria-label="Chart">
        <div className="fchart-head">
          <p className="fchart-now">
            <strong className="num">{lastV !== undefined ? fmt(lastV) : <Shimmer w={220} h={64} />}</strong>
            {first !== undefined && lastV !== undefined && series !== "lev" && <span className={`num ${trend(lastV / first - 1)}`}>{signedPct(lastV / first - 1)}</span>}
          </p>
          <Segmented
            label="Series"
            value={series}
            onChange={setSeries}
            size="lg"
            options={[
              { value: "price", label: asset.label },
              { value: "nav", label: "Share" },
              { value: "lev", label: "Leverage" },
            ]}
          />
        </div>
        {chartData.length >= 2 ? (
          <LineChart data={chartData} markers={markers} fmt={fmt} ariaLabel={`${series} chart`} height={360} />
        ) : oracle.error ? (
          <ErrorLine error={oracle.error} retry={oracle.reload} />
        ) : (
          <div className="chart-wait">{oracle.loading ? "Reading prices…" : "Not enough points yet"}</div>
        )}
        <p className="price-src">{priceSource(asset)}</p>
      </section>

      <div className="wrap ffacts">
        <section aria-labelledby="fund-inside">
          <h2 id="fund-inside">Inside</h2>
          <Inside info={info} snap={s} />
        </section>
        <section aria-labelledby="fund-acts">
          <h2 id="fund-acts">When it acts</h2>
          <Ruler info={info} snap={s} lo={lo} hi={hi} rip={rip} liq={liq} />
        </section>
      </div>

      <section className="wrap flog" aria-labelledby="fund-log">
        <h2 id="fund-log">Every move</h2>
        <KeeperLog rows={mine} loading={events.loading} error={events.error} retry={events.reload} />
        <details className="fold">
          <summary>
            On chain <IconChevron size={20} />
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
                  { label: "Schedule", value: c?.period ? `after ${c.period >= 86_400n ? `${Number(c.period) / 3600} h` : `${Number(c.period) / 60} min`} and ${(c.min_drift_bps! / 100).toFixed(1)}% drift` : "band only", loading: !c },
                  { label: "Ripcord pays", value: c ? `${(c.bounty_bps / 100).toFixed(2)}% of the fund` : "", loading: !c },
                  { label: "Admin (wind-down only)", id: c?.admin, account: true, loading: !c },
                ],
              },
              {
                head: "Blend pool",
                rows: [
                  { label: "Pool", id: c?.pool, loading: !c },
                  { label: `Collateral: ${collateralSymbol(info)}${info.standIn && info.long ? ", our test token" : ""}`, id: c?.collateral, loading: !c },
                  { label: `Debt: ${debtSymbol(info)}${info.standIn && !info.long ? ", our test token" : ""}`, id: c?.debt, loading: !c },
                  { label: "Swap desk", id: c?.desk, loading: !c },
                ],
              },
              {
                head: "Price",
                rows: [
                  { label: "Price adapter (no admin)", id: c?.oracle, loading: !c },
                  { label: "Oldest price it accepts", value: c ? `${Number(c.max_age) / 60} min` : "", loading: !c },
                  { label: "Last price", value: s ? new Date(Number(s.price_time) * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "", loading: !s },
                ],
              },
            ]}
          />
        </details>
      </section>

      <div className="buybar" role="group" aria-label="Trade bar">
        {most < 25 ? (
          <Largest most={most} unit="$" value={Number(order.amt)} out={ranOut(info, "mint", room)} use={(amt) => setOrder({ side: "mint", amt })} />
        ) : (
          <Presets value={order.amt} set={(amt) => setOrder({ side: "mint", amt })} most={most} />
        )}
        <Btn type="button" className="btn btn-primary btn-lg" onClick={() => setSheet(true)}>
          {most > 0 ? "Buy" : "Trade"}
        </Btn>
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title={fundName(info)}>
        {ticket}
      </Sheet>
    </div>
  );
}
