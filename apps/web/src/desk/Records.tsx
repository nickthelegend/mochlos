/** Under the chart: what is open, what waits, what is over, and the pool on the other side of every trade. */
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { TradeState, TradeWhy, type TradePosition } from "@mochlos/sdk";
import { placeOf, type Acts, type Place, type Receipt as Tx } from "../lib/desk";
import { ago, n7, px, signedUsd, usd } from "../lib/format";
import { useNow } from "../lib/motion";
import { POOLS, usePrice } from "../lib/ticks";
import { awayStr, type Market } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { Close } from "../ui/glyphs";
import { Bad, compact, fixed, Note, Receipt, Table, Tabs, TR, Wait } from "../ui/kit";
import { usePool } from "./pool";
import { bare, CloseBtn, closeKey, Doing, Exits, outcome, Pnl, sizeAsked, useStanding, Who, whyOver } from "./position";

export type RecordTab = "positions" | "orders" | "history" | "pool";
export interface RecordProps {
  /** The market on screen: its pool is the one in the last tab. */
  market?: string;
  mine?: TradePosition[];
  past?: TradePosition[];
  receipts?: Map<string, Tx>;
  on?: bigint;
  pick: (p: TradePosition) => void;
  acts: Acts;
  rules: (id: string) => Market;
  phone?: boolean;
  /** Paid out when the account couldn't take it. */
  owed?: { usdc?: number; done: () => void };
  /** The last one that ended, until somebody has seen it. */
  ended?: TradePosition;
  seen?: () => void;
  only?: RecordTab[];
}

export function Records({ className = "", only = ["positions", "orders", "history", "pool"], ...d }: RecordProps & { className?: string }) {
  const { address } = useWallet();
  const orders = d.mine?.filter((p) => p.state === TradeState.Resting) ?? [];
  const open = d.mine?.filter((p) => p.state !== TradeState.Resting) ?? [];
  const [chosen, setTab] = useState<RecordTab>();
  // a new order shows itself
  const last = useLatest(d.mine);
  useEffect(() => {
    if (last) setTab(last.state === TradeState.Resting ? "orders" : "positions");
  }, [last]);
  // the terminal starts on positions, or on the pool for a visitor; a page without the pool starts on what it has
  const rows: RecordTab = open.length ? "positions" : orders.length ? "orders" : d.past?.length ? "history" : "positions";
  const tab = chosen ?? (!only.includes("pool") ? rows : address ? "positions" : "pool");
  const n = (v: number) => (v ? <span className="num ml-1.5 text-t3">{v}</span> : null);
  const names: Record<RecordTab, ReactNode> = { positions: <>Positions{n(open.length)}</>, orders: <>Orders{n(orders.length)}</>, history: <>History{n(d.past?.length ?? 0)}</>, pool: "Pool" };
  return (
    <section aria-label="Your trades" className={`flex min-h-0 flex-col overflow-hidden rounded-panel bg-panel ${className}`}>
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-line">
        <Tabs label="Your trades" variant="line" className="no-scrollbar h-full min-w-0 gap-1 overflow-x-auto overflow-y-hidden px-2 max-lg:flex-1" tabs={only.map((id) => ({ id, label: names[id] }))} value={tab} onChange={setTab} />
        {tab === "pool" ? (
          <Link to={POOLS && d.market ? `/earn/${d.market}` : "/earn"} className="shrink-0 px-5 text-[14px] font-medium text-accent hover:underline max-lg:leading-[44px]">
            Earn
          </Link>
        ) : null}
      </div>
      <Claim owed={d.owed} acts={d.acts} />
      <Ended p={d.ended} tx={d.ended && d.receipts?.get(String(d.ended.id))} seen={d.seen} />
      <div className="scroll-thin min-h-0 flex-1 overflow-auto" tabIndex={0} role="tabpanel" aria-label={tab}>
        {tab === "pool" ? (
          <Pool place={d.market ? placeOf(d.market) : undefined} />
        ) : !address ? (
          <Note>{tab === "positions" ? "No open positions" : tab === "orders" ? "No open orders" : "Nothing yet"}</Note>
        ) : tab === "history" ? (
          <History {...d} />
        ) : (
          <Open {...d} list={tab === "orders" ? orders : open} orders={tab === "orders"} />
        )}
      </div>
    </section>
  );
}
/** The newest position that wasn't there before, once the list was known. */
function useLatest(mine?: TradePosition[]) {
  const [seen, setSeen] = useState<{ ids: Set<bigint>; fresh?: TradePosition }>();
  useEffect(() => {
    if (!mine) return;
    setSeen((o) => {
      const ids = new Set(mine.map((p) => p.id));
      const fresh = o && mine.filter((p) => !o.ids.has(p.id)).at(-1);
      return o && !fresh && ids.size === o.ids.size ? o : { ids, fresh: fresh ?? o?.fresh };
    });
  }, [mine]);
  return seen?.fresh;
}

