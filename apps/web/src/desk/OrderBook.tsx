/** The public order book of an exchange the price is from, under that exchange's name, and the real fills of our own contract. */
import { useEffect, useRef, useState } from "react";
import { txUrl } from "@mochlos/sdk";
import { NET } from "../lib/chain";
import { useFills } from "../lib/fills";
import { priceStr } from "../lib/format";
import { tradedOn } from "../lib/sources";
import { useBook } from "../lib/venues";
import { compact, Note } from "../ui/kit";

const ROW = 24;
const HEAD = 28;
const MID = 40;
const px = (v: number) => priceStr(v).replace("$", "");

function Level({ price, usd, cum, most, ask }: { price: number; usd: number; cum: number; most: number; ask: boolean }) {
  return (
    <div className="num relative flex items-center justify-between px-4 text-[13px]" style={{ height: ROW }}>
      <span className="depth-bar absolute inset-y-px right-0" style={{ width: `${(cum / most) * 100}%`, background: ask ? "var(--ask-bar)" : "var(--bid-bar)" }} aria-hidden="true" />
      <span className={`relative ${ask ? "text-sell" : "text-buy"}`}>{px(price)}</span>
      <span className="relative text-t1">{compact(usd)}</span>
    </div>
  );
}
function ladder(rows: [number, number][], n: number) {
  let cum = 0;
  return rows.slice(0, n).map(([price, usd]) => ({ price, usd, cum: (cum += usd) }));
}

export function OrderBook({ id, rows: fixed }: { id: string; rows?: number }) {
  const book = useBook(id);
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(6);
  useEffect(() => {
    const el = box.current;
    if (!el || fixed) return;
    const f = () => setFit(Math.max(3, Math.min(20, Math.floor((el.clientHeight - HEAD * 2 - MID) / 2 / ROW))));
    f();
    const ro = new ResizeObserver(f);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fixed]);
  const n = fixed ?? fit;
  const asks = ladder(book?.asks ?? [], n), bids = ladder(book?.bids ?? [], n);
  const most = Math.max(1, asks.at(-1)?.cum ?? 0, bids.at(-1)?.cum ?? 0);
  const spread = asks[0] && bids[0] ? asks[0].price - bids[0].price : undefined;
  const blank = (have: number) => Array.from({ length: n - have }, (_, i) => <div key={`b${i}`} style={{ height: ROW }} />);
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-live="off">
      <div className="flex shrink-0 items-center justify-between px-4 text-[13px] text-t3" style={{ height: HEAD }}>
        <span>Price</span>
        <span>Size, $</span>
      </div>
      {book?.error ? (
        <Note>{book.error}</Note>
      ) : (
        <>
          <div className="flex flex-col-reverse" aria-label="Asks" role="group">
            {asks.map((l) => (
              <Level key={l.price} {...l} most={most} ask />
            ))}
            {blank(asks.length)}
          </div>
          <div className="flex shrink-0 items-center justify-between px-4" style={{ height: MID }}>
            <span className="num text-[18px] font-medium text-t1">{spread === undefined ? "--" : px((asks[0].price + bids[0].price) / 2)}</span>
            <span className="num text-[13px] text-t3" title="Spread">
              {spread === undefined ? "" : spread.toFixed(2)}
            </span>
          </div>
          <div className="flex flex-col" aria-label="Bids" role="group">
            {bids.map((l) => (
              <Level key={l.price} {...l} most={most} ask={false} />
            ))}
            {blank(bids.length)}
          </div>
        </>
      )}
      <div className="mt-auto flex shrink-0 items-center px-4 text-[13px] text-t3" style={{ height: HEAD }}>
        {book ? tradedOn(id, book.venue) : ""}
      </div>
    </div>
  );
}

export function TradesList({ id }: { id: string }) {
  const { data, error } = useFills();
  const rows = data?.filter((f) => f.ticker === id).slice(0, 60);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid shrink-0 grid-cols-[1fr_1fr_76px] items-center px-4 text-[13px] text-t3" style={{ height: HEAD }}>
        <span>Price</span>
        <span className="text-right">Size, $</span>
        <span className="text-right">Time</span>
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto" tabIndex={0} role="region" aria-label="Latest trades">
        {rows?.map((f) => (
          <a key={f.key} href={txUrl(NET, f.tx)} target="_blank" rel="noreferrer" title={`${f.open ? "Opened" : "Closed"} ${f.long ? "long" : "short"}`} className="num grid grid-cols-[1fr_1fr_76px] items-center px-4 text-[13px] hover:bg-raised" style={{ height: ROW }}>
            <span className={f.buy ? "text-buy" : "text-sell"}>{px(f.price)}</span>
            <span className="text-right text-t1">{f.size.toLocaleString("en-US", { maximumFractionDigits: 0 })}</span>
            <span className="text-right text-t3">{when(f.at)}</span>
          </a>
        ))}
        {rows && !rows.length ? <Note>No trades in {id} this week</Note> : null}
        {!rows ? <Note>{error ? error.message : "Loading…"}</Note> : null}
      </div>
    </div>
  );
}
/** The clock today, the day before that. */
function when(at: number) {
  const d = new Date(at * 1000);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString("en-GB", { hour12: false }) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
