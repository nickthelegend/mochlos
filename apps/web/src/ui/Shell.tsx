import { useEffect, useRef, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { accountUrl } from "@mochlos/sdk";
import { FUNDS, NET, useHoldings, useNotesBook } from "../lib/chain";
import { n7, num, shortAddr } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { fundName } from "./FundPlate";
import { IconClose, IconExternal, IconGauge, IconLever, IconNote, IconVault, IconWallet } from "./icons";
import { CopyButton, TxLink } from "./primitives";
import { AnimatePresence, Btn, Enter, Indicator, motion, SPRING, TapButton, useReducedMotion } from "../motion/kit";

/** The sheet comes up from the bottom on phones and in from the right on wider screens (matches the CSS breakpoint). */
const phone = () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;

function Brand() {
  return (
    <Link to="/" className="brand" aria-label="Mochlos home">
      <img src="/art/mark-128.webp" alt="" width={28} height={28} />
      <span>MOCHLOS</span>
    </Link>
  );
}

export function TopBar() {
  const notes = useNotesBook();
  const w = useWallet();
  const tabs: { to: string; label: string; count?: number }[] = [
    { to: "/funds", label: "Funds", count: FUNDS.length },
    { to: "/notes", label: "Notes", count: notes.data?.open.length },
    { to: "/vault", label: "Vault" },
    { to: "/keeper", label: "Keeper" },
    { to: "/docs", label: "Docs" },
  ];
  return (
    <motion.header className="topbar" layoutRoot>
      <div className="topbar-in">
        <Brand />
        <nav className="tabs" aria-label="Main">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} className={({ isActive }) => (isActive ? "tab on" : "tab")}>
              {({ isActive }) => (
                <>
                  {isActive && <Indicator group="topbar-tab" />}
                  {t.label}
                  {t.count !== undefined && <span className="count">{t.count}</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="topbar-right">
          <span className="net-chip">
            <span className="dot pulse" aria-hidden="true" />
            Testnet
          </span>
          <Btn type="button" className={`btn ${w.address ? "btn-ghost" : "btn-primary"} btn-sm connect`} onClick={() => w.openPanel(true)} aria-haspopup="dialog">
            <IconWallet size={18} />
            <span>{w.address ? shortAddr(w.address) : "Connect"}</span>
          </Btn>
        </div>
      </div>
    </motion.header>
  );
}

export function BottomTabs() {
  const tabs = [
    { to: "/funds", label: "Funds", icon: IconLever },
    { to: "/notes", label: "Notes", icon: IconNote },
    { to: "/vault", label: "Vault", icon: IconVault },
    { to: "/keeper", label: "Keeper", icon: IconGauge },
  ];
  return (
    <nav className="bottom-tabs" aria-label="Main (phone)">
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to} className={({ isActive }) => (isActive ? "on" : "")}>
          <t.icon size={22} />
          <span>{t.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="footer-in">
        <div className="footer-brand">
          <Brand />
          <p className="muted">Leverage on Stellar without liquidation. Stellar testnet only: test XLM, test USDC, no real money.</p>
        </div>
        <div className="footer-col">
          <span className="label">Product</span>
          <Link to="/funds">Leverage funds</Link>
          <Link to="/notes">Capped notes</Link>
          <Link to="/vault">Writer vault</Link>
          <Link to="/keeper">Keeper + agent</Link>
        </div>
        <div className="footer-col">
          <span className="label">Read</span>
          <Link to="/docs">How it works</Link>
          <Link to="/docs#contracts">Contracts on testnet</Link>
          <Link to="/docs#risks">Risks</Link>
        </div>
        <div className="footer-col">
          <span className="label">Built on</span>
          <a href="https://www.blend.capital" target="_blank" rel="noreferrer">
            Blend v2
          </a>
          <a href="https://reflector.network" target="_blank" rel="noreferrer">
            Reflector
          </a>
          <a href="https://stellar.org" target="_blank" rel="noreferrer">
            Stellar
          </a>
        </div>
        <div className="footer-col">
          <span className="label">Prior art</span>
          <a href="https://moor.fund" target="_blank" rel="noreferrer">
            moor.fund
          </a>
          <a href="https://roster.finance" target="_blank" rel="noreferrer">
            Roster Finance
          </a>
          <span>Turbolong · OrbitSpread</span>
        </div>
      </div>
      <div className="footer-ghost" aria-hidden="true">
        MOCHLOS
      </div>
      <p className="footer-legal">MIT licensed · © 2026 Nivesh Gajengi · Not investment advice; testnet software.</p>
    </footer>
  );
}

/** Bottom sheet on phone, side dialog on desktop. Focus trapped, Esc closes. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const off = reduce ? { opacity: 0 } : phone() ? { opacity: 0, y: 40 } : { opacity: 0, x: 24 };
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    el?.querySelector<HTMLElement>("button, a, input")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && el) {
        const f = [...el.querySelectorAll<HTMLElement>("button:not([disabled]), a, input:not([disabled])")];
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) {
          e.preventDefault();
          f.at(-1)!.focus();
        } else if (!e.shiftKey && document.activeElement === f.at(-1)) {
          e.preventDefault();
          f[0].focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.classList.add("no-scroll");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("no-scroll");
      prev?.focus();
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="sheet"
          className="sheet-wrap"
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.2 } }}
          exit={{ opacity: 0, transition: { duration: 0.16 } }}
        >
          <motion.div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref} initial={off} animate={{ opacity: 1, x: 0, y: 0 }} exit={{ ...off, transition: { duration: 0.16 } }} transition={SPRING}>
            <div className="sheet-handle" aria-hidden="true" />
            <div className="sheet-head">
              <h2>{title}</h2>
              <TapButton type="button" className="icon-btn" onClick={onClose} aria-label="Close">
                <IconClose size={20} />
              </TapButton>
            </div>
            <div className="sheet-body">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function WalletPanel() {
  const w = useWallet();
  const h = useHoldings(w.address);
  const book = useNotesBook();
  const close = () => w.openPanel(false);
  const myNotes = h.data && book.data ? book.data.all.filter((n) => h.data!.noteIds.some((id) => id === n.id)) : [];
  return (
    <Sheet open={w.panelOpen} onClose={close} title={w.address ? "Wallet" : "Connect a testnet wallet"}>
      {!w.address && (
        <div className="wallet-options">
          <TapButton type="button" className="wallet-opt with-art" onClick={() => w.connectFreighter()} disabled={w.connecting}>
            <img className="wallet-opt-art" src="/art/more/wallet-plug.webp" alt="" width={52} height={52} decoding="async" />
            <strong>Freighter</strong>
            <span>Browser extension. Switch it to Testnet; every write is signed in Freighter.</span>
          </TapButton>
          <TapButton type="button" className="wallet-opt with-art" onClick={() => w.connectBurner()} disabled={w.connecting}>
            <img className="wallet-opt-art" src="/art/more/wallet-key.webp" alt="" width={52} height={52} decoding="async" />
            <strong>Testnet burner</strong>
            <span>A fresh key kept in this browser. Friendbot funds it, then 300 XLM is swapped to USDC on the testnet DEX. Testnet only; clearing site data loses it.</span>
          </TapButton>
        </div>
      )}
      {w.steps.length > 0 && (
        <ol className="steps">
          {w.steps.map((s, i) => (
            <Enter as="li" key={i} className={`step-${s.state}`}>
              <span className="step-dot" aria-hidden="true" />
              <span>{s.label}</span>
              {s.tx && <TxLink hash={s.tx} />}
              {s.error && <span className="err-text">{s.error}</span>}
            </Enter>
          ))}
        </ol>
      )}
      {w.error && (
        <p className="error-line" role="alert">
          {w.error}
        </p>
      )}
      {w.wrongNetwork && (
        <p className="error-line" role="alert">
          Freighter is on another network. Switch it to Testnet to sign.
        </p>
      )}
      {w.address && (
        <div className="wallet-info">
          <div className="wallet-addr">
            <span className="label">{w.kind === "burner" ? "Testnet burner" : "Freighter"}</span>
            <span className="mono">{shortAddr(w.address)}</span>
            <CopyButton text={w.address} label="Copy address" />
            <a className="icon-btn" href={accountUrl(NET, w.address)} target="_blank" rel="noreferrer" aria-label="Account on stellar.expert">
              <IconExternal size={16} />
            </a>
          </div>
          {h.error && <p className="error-line">{h.error.message}</p>}
          <dl className="fee-rows">
            <div>
              <dt>XLM</dt>
              <dd className="mono">{h.data ? num(h.data.xlm, 2) : "…"}</dd>
            </div>
            <div>
              <dt>USDC</dt>
              <dd className="mono">{h.data ? (h.data.usdcTrust ? num(n7(h.data.usdc), 2) : "no trustline yet") : "…"}</dd>
            </div>
            {FUNDS.map((f) => (
              <div key={f.key}>
                <dt>{fundName(f)} shares</dt>
                <dd className="mono">{h.data ? num(n7(h.data.shares[f.key] ?? 0n), 4) : "…"}</dd>
              </div>
            ))}
            <div>
              <dt>Writer vault shares</dt>
              <dd className="mono">{h.data ? num(n7(h.data.lpShares), 4) : "…"}</dd>
            </div>
            <div>
              <dt>Notes owned</dt>
              <dd className="mono">{h.data ? (myNotes.length ? myNotes.map((n) => `#${n.id}`).join(", ") : "none") : "…"}</dd>
            </div>
          </dl>
          <div className="wallet-actions">
            <Btn type="button" className="btn btn-ghost btn-sm" onClick={() => w.getUsdc("300")} disabled={w.connecting}>
              <img className="btn-art" src="/art/more/faucet-tap.webp" alt="" width={22} height={22} decoding="async" />
              {w.connecting ? "Working…" : "Get 300 XLM of USDC"}
            </Btn>
            <Btn type="button" className="btn btn-quiet btn-sm" onClick={w.disconnect}>
              Disconnect
            </Btn>
            {w.kind === "burner" && (
              <Btn
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => {
                  if (window.confirm("Forget this testnet burner? Its key is only in this browser; anything it holds becomes unreachable.")) w.forgetBurner();
                }}
              >
                Forget burner
              </Btn>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}

/** Resets scroll and moves focus to the page heading on route change. */
export function useRouteFocus() {
  const loc = useLocation();
  useEffect(() => {
    if (loc.hash) {
      document.getElementById(loc.hash.slice(1))?.scrollIntoView();
      return;
    }
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true });
  }, [loc.pathname, loc.hash]);
  return loc;
}