function Claim({ owed, acts }: { owed?: RecordProps["owed"]; acts: Acts }) {
  if (!owed?.usdc) return null;
  return (
    <div role="status" className="num flex min-h-12 shrink-0 items-center justify-between gap-3 border-b border-line bg-raised px-5 text-[14px]">
      <span>{acts.error?.key === "claim" ? acts.error.text : `${usd(owed.usdc)} waits for you`}</span>
      <button type="button" className="font-medium text-accent" disabled={acts.busy === "claim"} onClick={() => void acts.run("claim", (t, me) => t.claim(me)).then(owed.done)}>
        {acts.busy === "claim" ? "Sending…" : "Get it"}
      </button>
    </div>
  );
}
function Ended({ p, tx, seen }: { p?: TradePosition; tx?: Tx; seen?: () => void }) {
  if (!p) return null;
  const r = outcome(p);
  return (
    <div role="status" data-ended={String(p.id)} className="num flex min-h-12 shrink-0 items-center gap-3 border-b border-line bg-raised pl-5 pr-2 text-[14px]">
      <span className="min-w-0 flex-1 truncate">
        {p.ticker} · {whyOver(p)} · <span className="text-t2">{usd(n7(p.paid))} back</span>
      </span>
      {p.state === TradeState.Back ? null : <span className={`font-medium ${r >= 0 ? "text-buy" : "text-sell"}`}>{signedUsd(r)}</span>}
      {tx?.end ? <Receipt tx={tx.end} /> : null}
      <button type="button" className="grid h-9 w-9 place-items-center text-t3 hover:text-t1" aria-label="Dismiss" onClick={seen}>
        <Close size={16} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- open

function Open({ list, orders, phone, mine, ...d }: RecordProps & { list: TradePosition[]; orders: boolean }) {
  if (!mine) return <Note>Loading…</Note>;
  if (!list.length) return <Note>{orders ? "No open orders" : "No open positions"}</Note>;
  const rows = [...list].reverse();
  const err = d.acts.error && rows.some((p) => [closeKey(p), `help:${p.id}`].includes(d.acts.error!.key)) ? d.acts.error.text : undefined;
  return (
    <>
      {err ? (
        <div className="p-3">
          <Bad>{err}</Bad>
        </div>
      ) : null}
      {phone ? (
        <ul>
          {rows.map((p) => (
            <PhoneRow key={String(p.id)} p={p} {...d} />
          ))}
        </ul>
      ) : (
        <Table cols={orders ? ["Market", "Size", "Limit", "Price now", "TP / SL", ""] : ["Market", "Size", "PnL", "Entry", "Liquidation", "TP / SL", ""]} min={orders ? 640 : 860}>
          {rows.map((p) => (orders ? <OrderRow key={String(p.id)} p={p} {...d} /> : <PositionRow key={String(p.id)} p={p} {...d} />))}
        </Table>
      )}
    </>
  );
}
type RowProps = Pick<RecordProps, "on" | "pick" | "acts" | "rules" | "receipts"> & { p: TradePosition };

const MANAGE = "btn-soft h-9 rounded-[10px] px-3 text-[14px]";
function PositionRow({ p, on, pick, acts, rules }: RowProps) {
  const s = useStanding(p, rules(p.ticker));
  const open = p.state === TradeState.Open && !p.closing_bps;
  return (
    <tr className={`${TR} ${on === p.id ? "bg-raised/60" : ""}`} data-position={String(p.id)}>
      <td>
        <button type="button" onClick={() => pick(p)} className="flex h-11 items-center" aria-label={`${p.ticker}, show on the chart`}>
          <Who p={p} />
        </button>
      </td>
      <td className="text-t1">{usd(p.size > 0n ? n7(p.size) : sizeAsked(p))}</td>
      {open ? (
        <>
          <td>
            <Pnl s={s} />
          </td>
          <td className="text-t1">{bare(px(p.entry))}</td>
          <td>
            {s ? (
              <>
                <span className="text-t1">{bare(s.liq)}</span> <span className={s.health < 0.3 ? "text-sell" : "text-t3"}>{awayStr(s.away)}</span>
              </>
            ) : (
              "--"
            )}
          </td>
          <td>
            <Exits p={p} />
          </td>
        </>
      ) : (
        <td colSpan={4}>
          <Doing p={p} acts={acts} />
        </td>
      )}
      <td>
        <span className="flex items-center justify-end gap-1">
          {open ? (
            <button type="button" className={MANAGE} onClick={() => pick(p)}>
              Edit
            </button>
          ) : null}
          <CloseBtn p={p} acts={acts} />
        </span>
      </td>
    </tr>
  );
}
function OrderRow({ p, on, pick, acts, rules }: RowProps) {
  const now = usePriceOf(rules(p.ticker));
  return (
    <tr className={`${TR} ${on === p.id ? "bg-raised/60" : ""}`} data-order={String(p.id)}>
      <td>
        <button type="button" onClick={() => pick(p)} className="flex h-11 items-center" aria-label={`${p.ticker}, show on the chart`}>
          <Who p={p} />
        </button>
      </td>
      <td className="text-t1">{usd(sizeAsked(p))}</td>
      <td className="text-t1">{bare(px(p.limit))}</td>
      <td className="text-t2">{now ? bare(now) : "--"}</td>
      <td>
        <Exits p={p} />
      </td>
      <td className="text-right">
        <CloseBtn p={p} acts={acts} />
      </td>
    </tr>
  );
}
function PhoneRow({ p, pick, acts, rules }: RowProps) {
  const s = useStanding(p, rules(p.ticker));
  const open = p.state === TradeState.Open && !p.closing_bps;
  const resting = p.state === TradeState.Resting;
  return (
    <li className="border-t border-line/60 text-[14px] first:border-0" data-position={String(p.id)}>
      <button type="button" onClick={() => pick(p)} className="num flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Who p={p} size={22} />
          <span className="truncate text-[13px] text-t3">{resting ? `${usd(sizeAsked(p), 0)} at ${bare(px(p.limit))}` : open && s ? `${bare(px(p.entry))} · liq. ${bare(s.liq)}` : ""}</span>
        </span>
        {open ? <Pnl s={s} under /> : resting ? <span className="text-t3">Waiting</span> : null}
      </button>
      {!open && !resting ? (
        <div className="px-4 pb-3">
          <Doing p={p} acts={acts} />
        </div>
      ) : (
        <div className="flex justify-end gap-2 px-4 pb-3">
          {open ? (
            <button type="button" className={`${MANAGE} max-lg:h-11`} onClick={() => pick(p)}>
              Edit
            </button>
          ) : null}
          <CloseBtn p={p} acts={acts} />
        </div>
      )}
    </li>
  );
}
const usePriceOf = (m: Market) => usePrice(m).price;

// ---------------------------------------------------------------- over

function History({ past, receipts, phone }: RecordProps) {
  const now = useNow(30_000);
  if (!past) return <Note>Loading…</Note>;
  if (!past.length) return <Note>Nothing yet</Note>;
  const result = (p: TradePosition) => (p.state === TradeState.Back ? <span className="text-t2">{usd(n7(p.paid))} back</span> : <Pnl s={{ result: outcome(p), part: outcome(p) / n7(p.put) }} under={phone} />);
  const way = (p: TradePosition) => (p.entry ? `${bare(px(p.entry))} → ${bare(px(p.exit))}` : "--");
  if (phone)
    return (
      <ul>
        {past.map((p) => {
          const end = receipts?.get(String(p.id))?.end;
          return (
            <li key={String(p.id)} className="num flex min-h-16 items-center gap-2 border-t border-line/60 py-2 pl-4 pr-1 text-[14px] first:border-0">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <Who p={p} size={22} />
                <span className="truncate text-[13px] text-t3">
                  {whyOver(p)}
                  {p.entry ? ` · ${way(p)}` : ""}
                </span>
              </span>
              {result(p)}
              {end ? <Receipt tx={end} /> : <span className="w-3" />}
            </li>
          );
        })}
      </ul>
    );
  return (
    <Table cols={["Market", "PnL", "Entry → exit", "Closed by", "When", ""]} min={760}>
      {past.map((p) => {
        const end = receipts?.get(String(p.id))?.end;
        return (
          <tr key={String(p.id)} className={TR}>
            <td>
              <Who p={p} />
            </td>
            <td>{result(p)}</td>
            <td className="text-t1">{way(p)}</td>
            <td className={p.state === TradeState.Liquidated ? "text-sell" : "text-t2"}>{p.why === TradeWhy.Asked ? "You" : whyOver(p)}</td>
            <td className="text-t3">{ago(Number(p.ended) * 1000, now)}</td>
            <td className="text-right">{end ? <Receipt tx={end} /> : null}</td>
          </tr>
        );
      })}
    </Table>
  );
}

// ---------------------------------------------------------------- the pool

function Pool({ place }: { place?: Place }) {
  const p = usePool(place);
  const cells: [string, string | undefined][] = [
    ["Pool value", p.worth === undefined ? undefined : `$${fixed(p.worth, 0)}`],
    ["Share price", p.price === undefined ? undefined : usd(p.price, 4)],
    ["Locked behind trades", p.locked === undefined ? undefined : `$${fixed(p.locked, 0)}`],
    ["Fees earned", p.fees === undefined ? undefined : usd(p.fees)],
    ["Open longs", p.longs === undefined ? undefined : `$${compact(p.longs)}`],
    ["Open shorts", p.shorts === undefined ? undefined : `$${compact(p.shorts)}`],
    ["Trades so far", p.earned && fixed(p.earned.count, 0)],
    ["Your share", p.mine === undefined ? "--" : usd(p.mine)],
  ];
  return (
    <div className="p-5">
      <dl className="num grid grid-cols-4 gap-x-6 gap-y-5 max-lg:grid-cols-2">
        {cells.map(([k, v]) => (
          <div key={k}>
            <dt className="text-[13px] leading-[18px] text-t3">{k}</dt>
            <dd className="text-[20px] font-medium leading-7 text-t1">{v ?? <Wait />}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
