/** Every market in one list: search, groups, favourites, sorting, and the keyboard (arrows, Enter, Esc, "/"). */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { byLeverage, useBoard, type Row } from "../lib/board";
import { useMarkets } from "../lib/desk";
import { useFavs } from "../lib/favs";
import { priceStr, signedPct } from "../lib/format";
import { GROUP_NAME, GROUPS, listing, type Group } from "../lib/listing";
import { tradePath } from "../lib/trade";
import { Caret, Close, Search, Star } from "../ui/glyphs";
import { compact, fixed, MarketMark, tone } from "../ui/kit";

type Tab = "all" | "fav" | Group;
type Sort = "ours" | "sym" | "price" | "change" | "volume";

export const LevChip = ({ max }: { max: number }) => <span className="num rounded bg-raised px-1.5 text-[13px] leading-[20px] text-t2">{max}x</span>;

export function MarketDropdown({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const markets = useMarkets();
  const max = markets?.find((m) => m.id === id)?.max;
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const uid = useId();
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  useEffect(() => {
    const h = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || (e.target as HTMLElement).closest("input, textarea, dialog") || !trigger.current?.getClientRects().length) return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, []);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <div ref={ref} className="relative">
      <button ref={trigger} type="button" data-markets className="flex h-11 items-center gap-2.5 rounded-md" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? uid : undefined} aria-label={`${id}, ${listing(id).name}. Change market`} onClick={() => setOpen((o) => !o)}>
        <MarketMark id={id} size={28} />
        <span className="text-[19px] font-medium leading-6 text-t1">{id}</span>
        {max ? <LevChip max={max} /> : null}
        <Caret className={`text-t2 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? <List uid={uid} id={id} close={close} shut={() => setOpen(false)} /> : null}
    </div>
  );
}

const COLS = "grid-cols-[minmax(0,1fr)_96px_76px_104px_104px] max-lg:grid-cols-[minmax(0,1fr)_92px_72px]";

function List({ uid, id, close, shut }: { uid: string; id: string; close: () => void; shut: () => void }) {
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ k: Sort; desc: boolean }>({ k: "ours", desc: false });
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const nav = useNavigate();
  const board = useBoard();
  const { favs, isFav, toggle } = useFavs();
  useEffect(() => input.current?.focus(), []);

  const tabs: { id: Tab; label: string }[] = [{ id: "all", label: "All" }, { id: "fav", label: "Favourites" }, ...GROUPS.filter((g) => board.some((r) => r.about.group === g)).map((g) => ({ id: g, label: GROUP_NAME[g] }))];
  const rows = useMemo(() => {
    const find = q.trim().toLowerCase();
    const val = (r: Row) => (sort.k === "price" ? r.price : sort.k === "change" ? r.change : r.volume) ?? -Infinity;
    return board
      .filter((r) => (tab === "all" || (tab === "fav" ? favs.includes(r.id) : r.about.group === tab)) && (!find || r.id.toLowerCase().includes(find) || r.about.name.toLowerCase().includes(find)))
      .sort((a, b) => {
        const c = sort.k === "ours" ? byLeverage(a, b) : sort.k === "sym" ? a.id.localeCompare(b.id) : val(a) - val(b);
        return sort.desc ? -c : c;
      });
  }, [board, tab, favs, q, sort]);
  useEffect(() => setActive(0), [q, tab]);
  useEffect(() => void list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" }), [active]);

  const go = (r: Row) => {
    shut();
    nav(tradePath(r.id));
  };
  const onKey = (e: KeyboardEvent) => {
    const at = e.target as HTMLElement;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown") setActive((i) => Math.min(rows.length - 1, i + 1));
    else if (e.key === "ArrowUp") setActive((i) => Math.max(0, i - 1));
    else if (e.key === "Enter" && rows[active] && at === input.current) go(rows[active]);
    else return;
    e.preventDefault();
  };
  const tabKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = tabs.findIndex((t) => t.id === tab);
    const n = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    setTab(n.id);
    document.getElementById(`${uid}-${n.id}`)?.focus();
  };
  const head = (k: Sort, label: string) => (
    <button type="button" onClick={() => setSort((s) => ({ k, desc: s.k === k ? !s.desc : k !== "sym" }))} className={`inline-flex items-center gap-0.5 hover:text-t2 ${sort.k === k ? "text-t2" : ""}`} aria-label={`Sort by ${label}`}>
      {label}
      {sort.k === k ? <Caret size={8} className={sort.desc ? "" : "rotate-180"} /> : null}
    </button>
  );

  return (
    <div
      id={uid}
      role="dialog"
      aria-label="Select market"
      onKeyDown={onKey}
      className="absolute left-[-20px] top-[58px] z-50 flex max-h-[min(640px,calc(100dvh-120px))] w-[780px] flex-col overflow-hidden rounded-panel bg-panel shadow-[0_5px_15px_#0000004d,0_24px_60px_#000c] ring-1 ring-line/60 max-lg:fixed max-lg:inset-x-1 max-lg:bottom-1 max-lg:top-[56px] max-lg:max-h-none max-lg:w-auto"
    >
      <div className="flex items-center gap-2 px-4 pt-4 max-lg:px-3 max-lg:pt-3">
        <label className="fbox flex h-11 flex-1 items-center gap-2 rounded-xl bg-raised px-3.5 text-t3">
          <Search size={16} />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search"
            role="combobox"
            aria-expanded
            aria-controls={`${uid}-list`}
            aria-activedescendant={rows[active] ? `${uid}-opt-${active}` : undefined}
            aria-autocomplete="list"
            aria-label="Search markets"
            className="w-full bg-transparent text-[14px] text-t1 outline-none placeholder:text-t4 max-lg:text-[16px]"
          />
          {q ? (
            <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="text-t3 hover:text-t1">
              <Close size={14} />
            </button>
          ) : null}
        </label>
        <button type="button" onClick={close} aria-label="Close market list" className="grid h-11 w-11 place-items-center rounded-xl bg-raised text-t2 hover:text-t1 lg:hidden">
          <Close size={16} />
        </button>
      </div>

      <div role="tablist" aria-label="Market groups" onKeyDown={tabKey} className="no-scrollbar mt-3 flex shrink-0 gap-1 overflow-x-auto px-4 max-lg:px-3">
        {tabs.map((t) => {
          const on = t.id === tab;
          return (
            <button key={t.id} id={`${uid}-${t.id}`} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => setTab(t.id)} className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-medium whitespace-nowrap max-lg:h-11 ${on ? "bg-hover text-t1" : "text-t3 hover:text-t2"}`}>
              {t.id === "fav" ? <Star size={12} fill={on ? "currentColor" : "none"} /> : null}
              {t.id === "fav" ? <span className="max-lg:sr-only">{t.label}</span> : t.label}
            </button>
          );
        })}
      </div>

      <div className={`num mt-3 grid shrink-0 ${COLS} items-center gap-2 px-4 pb-1.5 text-[13px] text-t3 max-lg:px-3`}>
        <span className="pl-7">{head("sym", "Market")}</span>
        <span className="text-right">{head("price", "Price")}</span>
        <span className="text-right">{head("change", "Change")}</span>
        <span className="text-right max-lg:hidden" title="All open positions here">
          Open interest
        </span>
        <span className="text-right max-lg:hidden" title="24 hours on Kraken, Hyperliquid and Gate">
          {head("volume", "Market volume")}
        </span>
      </div>

      <ul id={`${uid}-list`} ref={list} role="listbox" aria-label="Markets" className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {rows.map((r, i) => {
          const fav = isFav(r.id);
          return (
            <li
              key={r.id}
              id={`${uid}-opt-${i}`}
              data-i={i}
              data-market={r.id}
              role="option"
              aria-selected={i === active}
              aria-current={r.id === id ? "true" : undefined}
              onMouseMove={() => i !== active && setActive(i)}
              className={`num grid h-14 ${COLS} cursor-pointer items-center gap-2 rounded-lg px-2 text-[14px] ${i === active ? "bg-hover" : r.id === id ? "bg-raised/70" : ""}`}
              onClick={() => go(r)}
            >
              <span className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggle(r.id);
                  }}
                  aria-pressed={fav}
                  aria-label={`${fav ? "Remove" : "Add"} ${r.id} ${fav ? "from" : "to"} favourites`}
                  className={`grid h-8 w-8 shrink-0 place-items-center max-lg:h-11 max-lg:w-9 ${fav ? "text-warn" : "text-t4 hover:text-t2"}`}
                >
                  <Star size={16} fill={fav ? "currentColor" : "none"} />
                </button>
                <MarketMark id={r.id} size={24} />
                <span className="flex min-w-0 flex-col leading-5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-t1">{r.id}</span>
                    <LevChip max={r.market.max} />
                  </span>
                  <span className="truncate text-[13px] text-t3">{r.about.name}</span>
                </span>
              </span>
              <span className="text-right text-t1">{r.price ? priceStr(r.price).replace("$", "") : "--"}</span>
              <span className={`text-right ${tone(r.change)}`}>{r.change === undefined ? "--" : signedPct(r.change)}</span>
              <span className="text-right text-t2 max-lg:hidden">{r.open === undefined ? "--" : `$${compact(r.open)}`}</span>
              <span className="text-right text-t2 max-lg:hidden">{r.volume === undefined ? "--" : `$${fixed(r.volume, 0)}`}</span>
            </li>
          );
        })}
        {!rows.length ? (
          <li className="grid h-40 place-items-center px-6 text-center text-[14px] text-t3" role="presentation">
            {!board.length ? "Loading…" : tab === "fav" && !favs.length ? "Star a market to keep it here." : "No match"}
          </li>
        ) : null}
      </ul>
    </div>
  );
}
