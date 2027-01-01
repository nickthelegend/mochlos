/** The bar on top of every page, the menu of the phone, and the line at the foot: whether prices are live, and the tape. */
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { byLeverage, useBoard } from "../lib/board";
import { useHoldings } from "../lib/chain";
import { n7, priceStr, shortAddr, signedPct } from "../lib/format";
import { useTick } from "../lib/ticks";
import { tradePath } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { Candles, Close, Coins, Home, Keyboard, Menu, Receipt, Wallet } from "./glyphs";
import { fixed, tone } from "./kit";
import { Name } from "./Name";

export const NAV = [
  { to: "/trade", match: /^\/(trade|cover)/, label: "Trade", icon: Candles },
  { to: "/earn", match: /^\/(earn|funds|notes|vault)/, label: "Earn", icon: Coins },
  { to: "/portfolio", match: /^\/portfolio/, label: "Portfolio", icon: Wallet },
  { to: "/docs", match: /^\/(docs|prices|keeper|checks|status)/, label: "Docs", icon: Receipt },
];

export function WalletPill() {
  const w = useWallet();
  const usdc = useHoldings(w.address).data?.usdc;
  return (
    <button
      type="button"
      data-wallet
      className="pill-soft inline-flex h-10 items-center justify-center rounded-full px-5 text-[14px] font-medium whitespace-nowrap transition-[filter] hover:brightness-125 max-lg:h-11 max-lg:px-4"
      onClick={() => w.openPanel(true)}
      aria-haspopup="dialog"
    >
      {w.address ? (
        <>
          <span className="num max-lg:hidden">{shortAddr(w.address)}</span>
          <span className="num lg:hidden">{usdc === undefined ? `…${w.address.slice(-4)}` : `$${fixed(Math.floor(n7(usdc)), 0)}`}</span>
        </>
      ) : (
        <>
          <span className="max-lg:hidden">Connect wallet</span>
          <span className="lg:hidden">Connect</span>
        </>
      )}
    </button>
  );
}

function Shortcuts() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" className="grid h-10 w-10 place-items-center rounded-full text-t2 hover:text-t1" aria-label="Keyboard shortcuts" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Keyboard size={18} />
      </button>
      {open ? (
        <div className="absolute right-0 top-12 z-50 w-56 rounded-xl bg-hover p-4 text-[14px] shadow-[0_5px_15px_#0006]">
          {[
            ["L", "Long"],
            ["S", "Short"],
            ["/", "Find a market"],
          ].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between py-1 text-t2">
              <span>{v}</span>
              <kbd className="rounded bg-raised px-2 py-0.5 text-[13px] text-t1">{k}</kbd>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Drawer({ onClose }: { onClose: () => void }) {
  const { pathname } = useLocation();
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] bg-panel" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="flex h-[56px] items-center justify-between px-4">
        <span className="text-[16px] font-medium">Menu</span>
        <button type="button" autoFocus className="grid h-11 w-11 place-items-center text-t2" aria-label="Close menu" onClick={onClose}>
          <Close size={22} />
        </button>
      </div>
      <nav className="flex flex-col gap-1 px-4 pt-2">
        {[{ to: "/", match: /^\/$/, label: "Home", icon: Home }, ...NAV].map(({ to, match, label, icon: Icon }) => (
          <Link key={to} to={to} onClick={onClose} className={`flex h-14 items-center gap-3 rounded-2xl px-4 text-[17px] font-medium ${match.test(pathname) ? "bg-raised text-accent" : "text-t2"}`}>
            <Icon size={20} />
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

export function Header() {
  const { pathname } = useLocation();
  const [drawer, setDrawer] = useState(false);
  return (
    <>
      <header className="ui sticky top-0 z-40 flex h-[56px] items-center justify-between bg-page px-5 max-lg:pl-4 max-lg:pr-1">
        <div className="flex items-center gap-8">
          <Link to="/" className="flex h-11 items-center gap-3 rounded-md text-t1" aria-label="Mochlos home">
            <Name height={15} />
            <span className="inline-flex h-6 items-center rounded-md bg-warn/15 px-2 text-[13px] font-medium leading-none text-warn">Testnet</span>
          </Link>
          <nav className="flex items-center gap-5 max-lg:hidden" aria-label="Main">
            {NAV.map(({ to, match, label }) => {
              const on = match.test(pathname);
              return (
                <Link key={to} to={to} aria-current={on ? "page" : undefined} className={`text-[15px] font-medium leading-[21px] ${on ? "text-accent" : "text-t3 hover:text-t1"}`}>
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-2 max-lg:gap-0">
          <div className="max-lg:hidden">{/^\/trade/.test(pathname) ? <Shortcuts /> : null}</div>
          <WalletPill />
          <button type="button" className="grid h-11 w-11 place-items-center text-t1 lg:hidden" aria-label="Open menu" onClick={() => setDrawer(true)}>
            <Menu size={22} />
          </button>
        </div>
      </header>
      {drawer ? <Drawer onClose={() => setDrawer(false)} /> : null}
    </>
  );
}

/** 32 px at the foot of a desk: are prices coming, and what every market does. */
export function StatusBar() {
  const live = !!useTick();
  const rows = [...useBoard()].sort(byLeverage).slice(0, 16);
  return (
    <div className="ui fixed inset-x-0 bottom-0 z-30 flex h-8 items-center gap-4 bg-page px-5 text-[13px] max-lg:hidden">
      <span className={`flex shrink-0 items-center gap-1.5 ${live ? "text-buy" : "text-t3"}`}>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <rect x="1" y="7" width="2" height="4" rx=".5" fill="currentColor" />
          <rect x="5" y="4.5" width="2" height="6.5" rx=".5" fill="currentColor" />
          <rect x="9" y="2" width="2" height="9" rx=".5" fill="currentColor" />
        </svg>
        {live ? "Live" : "Waiting for a price"}
      </span>
      {/* as many as fit whole: the rest wrap out of sight */}
      <nav className="flex h-5 min-w-0 flex-1 flex-wrap gap-x-5 overflow-hidden leading-5" aria-label="Markets">
        {rows.map((r) => (
          <Link key={r.id} to={tradePath(r.id)} className="num flex shrink-0 items-center gap-1.5 text-t3 hover:text-t1">
            <span className="text-t2">{r.id}</span>
            <span className="text-t1">{r.price ? priceStr(r.price).replace("$", "") : "--"}</span>
            <span className={tone(r.change)}>{r.change === undefined ? "" : signedPct(r.change)}</span>
          </Link>
        ))}
      </nav>
      <span className="flex shrink-0 items-center gap-1.5 text-t3">
        <span className="h-1.5 w-1.5 rounded-full bg-buy" />
        Stellar testnet
      </span>
    </div>
  );
}
