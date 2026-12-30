import { useMemo, useState, type ReactNode } from "react";
import {
  comparePrices, exchangeHours, exceedsLimit, FEED_AGE, feedSample, fresh, tickSample,
  TRADE, tradeSettings, verifiedTick, type PriceSample,
} from "@mochlos/sdk";
import { priceStr, signedPct } from "../lib/format";
import { useNow } from "../lib/motion";
import { useLive } from "../lib/store";
import { TICKS, useTick } from "../lib/ticks";
import { TRADE_MARKETS } from "../lib/trade";
import { Segmented } from "../ui/primitives";
import { Table } from "../ui/Table";

const repo = "https://github.com/nickthelegend/mochlos/blob/main";
const markets = TRADE_MARKETS.map(m => m.id);
async function readAll(read: (id: string) => Promise<PriceSample | undefined>) {
  // Clear a failed market on refresh, even when its previous quote would still be young enough.
  return Object.fromEntries(await Promise.all(markets.map(async id => [id, await read(id).catch(() => undefined)] as const)));
}
async function outside(id: string): Promise<PriceSample | undefined> {
  const r = await fetch(`${TICKS.url}/outside/${id}`, { signal: AbortSignal.timeout(10_000) });
  if (r.ok) return r.json();
}

export default function Prices() {
  const [source, setSource] = useState<"tick" | "feed">("tick");
  const now = Math.floor(useNow() / 1000);
  const open = exchangeHours(now * 1000) === "open";
  const settings = useLive("price-settings", () => tradeSettings().catch(() => null), 60_000).data;
  const tick = useTick();
  const valid = useMemo(() => tick && settings && verifiedTick(tick, settings.keys), [tick, settings]);
  const feed = useLive(source === "feed" ? "price-feed" : null, () => readAll(feedSample), 30_000);
  const yahoo = useLive(open ? "price-outside" : null, () => readAll(outside), 30_000);
  const maxAge = source === "feed" ? FEED_AGE : TRADE.fresh;
  const rows = markets.map((id): [string, ...ReactNode[]] => {
    const signed = valid && tick && settings ? tickSample(tick, id, settings.tolerance[id]) : undefined;
    const ours = source === "feed" ? feed.data?.[id] : signed;
    const other = yahoo.data?.[id];
    const gap = comparePrices(ours, other, now, maxAge);
    return [
      id,
      fresh(ours, now, maxAge) ? priceStr(ours.usd) : "–",
      open && fresh(other, now, 120) ? priceStr(other.usd) : "–",
      gap === undefined ? "No comparison" : <span className={exceedsLimit(gap) ? "down" : ""}>{exceedsLimit(gap) && "! "}{signedPct(gap / 100, 3)}</span>,
    ];
  });

  return (
    <section className="page wrap price-check">
      <h1 tabIndex={-1}>Check prices</h1>
      <p>We run all three reporters.</p>
      <div className="price-controls">
        <Segmented label="Our price" value={source} onChange={setSource} options={[{ value: "tick", label: "Trade tick" }, { value: "feed", label: "Stock feed" }]} />
        <span>Regular session {open ? "open" : "closed"}</span>
      </div>
      {source === "tick" && valid === false && <p role="alert">Tick signatures failed verification.</p>}
      <Table compact label="Prices in USD" head={["Market", "Ours", "Yahoo", "Difference"]} rows={rows} />
      <div className="price-controls">
        <a className="text-link" href={`${repo}/packages/reporter/src/check-prices.ts`}>pnpm check:prices</a>
        <a className="text-link" href={`${repo}/docs/PRICES.md`}>Price history</a>
      </div>
    </section>
  );
}
