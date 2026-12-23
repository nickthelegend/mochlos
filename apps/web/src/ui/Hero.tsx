/**
 * Landing: one beam from edge to edge, the claim standing on it. Pull XLM down and the fund is levelled
 * while a plain 3x loan does not; when the loan is liquidated, the words "margin call" drop off the lever.
 */
import { useEffect, useMemo, useState } from "react";
import { fundByKey, useStressTape, type FundView } from "../lib/chain";
import { biggestCrank, type LogRow } from "../lib/events";
import { n7 } from "../lib/format";
import { useNow, useSize } from "../lib/motion";
import { MAX_MOVE, whatIf, type WhatIf } from "../lib/whatif";
import { leverLabel } from "./FundPlate";
import { IconArrow } from "./icons";
import { Btn, TxLink } from "./primitives";
import { money, Readings } from "./Readings";
import { Rig } from "./Rig";
import { motion, useReducedMotion } from "../motion/kit";

/** The biggest real crank this fund has had: tipped as it was before, then level, then the live reading. */
function useReplay(live: number | undefined, crank?: LogRow) {
  const [at, setAt] = useState<"before" | "after" | "live">("before");
  const tx = crank?.tx;
  useEffect(() => {
    if (!tx) return;
    setAt("before");
    const a = window.setTimeout(() => setAt("after"), 1000);
    const b = window.setTimeout(() => setAt("live"), 3000);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, [tx]);
  if (!crank || at === "live") return live ?? 3;
  return Math.abs(at === "before" ? crank.levBefore! : crank.levAfter!);
}

const since = (t: Date, now: number) => {
  const m = Math.max(1, Math.round((now - t.getTime()) / 60_000));
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`;
};

export function Hero({ fund, events, rpcError }: { fund?: FundView; events?: LogRow[]; rpcError?: boolean }) {
  const [ref, box] = useSize<HTMLElement>();
  const now = useNow(30_000);
  const crank = biggestCrank(events);
  const value = useReplay(fund?.snap ? Math.abs(n7(fund.snap.leverage)) : undefined, crank);
  const tape = useStressTape(fundByKey("XLM3L"));
  const setup = tape.data?.setup;
  const sim = useMemo(() => (setup ? whatIf(setup) : undefined), [setup]);
  const [pull, setPull] = useState<WhatIf>();

  const phone = box.w < 768;
  const gap = phone ? 8 : 16;
  const width = box.w - 2 * gap;
  const s = phone ? box.w * 0.00056 : Math.min(0.82, Math.max(0.36, (box.w / 1440) * 0.6));
  const y = Math.round(box.h * (phone ? 0.58 : 0.525));
  // the foot stands on open floor, with room for its shadow
  const leg = box.h - y - (phone ? 158 : Math.max(44, box.h * 0.09));
  const cord = phone ? 26 : 84;
  // at the end of its pull the ball stops above the button on a phone, inside the picture on a desk
  const drop = Math.max(80, Math.min(phone ? 104 : 304, (phone ? box.h - y - 94 : leg) - cord - (phone ? 66 : 84)));
  // "Leverage" runs from your weight to the asset's; the rest fills the long arm up to the fulcrum
  const room = width - 2 * 316 * s;
  const arm = 0.75 * (width - 292 * s) - (170 + 176) * s;
  // three lines across the phone, or as tall as the space above the weights
  const wide = Math.min(box.w - 32, (y - 64 - 320 * s) / 0.615);
  const big = phone ? wide / 4.27 : Math.min(room / 4.26, box.h * 0.37);
  const small = phone ? wide / 5.28 : Math.min(arm / 10.28, big * 0.36);
  // the tail of the g comes down exactly to the ring of the fulcrum
  // (a line box of no height sits 0.35 em above its baseline)
  const sill = 144 * s + (0.214 + 0.35) * big + 1;

  const claim = (
    <h1 id="hero-title" tabIndex={-1}>
      <span className="line" style={phone ? { fontSize: big } : { fontSize: big, bottom: sill }}>
        Leverage
      </span>{" "}
      <span className="line" style={phone ? { fontSize: small } : { fontSize: small, bottom: 25 * s + 1.04 * small }}>
        without the{" "}
        {phone && <br />}
        <Falls gone={!!pull?.loanDead} by={box.h}>
          margin call.
        </Falls>
      </span>
    </h1>
  );
  return (
    <section className={`poster ${pull ? "is-pulled" : ""}`} aria-labelledby="hero-title" ref={ref}>
      {phone && claim}
      <div className="poster-rig" style={{ top: y, left: gap }}>
        <Rig
          lev={3}
          drift={value / 3 - 1}
          width={width}
          scale={s}
          leg={leg}
          label={fund ? leverLabel(fund) : "3x XLM fund, reading"}
          sim={sim}
          cord={cord}
          travel={drop / MAX_MOVE}
          onPull={setPull}
          asset="XLM"
          hint={phone ? "Pull" : "Drop the price"}
          whatIf={!phone}
          floor
          tags={(x) => ({
            mine: (
              <>
                <b className="num">{money((x?.fund ?? 1) * 100)}</b> yours
              </>
            ),
            held: (
              <>
                <b className="num">{money((x ? x.fund * (1 + x.fundDrift) : 1) * 300)}</b> XLM
              </>
            ),
          })}
        >
          {!phone && <div className="poster-claim" style={{ left: 170 * s }}>{claim}</div>}
        </Rig>
      </div>
      <Readings x={pull} ask={phone ? "drops" : undefined} asset="XLM" className="poster-read" style={{ top: phone ? y - 196 : y + 74 }} />
      <div className="poster-foot">
        <p className="poster-line">A fund pays anyone to bring it back to 3×. A note never costs more than you paid.</p>
        <div className="poster-act">
          <Btn to="/try" size="lg">
            Try it, no wallet
            <IconArrow size={20} />
          </Btn>
          <p className="poster-proof">
            {rpcError || fund?.error ? (
              <span className="err-text">Testnet is not answering</span>
            ) : (
              crank && (
                <>
                  <b className="num">
                    {Math.abs(crank.levBefore!).toFixed(2)}× → {Math.abs(crank.levAfter!).toFixed(2)}×
                  </b>
                  <TxLink hash={crank.tx}>Levelled {since(crank.at, now)}</TxLink>
                </>
              )
            )}
          </p>
        </div>
      </div>
    </section>
  );
}

/** The words slide off the beam and drop behind it; they hop back when you let go. */
function Falls({ gone, by, children }: { gone: boolean; by: number; children: string }) {
  const still = useReducedMotion();
  if (still) return <span className={gone ? "is-struck" : ""}>{children}</span>;
  return (
    <motion.span
      className="falls"
      initial={false}
      animate={gone ? { y: by, x: "-1.4em", rotate: -26 } : { y: 0, x: 0, rotate: 0 }}
      transition={gone ? { duration: 0.72, ease: [0.55, 0, 0.95, 0.6] } : { type: "spring", stiffness: 260, damping: 19 }}
    >
      {children}
    </motion.span>
  );
}
