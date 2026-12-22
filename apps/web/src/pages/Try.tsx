/** The guided path: a burner wallet, a real buy, the stress slider and a paid crank, one button at a time. */
import { useState, type ReactNode } from "react";
import { Fund, toUnits } from "@mochlos/sdk";
import { fundByKey, NET, useFunds, useHoldings } from "../lib/chain";
import { n7, num, usd } from "../lib/format";
import { useKeeper } from "../lib/keeper";
import { useWallet } from "../lib/wallet";
import { AnimatePresence, Btn, BtnLink, EASE, motion } from "../motion/kit";
import { fundName } from "../ui/FundPlate";
import { IconArrow, IconCheck } from "../ui/icons";
import { KeeperBench, KeeperControl, KeeperRuns, useBench } from "../ui/KeeperBot";
import { TxLink } from "../ui/primitives";
import { StressCard } from "../ui/StressCard";
import { WalletSteps } from "../ui/WalletSteps";

const FUND = fundByKey("XLM3L")!;
const SPEND = 25;

type StepId = "wallet" | "buy" | "stress" | "keep";

export default function Try() {
  const w = useWallet();
  const k = useKeeper();
  const funds = useFunds();
  const h = useHoldings(w.address).data;
  const [at, setAt] = useState<StepId>("wallet");
  const [buying, setBuying] = useState(false);
  const [bought, setBought] = useState<{ shares: number; tx: string }>();
  const [err, setErr] = useState<string>();
  const [stressed, setStressed] = useState(false);
  const view = funds.data?.find((f) => f.info.key === FUND.key);
  const focus = useBench(funds.data);
  const usdc = h ? n7(h.usdc) : 0;
  const cranked = k.runs.filter((r) => r.state === "done").length;
  const done: Record<StepId, boolean> = { wallet: !!w.address && usdc > 0, buy: !!bought, stress: stressed, keep: cranked > 0 };

  const buy = async () => {
    setErr(undefined);
    setBuying(true);
    try {
      const signer = w.signer ?? (await w.startBurner());
      if (!signer) return;
      const f = await Fund.connect(NET, FUND, signer);
      const navNow = (await f.snapshot()).nav_per_share;
      const amount = toUnits(SPEND);
      const r = await f.mint(signer.publicKey, amount, (((amount * 10_000_000n) / navNow) * 98n) / 100n);
      setBought({ shares: n7(r.result), tx: r.txHash });
      w.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBuying(false);
    }
  };

  const next = (to: StepId) => (
    <Btn type="button" className="btn btn-primary btn-lg" onClick={() => setAt(to)}>
      Next <IconArrow size={18} />
    </Btn>
  );

  const steps: { id: StepId; title: string; body: string; act: ReactNode; result?: ReactNode }[] = [
    {
      id: "wallet",
      title: "Make a testnet wallet",
      body: "A fresh key, kept only in this browser. Friendbot gives it test XLM, then it swaps some for test USDC on the Stellar testnet DEX.",
      act: done.wallet ? (
        next("buy")
      ) : (
        <Btn type="button" className="btn btn-primary btn-lg" disabled={w.connecting} onClick={() => void w.startBurner()}>
          {w.connecting ? "Working…" : "Make a wallet"}
        </Btn>
      ),
      result: done.wallet ? `${num(usdc, 2)} test USDC ready` : undefined,
    },
    {
      id: "buy",
      title: `Buy ${fundName(FUND)} with ${SPEND} USDC`,
      body: "One transaction: the fund borrows, swaps at the Reflector price and posts the collateral. You get a token that holds the leverage for you.",
      act: done.buy ? (
        next("stress")
      ) : (
        <Btn type="button" className="btn btn-primary btn-lg" disabled={buying || w.connecting || (done.wallet && usdc < SPEND)} onClick={() => void buy()}>
          {buying ? "Buying…" : `Buy for ${SPEND} USDC`}
        </Btn>
      ),
      result: bought && (
        <>
          {num(bought.shares, 4)} shares, worth {usd(bought.shares * (view?.snap ? n7(view.snap.nav_per_share) : 1), 2)} <TxLink hash={bought.tx}>receipt</TxLink>
        </>
      ),
    },
    {
      id: "stress",
      title: "Make the day worse",
      body: "Drag the slider until the ordinary loan is liquidated. The prices are real; the slider makes every move bigger.",
      act: (
        <Btn
          type="button"
          className="btn btn-primary btn-lg"
          onClick={() => {
            setStressed(true);
            setAt("keep");
          }}
        >
          Next <IconArrow size={18} />
        </Btn>
      ),
    },
    {
      id: "keep",
      title: "Level a fund and get paid",
      body: "Any fund that has drifted pays the first person to crank it. Run the keeper and it sends every crank that is open.",
      act: <KeeperControl />,
      result: cranked ? `${cranked} crank${cranked === 1 ? "" : "s"} sent, ${k.earned.toFixed(4)} USDC earned` : undefined,
    },
  ];

  return (
    <div className="page wrap try">
      <header className="page-head">
        <h1 tabIndex={-1}>Try it in four steps</h1>
      </header>
      <div className={`try-grid at-${at}`}>
        <ol className="try-steps">
          {steps.map((s, i) => {
            const on = s.id === at;
            return (
              <li key={s.id} className={`${on ? "on" : ""} ${done[s.id] ? "done" : ""}`}>
                <button type="button" className="try-title" aria-expanded={on} onClick={() => setAt(s.id)}>
                  <span className="try-n">{done[s.id] ? <IconCheck size={20} /> : i + 1}</span>
                  <span>{s.title}</span>
                </button>
                <AnimatePresence initial={false}>
                  {on && (
                    <motion.div className="try-body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: EASE }}>
                      <p>{s.body}</p>
                      {s.act}
                      {s.id === "wallet" && <WalletSteps />}
                      {s.id === "buy" && err && (
                        <p className="error-line" role="alert">
                          {err}
                        </p>
                      )}
                      {s.id === "buy" && !bought && done.wallet && usdc < SPEND && (
                        <button type="button" className="link-btn" onClick={() => void w.getUsdc()} disabled={w.connecting}>
                          Get more test USDC first
                        </button>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
                {s.result && <p className="try-result">{s.result}</p>}
              </li>
            );
          })}
        </ol>
        <div className="try-stage">
          {at === "stress" ? (
            <StressCard info={FUND} />
          ) : (
            <>
              <KeeperBench focus={at === "keep" ? focus : view?.snap ? { info: FUND, value: Math.abs(n7(view.snap.leverage)) } : undefined} />
              {at === "keep" && <KeeperRuns />}
            </>
          )}
        </div>
      </div>
      {done.buy && done.stress && done.keep && (
        <section className="card try-done">
          <h2 className="card-title">That was the whole product.</h2>
          <p>Your shares stay in this browser's wallet. Redeem them on the fund page whenever you like, or price a note.</p>
          <div className="hero-ctas">
            <BtnLink to="/funds/XLM3L" className="btn btn-primary btn-md">
              Open your fund
            </BtnLink>
            <BtnLink to="/notes" className="btn btn-ghost btn-md">
              Price a note
            </BtnLink>
          </div>
        </section>
      )}
    </div>
  );
}
