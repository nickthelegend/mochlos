/**
 * The connected wallet. Every wallet goes through Stellar Wallets Kit (lib/kit.ts):
 * Varial (formerly Freighter), xBull, Albedo, Rabet, Hana, or a testnet burner made in this
 * browser. A new account is funded by friendbot, then swaps some XLM to USDC on the testnet DEX.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { buyUsdc, friendbot, hasUsdcTrustline, type Signer } from "@mochlos/sdk";
import { BURNER_ID, burnerKeypair, forgetBurnerKey } from "./burner";
import { NET, accountExists } from "./chain";
import type { ISupportedWallet } from "./kit";
import { invalidate } from "./store";
import { why } from "./net";

export interface SetupStep {
  label: string;
  state: "todo" | "doing" | "done" | "error";
  tx?: string;
  error?: string;
}

interface Active {
  id: string;
  name: string;
  signer: Signer;
}

interface WalletCtx {
  /** The wallet's name, or undefined when nothing is connected. */
  name?: string;
  isBurner: boolean;
  address?: string;
  signer?: Signer;
  connecting: boolean;
  /** More test XLM is on its way, because the next step costs more than the wallet holds. */
  toppingUp: boolean;
  /** Others were quicker and the step has to be signed once more: `go` opens the wallet again, `stop` ends it. */
  again?: { go: () => void; stop: () => void };
  error?: string;
  wrongNetwork: boolean;
  steps: SetupStep[];
  /** Wallets the kit knows, detected ones first; undefined until the panel asks for them. */
  wallets?: ISupportedWallet[];
  panelOpen: boolean;
  openPanel: (open: boolean) => void;
  connect: (id: string) => Promise<void>;
  /** Connects the burner (making it if needed) and funds it. Resolves with its signer once it holds USDC. */
  startBurner: () => Promise<Signer | undefined>;
  getUsdc: (xlm?: string) => Promise<void>;
  disconnect: () => void;
  forgetBurner: () => void;
  refresh: () => void;
}

const Ctx = createContext<WalletCtx | null>(null);
const LAST_KEY = "mochlos:wallet";
const kit = () => import("./kit");
const SWAP = "1000"; // of friendbot's 10,000: Cover at 2x asks for $500
const swapLabel = (xlm: string) => `Swap ${xlm} XLM to USDC on the testnet DEX`;

