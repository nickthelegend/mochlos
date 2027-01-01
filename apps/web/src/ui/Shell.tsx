import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { accountUrl } from "@mochlos/sdk";
import { FUNDS, NET, useHoldings, useNotesBook } from "../lib/chain";
import { n7, num, shortAddr } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { fundTitle } from "./FundPlate";
import { IconArrow, IconClose, IconExternal } from "./icons";
import { CopyButton, Shimmer } from "./primitives";
import { WalletSteps } from "./WalletSteps";
import { AnimatePresence, Btn, motion, SPRING, TapButton, useReducedMotion } from "../motion/kit";

/** The sheet comes up from the bottom on phones and in from the right on wider screens (matches the CSS breakpoint). */
const phone = () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;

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

/** The network took somebody else's step first, so the same step needs one more signature. */
export function SignAgain() {
  const { again } = useWallet();
  const stop = useCallback(() => again?.stop(), [again]);
  return (
    <Sheet open={!!again} onClose={stop} title="Others were quicker.">
      <Btn type="button" className="btn btn-primary btn-lg wagain" onClick={again?.go}>
        Sign once more
      </Btn>
    </Sheet>
  );
}

export function WalletPanel() {
  const w = useWallet();
  const h = useHoldings(w.address);
  const book = useNotesBook();
  const close = () => w.openPanel(false);
  const myNotes = h.data && book.data ? book.data.all.filter((n) => h.data!.noteIds.some((id) => id === n.id)) : [];
  return (
    <Sheet open={w.panelOpen} onClose={close} title={w.address ? w.name ?? "Wallet" : "Connect"}>
      {!w.address && (
        <div className="wopts">
          <TapButton type="button" className="wopt is-test" onClick={() => void w.startBurner()} disabled={w.connecting}>
            <img src="/art/more/wallet-key.webp" alt="" width={433} height={512} decoding="async" />
            <strong>Test wallet</strong>
            <span>Filled with test money</span>
          </TapButton>
          {(w.wallets ?? [])
            .filter((x) => x.id !== "burner")
            .map((x) =>
              x.isAvailable ? (
                <TapButton key={x.id} type="button" className="wopt" onClick={() => void w.connect(x.id)} disabled={w.connecting}>
                  <img src={x.icon} alt="" width={44} height={44} decoding="async" />
                  <strong>{walletName(x)}</strong>
                  <IconArrow size={20} />
                </TapButton>
              ) : (
                <a key={x.id} className="wopt is-missing" href={x.url} target="_blank" rel="noreferrer">
                  <img src={x.icon} alt="" width={44} height={44} decoding="async" />
                  <strong>{walletName(x)}</strong>
                  <span>Install</span>
                </a>
              ),
            )}
          {!w.wallets && <Shimmer w="100%" h={64} />}
        </div>
      )}
      <WalletSteps />
      {w.wrongNetwork && (
        <p className="error-line" role="alert">
          Switch {w.name} to Testnet to sign.
        </p>
      )}
      {w.address && (
        <div className="winfo">
          <p className="winfo-addr">
            <span className="num">{shortAddr(w.address)}</span>
            <CopyButton text={w.address} label="Copy address" />
            <a className="icon-btn" href={accountUrl(NET, w.address)} target="_blank" rel="noreferrer" aria-label="Account on stellar.expert">
              <IconExternal size={16} />
            </a>
          </p>
          {h.error && <p className="error-line">{h.error.message}</p>}
          <p className="winfo-usdc">
            <b className="num">{h.data ? num(n7(h.data.usdc), 2) : <Shimmer w={180} h={60} />}</b> USDC
          </p>
          <Btn type="button" className="btn btn-ghost btn-lg" onClick={() => w.getUsdc("1000")} disabled={w.connecting}>
            {w.connecting ? "Working…" : "Swap 1,000 XLM for USDC"}
          </Btn>
          <dl className="winfo-rows">
            <div>
              <dt>XLM</dt>
              <dd className="num">{h.data ? num(h.data.xlm, 2) : "…"}</dd>
            </div>
            {FUNDS.filter((f) => (h.data?.shares[f.key] ?? 0n) > 0n).map((f) => (
              <Link key={f.key} to={`/funds/${f.key}`} onClick={close}>
                <dt>{fundTitle(f)}</dt>
                <dd className="num">{num(n7(h.data!.shares[f.key]), 4)}</dd>
              </Link>
            ))}
            {h.data && h.data.lpShares > 0n && (
              <Link to="/vault" onClick={close}>
                <dt>Vault</dt>
                <dd className="num">{num(n7(h.data.lpShares), 4)}</dd>
              </Link>
            )}
            {myNotes.map((n) => (
              <Link key={String(n.id)} to={`/notes/${n.market}?note=${n.id}`} onClick={close}>
                <dt>Note #{String(n.id)}</dt>
                <dd>
                  {n.market} {n.up ? "up" : "down"}
                </dd>
              </Link>
            ))}
          </dl>
          <div className="winfo-out">
            <Btn type="button" className="btn btn-quiet btn-md" onClick={w.disconnect}>
              Disconnect
            </Btn>
            {w.isBurner && (
              <Btn
                type="button"
                className="btn btn-quiet btn-md"
                onClick={() => {
                  if (window.confirm("Forget this test wallet? Its key is only in this browser; anything it holds becomes unreachable.")) w.forgetBurner();
                }}
              >
                Forget it
              </Btn>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}

/** Freighter was renamed Varial; people still look for the old name. */
const walletName = (x: { id: string; name: string }) => (x.id === "varial" ? "Varial (Freighter)" : x.name);

/** Resets scroll and moves focus to the page heading on route change. */
export function useRouteFocus() {
  const loc = useLocation();
  useEffect(() => {
    if (loc.hash) {
      document.getElementById(loc.hash.slice(1))?.scrollIntoView();
      return;
    }
    if ((loc.state as { keep?: boolean } | null)?.keep) return;
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true });
  }, [loc.pathname, loc.hash]);
  return loc;
}
