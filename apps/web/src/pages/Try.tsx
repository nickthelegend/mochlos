/** The guided path: a test wallet, a real buy, a worse day and a paid levelling, one button at a time. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Fund, toUnits, type FundInfo } from "@mochlos/sdk";
import { fundByKey, LIVE_FUNDS, NET, useFunds, useHoldings, useRoom } from "../lib/chain";
import { feeText, useCost } from "../lib/cost";
import { n7, num, usd } from "../lib/format";
import { useKeeper } from "../lib/keeper";
import { why } from "../lib/net";
import { useWallet } from "../lib/wallet";
import { AnimatePresence, Btn, BtnLink, EASE, motion } from "../motion/kit";
import { fundName } from "../ui/FundPlate";
import { IconArrow, IconCheck } from "../ui/icons";
import { KeeperBench, KeeperControl, KeeperRuns, useBench } from "../ui/KeeperBot";
import { PastRun, TxLink } from "../ui/primitives";
import { StressCard } from "../ui/StressCard";
import { TOPPING_UP } from "../ui/Ticket";
import { WalletSteps } from "../ui/WalletSteps";

const FIRST = fundByKey("SPY3L")!;
/** What it buys when the desk has no SPY left for 25 USDC of the first. */
const SECOND = fundByKey("QQQ3L")!;
const SPEND = 25;

type StepId = "wallet" | "buy" | "stress" | "keep";