export function WalletProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<Active>();
  const [connecting, setConnecting] = useState(false);
  const [toppingUp, setToppingUp] = useState(false);
  const [again, setAgain] = useState<WalletCtx["again"]>();
  const [error, setError] = useState<string>();
  const [wrongNetwork, setWrongNetwork] = useState(false);
  const [steps, setSteps] = useState<SetupStep[]>([]);
  const [wallets, setWallets] = useState<ISupportedWallet[]>();
  const [panelOpen, setPanelOpen] = useState(false);
  const address = active?.signer.publicKey;

  const refresh = useCallback(() => {
    for (const key of ["holdings:", "fund:", "funds", "room:", "notes", "events", "trade-"]) invalidate(key);
  }, []);

  const openPanel = useCallback((open: boolean) => {
    setPanelOpen(open);
    if (open) void kit().then(async (k) => setWallets((await k.listWallets()).sort((a, b) => Number(b.isAvailable) - Number(a.isAvailable))));
  }, []);

  const run = useCallback(async <T,>(job: () => Promise<T>): Promise<T | undefined> => {
    setConnecting(true);
    setError(undefined);
    try {
      return await job();
    } catch (e) {
      const text = why(e);
      setError(text);
      setSteps((s) => s.map((x) => (x.state === "doing" ? { ...x, state: "error" } : x)));
      return undefined;
    } finally {
      setConnecting(false);
    }
  }, []);

  const attach = useCallback(async (id: string, quiet = false) => {
    const k = await kit();
    const c = await k.connect(id, quiet);
    c.signer.onTopUp = setToppingUp;
    // the test wallet's key is here and signs again by itself. A person is asked, and with a button: some wallets open only after a click
    if (!c.signer.keypair)
      c.signer.onAgain = () =>
        new Promise<void>((go, stop) => {
          const end = (f: () => void) => () => {
            setAgain(undefined);
            f();
          };
          setAgain({ go: end(go), stop: end(() => stop(new Error("Stopped. Nothing changed."))) });
        });
    const name = id === BURNER_ID ? "Testnet burner" : ((await k.listWallets()).find((w) => w.id === id)?.name ?? id);
    setWrongNetwork(c.wrongNetwork);
    setActive({ id, name, signer: c.signer });
    localStorage.setItem(LAST_KEY, id);
    return c.signer;
  }, []);

  /** Friendbot, trustline and USDC, skipping whatever the account already has. */
  const prepare = useCallback(async (signer: Signer, withUsdc: boolean) => {
    const funded = await accountExists(signer.publicKey);
    const trust = funded && (await hasUsdcTrustline(NET, signer.publicKey));
    if (funded && (trust || !withUsdc)) return;
    const list: SetupStep[] = [{ label: "Fund the account with friendbot (10,000 test XLM)", state: funded ? "done" : "doing" }];
    if (withUsdc) list.push({ label: swapLabel(SWAP), state: funded ? "doing" : "todo" });
    setSteps(list);
    if (!funded) {
      await friendbot(NET, signer.publicKey);
      setSteps(list.map((s, i) => ({ ...s, state: i === 0 ? "done" : "doing" })));
    }
    if (withUsdc) {
      const { hash } = await buyUsdc(NET, signer, SWAP);
      setSteps(list.map((s, i) => ({ ...s, state: "done", tx: i === 1 ? hash : undefined })));
    }
    invalidate(`holdings:${signer.publicKey}`);
  }, []);

  const connect = useCallback(
    async (id: string) => {
      setSteps([]);
      await run(async () => prepare(await attach(id), id === BURNER_ID));
    },
    [run, attach, prepare],
  );

  const pending = useRef<Promise<Signer | undefined> | null>(null);
  const startBurner = useCallback(() => {
    // two buttons can ask at once; the account must only be made and funded once
    pending.current ??= run(async () => {
      const signer = await attach(BURNER_ID);
      await prepare(signer, true);
      return signer;
    }).finally(() => {
      pending.current = null;
    });
    return pending.current;
  }, [run, attach, prepare]);

  const getUsdc = useCallback(
    async (xlm = SWAP) => {
      if (!active) return;
      setSteps([{ label: swapLabel(xlm), state: "doing" }]);
      await run(async () => {
        const { hash } = await buyUsdc(NET, active.signer, xlm);
        setSteps([{ label: swapLabel(xlm), state: "done", tx: hash }]);
        invalidate(`holdings:${active.signer.publicKey}`);
      });
    },
    [active, run],
  );

  const disconnect = useCallback(() => {
    setActive(undefined);
    setSteps([]);
    setError(undefined);
    setWrongNetwork(false);
    localStorage.removeItem(LAST_KEY);
    void kit().then((k) => k.disconnect());
  }, []);

  const forgetBurner = useCallback(() => {
    forgetBurnerKey();
    disconnect();
  }, [disconnect]);

  // pick up the last wallet quietly; an extension that has since been removed just stays disconnected
  useEffect(() => {
    const last = localStorage.getItem(LAST_KEY);
    if (!last || (last === BURNER_ID && !burnerKeypair(false))) return;
    if (last === "albedo") return; // opens a popup every time
    attach(last, true).catch(() => undefined);
  }, [attach]);

  // back from the wallet's own window: follow the account and network it is on now
  useEffect(() => {
    if (!active || active.id === BURNER_ID) return;
    const onFocus = () =>
      void kit()
        .then(async (k) => {
          const now = await k.look(active.id);
          if (!now) return;
          if (now.address && now.address !== active.signer.publicKey) await attach(active.id, true);
          else setWrongNetwork(now.wrongNetwork);
        })
        .catch(() => undefined);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [active, attach]);

  const value = useMemo<WalletCtx>(
    () => ({ name: active?.name, isBurner: active?.id === BURNER_ID, address, signer: active?.signer, connecting, toppingUp, again, error, wrongNetwork, steps, wallets, panelOpen, openPanel, connect, startBurner, getUsdc, disconnect, forgetBurner, refresh }),
    [active, address, connecting, toppingUp, again, error, wrongNetwork, steps, wallets, panelOpen, openPanel, connect, startBurner, getUsdc, disconnect, forgetBurner, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useWallet outside WalletProvider");
  return c;
}
