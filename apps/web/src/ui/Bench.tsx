/**
 * The fund page's one instrument. The fulcrum is the leverage: slide it and it settles on the next
 * fund of this coin. The weights are the money in the buy box. Pull the cord to try a price.
 */
import { feeText } from "../lib/cost";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { assetInfo, type FundInfo } from "@mochlos/sdk";
import { useStressTape, type FundView } from "../lib/chain";
import type { LogRow } from "../lib/events";
import { ago, n7, num } from "../lib/format";
import { useNow, useSize } from "../lib/motion";
import { MAX_MOVE, whatIf, type WhatIf } from "../lib/whatif";
import { Btn, motion } from "../motion/kit";
import { fundState } from "./BandGauge";
import { AssetLogo, fundName, fundPath, leverLabel } from "./FundPlate";
import { useCrank } from "./KeeperLog";
import { Chip, Num, PastRun, Shimmer, TxLink } from "./primitives";
import { money, Readings } from "./Readings";
import { balance, Rig } from "./Rig";

const TIP = 146;

export function Bench({ info, view, siblings, amount, crank, error, onDone, children }: { children?: ReactNode; info: FundInfo; view?: FundView; siblings: FundInfo[]; amount: number; crank?: LogRow; error?: string; onDone: () => Promise<unknown> | void }) {
  const nav = useNavigate();
  const now = useNow(30_000);
  const [ref, box] = useSize<HTMLDivElement>();
  const [pull, setPull] = useState<WhatIf>();
  const [shown, setShown] = useState(info.target);
  const tape = useStressTape(info);
  const setup = tape.data?.setup;
  const sim = useMemo(() => (setup ? whatIf(setup) : undefined), [setup]);
  const act = useCrank(view ?? { info }, onDone);

  const snap = view?.snap;
  const live = snap && snap.supply > 0n ? Math.abs(n7(snap.leverage)) : undefined;
  const target = Math.abs(info.target);
  const asset = assetInfo(info.assetId).label;
  const same = siblings.filter((f) => f.assetId === info.assetId);
  // the two ways of one share stand side by side
  const chips = [...new Set(siblings.map((f) => f.assetId))].flatMap((id) => siblings.filter((f) => f.assetId === id));
  const sliding = shown !== info.target;
  const long = shown > 0;

  const phone = box.w < 640 || window.innerWidth < 900;
  const s = phone ? box.w * 0.00056 : box.w * 0.00049;
  const y = Math.round(box.h * (phone ? 0.565 : 0.42));
  const leg = box.h - y - (phone ? 72 : 82);
  const cord = phone ? Math.min(30, leg * 0.2) : 80;
  const drop = Math.max(80, Math.min(phone ? 104 : 248, leg - cord - (phone ? 58 : 74))); // the ball lands on the rail
  const span = box.w - 2 * TIP * s;
  const state = fundState(view ?? {});
  const odd = view?.state && view.state !== "in-band" && !act.action;
  const go = (key: string) => nav(fundPath(key), { state: { keep: true } });

  return (
    <section className={`bench-v4 ${pull ? "is-pulled" : sliding ? "is-moving" : ""}`} aria-label={`${fundName(info)} right now`}>
      <nav className="bcoins" aria-label="Funds">
        {chips.map((f) =>
          f.key === info.key ? (
            <div className="bcoin on" key={f.key}>
              <AssetLogo id={f.assetId} size={40} />
              <h1 tabIndex={-1}>{fundName(same.find((x) => x.target === shown) ?? info)}</h1>
            </div>
          ) : (
            <Link key={f.key} to={fundPath(f.key)} className="bcoin" aria-label={fundName(f)} title={fundName(f)}>
              <AssetLogo id={f.assetId} size={40} />
              <small className={`num ${f.long ? "" : "is-short"}`} aria-hidden="true">
                {f.long ? "" : "−"}
                {Math.abs(f.target)}×
              </small>
            </Link>
          ),
        )}
        {info.version === 1 && <Chip>First version</Chip>}
      </nav>
      {children}

      <div className="bstage" ref={ref}>
        <div className="brail" style={{ top: y + leg }} aria-hidden="true" />
        <div style={{ position: "absolute", left: 0, top: y }}>
          <Rig
            lev={info.target}
            drift={live !== undefined && !sliding ? live / target - 1 : 0}
            width={box.w}
            scale={s}
            leg={leg}
            label={leverLabel(view ?? { info })}
            sim={sim}
            cord={cord}
            travel={drop / MAX_MOVE}
            onPull={setPull}
            asset={asset}
            hint={phone ? "Pull" : `${long ? "Drop" : "Raise"} the price`}
            whatIf={!phone}
            stops={same.map((f) => ({ key: f.key, lev: f.target }))}
            onStop={go}
            onPreview={setShown}
            tags={(x, lev) => ({
              mine: (
                <>
                  <b className="num">{money((x?.fund ?? 1) * amount)}</b> yours
                </>
              ),
              held: (
                <>
                  <b className="num">{money((x ? x.fund * (1 + x.fundDrift) : 1) * amount * Math.abs(lev))}</b> {asset}
                  {lev < 0 ? " short" : ""}
                </>
              ),
            })}
          />
        </div>
        <div className="bstops" style={{ top: y + leg }}>
          {same.map((f) => (
            <Link key={f.key} to={fundPath(f.key)} state={{ keep: true }} className={f.target === shown ? "on" : ""} aria-current={f.key === info.key ? "page" : undefined} style={{ left: balance(f.target) * span + TIP * s }}>
              {f.long ? "Up" : "Down"} <b className="num">{Math.abs(f.target)}×</b>
            </Link>
          ))}
        </div>

        <motion.div layout="position" className={`bnum ${long ? "" : "is-right"}`} style={phone ? { top: 0 } : { top: y + 78 }} transition={{ type: "spring", stiffness: 210, damping: 26 }}>
          <strong className="bnum-now">
            {sliding ? (
              <span className="num">
                {long ? "" : "−"}
                {Math.abs(shown)}×
              </span>
            ) : live !== undefined ? (
              <Num value={live} digits={2} prefix={info.long ? "" : "−"} suffix="×" />
            ) : error ? (
              <span className="bnum-err">{view?.unpriced ? "No price" : "Can't read it"}</span>
            ) : (
              <Shimmer w="2.4em" h={phone ? 74 : 110} />
            )}
          </strong>
          <div className="bnum-act">
            {error && !snap ? (
              <p className="bnum-why" role="alert">
                <Btn type="button" className="btn btn-ghost btn-md" onClick={() => void onDone()}>
                  Retry
                </Btn>
                {error}
              </p>
            ) : act.action || act.busy ? (
              <Btn type="button" className="btn btn-ghost btn-md" disabled={act.busy || act.price.busy || act.price.tooDear} onClick={() => void act.run()}>
                {act.busy ? act.doing : act.action === "ripcord" ? "Pull it back" : act.action === "unwind" ? "Close it down" : `Put it back to ${target}×`}
                {!act.busy && act.pay > 0 && <span className="num bnum-pay">earn {num(act.pay, 4)} USDC</span>}
              </Btn>
            ) : odd ? (
              <Chip tone={state.tone} dot>
                {state.text}
              </Chip>
            ) : act.msg?.ok ? null : (
              crank && <TxLink hash={crank.tx}>Levelled {ago(crank.at, now)}</TxLink>
            )}
            {act.action && !act.busy && <span className="crank-fee num">{act.price.error ?? `Network fee ${feeText(act.price)}`}</span>}
            {act.action && !act.busy && act.price.tooDear && <PastRun step="level" />}
            {act.msg && (
              <p className={act.msg.ok ? "ok-line" : "error-line"} role={act.msg.ok ? "status" : "alert"}>
                {act.msg.text} {act.msg.tx && <TxLink hash={act.msg.tx}>receipt</TxLink>}
              </p>
            )}
          </div>
          <Readings x={pull} ask={phone && sim ? (long ? "drops" : "rises") : undefined} asset={asset} amount={amount} />
        </motion.div>
      </div>
    </section>
  );
}