export default function Try() {
  const w = useWallet();
  const k = useKeeper();
  const funds = useFunds();
  const h = useHoldings(w.address).data;
  // the landing's button asks for the buy itself: the wallet is made on the way
  const { state } = useLocation();
  const wanted = !!(state as { buy?: boolean } | null)?.buy;
  const [at, setAt] = useState<StepId>(wanted ? "buy" : "wallet");
  const [buying, setBuying] = useState(false);
  const [bought, setBought] = useState<{ shares: number; tx: string }>();
  const [err, setErr] = useState<string>();
  const [picked, setPicked] = useState<FundInfo>(); // stays the same once it is being bought
  const room = useRoom(FIRST).data;
  const short = !!room && n7(room.buy) < SPEND;
  const other = useRoom(short ? SECOND : undefined).data;
  const FUND = picked ?? (short ? SECOND : FIRST);
  const soldOut = !picked && short && !!other && n7(other.buy) < SPEND;
  const [stressed, setStressed] = useState(false);
  const view = funds.data?.find((f) => f.info.key === FUND.key);
  const focus = useBench(funds.data);
  const usdc = h ? n7(h.usdc) : 0;
  const cranked = k.runs.filter((r) => r.state === "done").length;
  const done: Record<StepId, boolean> = { wallet: !!w.address && usdc > 0, buy: !!bought || n7(h?.shares[FUND.key] ?? 0n) > 0.01, stress: stressed, keep: cranked > 0 };

  const price = useCost(at === "buy" && w.signer && !bought && usdc >= SPEND && !soldOut ? `try:${FUND.key}:${w.address}` : null, async () =>
    (await Fund.connect(NET, FUND, w.signer)).h.cost("mint", { to: w.address, usdc_in: toUnits(SPEND), min_shares: 0n }),
  );

  const buy = async () => {
    setErr(undefined);
    setBuying(true);
    setPicked(FUND);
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
      setErr(why(e));
      setPicked(undefined);
    } finally {
      setBuying(false);
    }
  };

  const nav = useNavigate();
  const asked = useRef(false);
  useEffect(() => {
    if (!wanted || asked.current || !room || (short && !other)) return;
    asked.current = true;
    nav(".", { replace: true, state: null });
    if (!soldOut) void buy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, room, other]);

  const go = (label: string, on: () => void, disabled = false) => (
    <Btn type="button" className="btn btn-primary btn-lg" disabled={disabled} onClick={on}>
      {label}
    </Btn>
  );
  const next = (to: StepId) => (
    <Btn type="button" className="btn btn-primary btn-lg" onClick={() => setAt(to)}>
      Next <IconArrow size={20} />
    </Btn>
  );

  const steps: { id: StepId; name: string; title: string; act: ReactNode; result?: ReactNode; stage: ReactNode }[] = [
    {
      id: "wallet",
      name: "Wallet",
      title: "Make a test wallet.",
      act: done.wallet ? next("buy") : go(w.connecting ? "Working…" : "Make it", () => void w.startBurner(), w.connecting),
      result: done.wallet ? <span className="num">{num(usdc, 2)} test USDC</span> : undefined,
      stage: <img className="try-art" src="/art/more/wallet-key.webp" alt="" width={433} height={512} />,
    },
    {
      id: "buy",
      name: "Buy",
      title: `Buy ${fundName(FUND)}.`,
      act: done.buy && !buying ? next("stress") : go(buying ? (w.toppingUp ? TOPPING_UP : w.connecting ? "Making a wallet…" : "Buying…") : soldOut ? "Sold out for now" : `Pay ${SPEND} USDC`, () => void buy(), buying || soldOut || w.connecting || price.busy || price.tooDear || (done.wallet && usdc < SPEND)),
      result: bought && (
        <>
          <span className="num">
            {num(bought.shares, 4)} shares, {usd(bought.shares * (view?.snap ? n7(view.snap.nav_per_share) : 1))}
          </span>{" "}
          <TxLink hash={bought.tx}>receipt</TxLink>
        </>
      ),
      stage: <img className="try-art" src="/art/more/fund-token.webp" alt="" width={439} height={512} />,
    },
    {
      id: "stress",
      name: "Stress",
      title: "Make the day worse.",
      act: (
        <Btn
          type="button"
          className="btn btn-primary btn-lg"
          onClick={() => {
            setStressed(true);
            setAt("keep");
          }}
        >
          Next <IconArrow size={20} />
        </Btn>
      ),
      stage: <StressCard info={FUND} />,
    },
    {
      id: "keep",
      name: "Level",
      title: "Level it. Get paid.",
      act: <KeeperControl />,
      stage: (
        <>
          <KeeperBench focus={focus} />
          <KeeperRuns fund={(focus?.info ?? LIVE_FUNDS[0]).key} />
        </>
      ),
    },
  ];
  const i = steps.findIndex((s) => s.id === at);
  const s = steps[i];
  const all = done.buy && done.stress && done.keep;

  return (
    <div className={`page wrap tryp at-${at}`}>
      <ol className="try-rail" aria-label="Steps">
        {steps.map((x) => (
          <li key={x.id} className={`${x.id === at ? "on" : ""} ${done[x.id] ? "done" : ""}`}>
            <button type="button" aria-current={x.id === at ? "step" : undefined} onClick={() => setAt(x.id)}>
              <i>{done[x.id] && <IconCheck size={16} />}</i>
              {x.name}
            </button>
          </li>
        ))}
      </ol>
      <AnimatePresence mode="wait" initial={false}>
        <motion.section key={at} className="try-step" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.22, ease: EASE }}>
          <div className="try-say">
            <h1 tabIndex={-1}>{s.title}</h1>
            {s.act}
            {(at === "wallet" || (at === "buy" && (buying || !!w.error))) && <WalletSteps />}
            {at === "buy" && !bought && !err && (price.cost || price.busy || price.error) && <p className="kbot-fee num">{price.error ?? `Network fee ${feeText(price)}`}</p>}
            {at === "buy" && !bought && !err && price.tooDear && <PastRun step="buy" />}
            {at === "buy" && err && (
              <p className="error-line" role="alert">
                {err}
              </p>
            )}
            {at === "buy" && !bought && done.wallet && usdc < SPEND && (
              <button type="button" className="link-btn" onClick={() => void w.getUsdc()} disabled={w.connecting}>
                Get test USDC first
              </button>
            )}
            {s.result && <p className="try-result">{s.result}</p>}
            {all && at === "keep" && (
              <p className="try-on">
                <BtnLink to={`/funds/${FUND.key}`} className="btn btn-ghost btn-lg">
                  Open your fund
                </BtnLink>
                <BtnLink to="/notes" className="btn btn-ghost btn-lg">
                  Try a note
                </BtnLink>
              </p>
            )}
          </div>
          <div className="try-stage">{s.stage}</div>
        </motion.section>
      </AnimatePresence>
    </div>
  );
}
