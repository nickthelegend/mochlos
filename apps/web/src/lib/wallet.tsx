/**
 * Two real wallets, both Stellar testnet:
 * - Freighter (browser extension): every write is signed in Freighter.
 * - Testnet burner: a fresh keypair kept in this browser's localStorage,
 *   funded by friendbot, then 300 XLM swapped to USDC on the testnet DEX.
 * Writes go through @mochlos/sdk with a Signer either way.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getAddress, getNetworkDetails, isConnected, requestAccess, signTransaction } from "@stellar/freighter-api";
import { Asset, Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { buyUsdc, friendbot, hasUsdcTrustline, keypairSigner, usdcAsset, type Signer } from "@mochlos/sdk";
import { NET } from "./chain";
import { invalidate } from "./store";

export type WalletKind = "freighter" | "burner";

export interface SetupStep {
  label: string;
  state: "todo" | "doing" | "done" | "error";
  tx?: string;
  error?: string;
}

interface WalletCtx {
  kind?: WalletKind;
  address?: string;
  signer?: Signer;
  connecting: boolean;
  error?: string;
  wrongNetwork: boolean;
  steps: SetupStep[];
  panelOpen: boolean;
  openPanel: (open: boolean) => void;
  connectFreighter: () => Promise<void>;
  connectBurner: () => Promise<void>;
  getUsdc: (xlm?: string) => Promise<void>;
  disconnect: () => void;
  forgetBurner: () => void;
  refresh: () => void;
}

const Ctx = createContext<WalletCtx | null>(null);
const BURNER_KEY = "mochlos:testnet-burner";
const KIND_KEY = "mochlos:wallet";

function burnerKeypair(create: boolean): Keypair | null {
  try {
    const s = localStorage.getItem(BURNER_KEY);
    if (s) return Keypair.fromSecret(s);
  } catch {
    /* storage blocked */
  }
  if (!create) return null;
  const kp = Keypair.random();
  localStorage.setItem(BURNER_KEY, kp.secret());
  return kp;
}

function freighterSigner(address: string): Signer {
  return {
    publicKey: address,
    signTransaction: async (xdr: string) => {
      const r = await signTransaction(xdr, { networkPassphrase: NET.passphrase, address });
      if (r.error) throw new Error(`Freighter: ${r.error.message ?? "signing was rejected"}`);
      return { signedTxXdr: r.signedTxXdr, signerAddress: r.signerAddress };
    },
  };
}

/** Same as the SDK's buyUsdc, but signed by any Signer (Freighter). */
async function buyUsdcWithSigner(signer: Signer, xlm: string): Promise<string> {
  const horizon = new Horizon.Server(NET.horizonUrl);
  const paths = await horizon.strictSendPaths(Asset.native(), xlm, [usdcAsset]).call();
  const best = paths.records[0];
  if (!best) throw new Error("No XLM → USDC path on the testnet DEX right now");
  const acc = await horizon.loadAccount(signer.publicKey);
  const b = new TransactionBuilder(acc, { fee: "10000", networkPassphrase: NET.passphrase });
  if (!(await hasUsdcTrustline(NET, signer.publicKey))) b.addOperation(Operation.changeTrust({ asset: usdcAsset }));
  b.addOperation(
    Operation.pathPaymentStrictSend({
      sendAsset: Asset.native(),
      sendAmount: xlm,
      destination: signer.publicKey,
      destAsset: usdcAsset,
      destMin: (Number(best.destination_amount) * 0.97).toFixed(7),
      path: best.path.map((p) => (p.asset_type === "native" ? Asset.native() : new Asset(p.asset_code, p.asset_issuer))),
    }),
  );
  const tx = b.setTimeout(120).build();
  const signed = await signer.signTransaction(tx.toXDR(), { networkPassphrase: NET.passphrase });
  const res = await horizon.submitTransaction(TransactionBuilder.fromXDR(signed.signedTxXdr, NET.passphrase));
  return res.hash;
}

async function accountExists(address: string) {
  try {
    await new Horizon.Server(NET.horizonUrl).loadAccount(address);
    return true;
  } catch {
    return false;
  }
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [kind, setKind] = useState<WalletKind>();
  const [address, setAddress] = useState<string>();
  const [signer, setSigner] = useState<Signer>();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string>();
  const [wrongNetwork, setWrongNetwork] = useState(false);
  const [steps, setSteps] = useState<SetupStep[]>([]);
  const [panelOpen, openPanel] = useState(false);

  const refresh = useCallback(() => {
    if (address) invalidate(`holdings:${address}`);
    invalidate("funds");
    invalidate("notes");
    invalidate("events");
  }, [address]);

  const setStep = (i: number, patch: Partial<SetupStep>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const connectFreighter = useCallback(async () => {
    setConnecting(true);
    setError(undefined);
    try {
      const c = await isConnected();
      if (c.error || !c.isConnected) throw new Error("Freighter is not installed in this browser. Install it from freighter.app, or use a testnet burner.");
      const r = await requestAccess();
      if (r.error || !r.address) throw new Error(r.error?.message ?? "Freighter did not share an address");
      const nd = await getNetworkDetails();
      setWrongNetwork(nd.networkPassphrase !== NET.passphrase);
      setKind("freighter");
      setAddress(r.address);
      setSigner(freighterSigner(r.address));
      localStorage.setItem(KIND_KEY, "freighter");
      if (!(await accountExists(r.address))) {
        setSteps([{ label: "Fund this testnet account with friendbot", state: "doing" }]);
        await friendbot(NET, r.address);
        setSteps([{ label: "Fund this testnet account with friendbot", state: "done" }]);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setConnecting(false);
    }
  }, []);

  const connectBurner = useCallback(async () => {
    setConnecting(true);
    setError(undefined);
    setWrongNetwork(false);
    const existing = burnerKeypair(false);
    const kp = existing ?? burnerKeypair(true)!;
    setKind("burner");
    setAddress(kp.publicKey());
    setSigner(keypairSigner(kp, NET.passphrase));
    localStorage.setItem(KIND_KEY, "burner");
    try {
      const funded = await accountExists(kp.publicKey());
      const trust = funded && (await hasUsdcTrustline(NET, kp.publicKey()));
      if (!funded || !trust) {
        setSteps([
          { label: "Create a keypair in this browser (testnet only)", state: "done" },
          { label: "Fund it with friendbot (10,000 test XLM)", state: funded ? "done" : "doing" },
          { label: "Swap 300 XLM to USDC on the testnet DEX", state: "todo" },
        ]);
        if (!funded) {
          await friendbot(NET, kp.publicKey());
          setStep(1, { state: "done" });
        }
        setStep(2, { state: "doing" });
        try {
          const { hash } = await buyUsdc(NET, kp, "300");
          setStep(2, { state: "done", tx: hash });
        } catch (e) {
          setStep(2, { state: "error", error: (e as Error).message });
          throw e;
        }
      }
      invalidate(`holdings:${kp.publicKey()}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setConnecting(false);
    }
  }, []);

  const getUsdc = useCallback(
    async (xlm = "300") => {
      if (!signer || !address) return;
      setConnecting(true);
      setError(undefined);
      setSteps([{ label: `Swap ${xlm} XLM to USDC on the testnet DEX`, state: "doing" }]);
      try {
        const kp = kind === "burner" ? burnerKeypair(false) : null;
        const hash = kp ? (await buyUsdc(NET, kp, xlm)).hash : await buyUsdcWithSigner(signer, xlm);
        setSteps([{ label: `Swap ${xlm} XLM to USDC on the testnet DEX`, state: "done", tx: hash }]);
        invalidate(`holdings:${address}`);
      } catch (e) {
        setSteps([{ label: `Swap ${xlm} XLM to USDC on the testnet DEX`, state: "error", error: (e as Error).message }]);
        setError((e as Error).message);
      } finally {
        setConnecting(false);
      }
    },
    [signer, address, kind],
  );

  const disconnect = useCallback(() => {
    setKind(undefined);
    setAddress(undefined);
    setSigner(undefined);
    setSteps([]);
    setError(undefined);
    setWrongNetwork(false);
    localStorage.removeItem(KIND_KEY);
  }, []);

  const forgetBurner = useCallback(() => {
    localStorage.removeItem(BURNER_KEY);
    disconnect();
  }, [disconnect]);

  // restore the last session quietly (burner from storage, Freighter only if already allowed)
  useEffect(() => {
    const last = localStorage.getItem(KIND_KEY);
    if (last === "burner" && burnerKeypair(false)) {
      const kp = burnerKeypair(false)!;
      setKind("burner");
      setAddress(kp.publicKey());
      setSigner(keypairSigner(kp, NET.passphrase));
    } else if (last === "freighter") {
      getAddress()
        .then(async (r) => {
          if (r.address) {
            const nd = await getNetworkDetails();
            setWrongNetwork(nd.networkPassphrase !== NET.passphrase);
            setKind("freighter");
            setAddress(r.address);
            setSigner(freighterSigner(r.address));
          }
        })
        .catch(() => undefined);
    }
  }, []);

  const value = useMemo<WalletCtx>(
    () => ({ kind, address, signer, connecting, error, wrongNetwork, steps, panelOpen, openPanel, connectFreighter, connectBurner, getUsdc, disconnect, forgetBurner, refresh }),
    [kind, address, signer, connecting, error, wrongNetwork, steps, panelOpen, connectFreighter, connectBurner, getUsdc, disconnect, forgetBurner, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useWallet outside WalletProvider");
  return c;
}
