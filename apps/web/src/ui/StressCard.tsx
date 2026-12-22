/**
 * The stress slider: the last ~22 hours of a fund's real Reflector prices, with every move
 * multiplied by what the slider says, run through the contract's own rebalance math. The fund
 * is set against an ordinary loan of the same leverage that nobody rebalances.
 */
import { useEffect, useMemo, useState } from "react";
import { fromUnits, replay, sameReplay, StressLens, type FundInfo, type Replay } from "@mochlos/sdk";
import { NET, useStressTape, type StressTape } from "../lib/chain";
import { usd } from "../lib/format";
import { useWidth } from "../lib/motion";
import { AnimatePresence, motion } from "../motion/kit";
import { fundName } from "./FundPlate";
import { AddrLink, Num, Shimmer } from "./primitives";
import { ErrorLine } from "./StateCard";

const MIN = 1;
const MAX = 20;
const clock = (t: bigint) => new Date(Number(t) * 1000).toISOString().slice(11, 16);
const nav = (v: bigint) => fromUnits(v);

/** The smallest whole multiple at which the loan is closed and the fund is not. */
function breaking(t: StressTape): number | null {
  for (let m = MIN; m <= MAX; m++) {
    const r = replay(t.setup, t.tape, m * 100);
    if (r.loan_liquidated !== undefined && r.fund_liquidated === undefined) return m;
  }
  return null;
}

function verdict(info: FundInfo, r: Replay, amp: number) {
  const fund = nav(r.fund.at(-1)!);
  const loan = nav(r.loan.at(-1)!);
  const cranks = `${r.cranks.length} crank${r.cranks.length === 1 ? "" : "s"}`;
  if (r.fund_liquidated !== undefined) return `At this size the fund is liquidated too, at ${clock(r.times[r.fund_liquidated])}.`;
  if (r.loan_liquidated !== undefined) {
    const at = clock(r.times[r.loan_liquidated]);
    return fund >= loan
      ? `The loan is liquidated at ${at} and is out of the market. ${cranks} keep the fund alive to the end.`
      : `The loan is liquidated at ${at}. The fund survives on ${cranks}, but selling low that often costs it more than the loan had left.`;
  }
  if (Math.abs(fund - loan) < 3) return `${amp === 1 ? "The day as it really was" : "Still inside what both can take"}: ${cranks} and the two finish level.`;
  return fund > loan ? `Nobody is liquidated. Rebalancing leaves the fund ahead of the loan.` : `Nobody is liquidated. Rebalancing in a choppy day costs the fund a little against the loan.`;
}

type Check = { state: "idle" | "asking" | "same" | "differs" | "error"; text?: string };

/** Asks the stress contract for the same replay and compares every number. */
function useContractCheck(info: FundInfo, t: StressTape | undefined, mine: Replay | undefined, amp: number): Check {
  const [check, setCheck] = useState<Check>({ state: "idle" });
  useEffect(() => {
    if (!t || !mine) return;
    setCheck({ state: "asking" });
    let gone = false;
    const timer = window.setTimeout(async () => {
      try {
        const lens = await StressLens.connect(NET);
        const theirs = await lens.replay(info.id, amp * 100, { end: Number(t.tape.at(-1)!.timestamp), step: 900, points: 88 });
        if (!gone) setCheck({ state: sameReplay(mine, theirs) ? "same" : "differs" });
      } catch (e) {
        if (!gone) setCheck({ state: "error", text: (e as Error).message });
      }
    }, 450);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [info.id, t, mine, amp]);
  return check;
}

export function StressCard({ info, big = false }: { info: FundInfo; big?: boolean }) {
  const tape = useStressTape(info);
  const t = tape.data;
  const breaks = useMemo(() => (t ? breaking(t) : null), [t]);
  const [picked, setPicked] = useState<number>();
  useEffect(() => setPicked(undefined), [info.key]);
  const amp = picked ?? breaks ?? MIN;
  const r = useMemo(() => (t ? replay(t.setup, t.tape, Math.round(amp * 100)) : undefined), [t, amp]);
  const check = useContractCheck(info, t, r, amp);
  const hours = t ? Math.round(Number(t.tape.at(-1)!.timestamp - t.tape[0].timestamp) / 3600) : 22;
  const move = r ? Number(r.path.at(-1)!) / 1e7 - 1 : 0;
  const loanDead = r?.loan_liquidated !== undefined;
  const fundDead = r?.fund_liquidated !== undefined;
  const pos = (v: number) => `${((v - MIN) / (MAX - MIN)) * 100}%`;

  return (
    <section className={`stress ${big ? "is-big" : ""}`} aria-label={`Stress test for ${fundName(info)}`}>
      <div className="stress-ctl">
        <label htmlFor={`amp-${info.key}`}>
          Make the last {hours} hours wilder: <b className="num">{amp}×</b>
        </label>
        <div className="stress-range" style={{ "--fill": pos(amp), "--brk": breaks ? pos(breaks) : "100%" } as React.CSSProperties}>
          <input id={`amp-${info.key}`} type="range" min={MIN} max={MAX} step={0.5} value={amp} disabled={!t} onChange={(e) => setPicked(Number(e.target.value))} aria-valuetext={`${amp} times the real moves`} />
          <div className={`stress-stops ${breaks && breaks < 8 ? "is-near" : ""}`} aria-hidden="true">
            <span style={{ left: pos(MIN) }}>as it was</span>
            {breaks && breaks > 2 && (
              <span className="is-break" style={{ left: pos(breaks) }}>
                loan breaks
              </span>
            )}
            <span style={{ left: pos(MAX) }}>20×</span>
          </div>
        </div>
      </div>

      <div className="stress-score">
        <div className="is-fund">
          <span>
            <i aria-hidden="true" />
            {fundName(info)} fund
          </span>
          <strong>{r ? <Num value={nav(r.fund.at(-1)!)} prefix="$" digits={0} /> : <Shimmer w={120} h={44} />}</strong>
          <em className={fundDead ? "down" : ""}>{r ? (fundDead ? "Liquidated" : "Still open") : ""}</em>
        </div>
        <div className="is-loan">
          <span>
            <i aria-hidden="true" />
            Plain {Math.abs(info.target)}× loan
          </span>
          <strong>{r ? <Num value={nav(r.loan.at(-1)!)} prefix="$" digits={0} /> : <Shimmer w={120} h={44} />}</strong>
          <em className={loanDead ? "down" : ""}>{r ? (loanDead ? `Liquidated at ${clock(r.times[r.loan_liquidated!])}` : "Still open") : ""}</em>
        </div>
        <p>
          Both start with $1,000. {info.asset} ends the day {move >= 0 ? "up" : "down"} {Math.abs(move * 100).toFixed(1)}%{amp === 1 ? "" : " in this version"}.
        </p>
      </div>

      {r ? <StressChart r={r} label={fundName(info)} height={big ? 380 : 320} /> : <div className="stress-wait">{tape.error ? <ErrorLine error={tape.error} retry={tape.reload} /> : <Shimmer w="100%" h={big ? 380 : 320} />}</div>}

      <div className="stress-foot">
        <p className="stress-verdict" aria-live="polite">
          {r ? verdict(info, r, amp) : "Reading the price history from Reflector…"}
        </p>
        <AnimatePresence mode="wait" initial={false}>
          <motion.p key={check.state} className={`stress-check is-${check.state}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            {check.state === "same" && r
              ? `The contract returns the same ${r.fund.length} points`
              : check.state === "differs"
                ? "The contract disagrees with this chart"
                : check.state === "error"
                  ? `The contract could not be asked: ${check.text}`
                  : "Asking the contract…"}
          </motion.p>
        </AnimatePresence>
        <details className="stress-how">
          <summary>How this is worked out</summary>
          <p>
            The prices are Reflector's own records for {info.asset}, one every 15 minutes. The slider multiplies each move; at 1× nothing is changed. The fund follows its real rules (band, schedule, ripcord, crank fee, swap fee). The loan has the same leverage and the same liquidation line, and nobody touches it. It assumes someone cranks at each point, and leaves out borrow
            interest and Blend's auction penalty, which would cost the liquidated loan more. The math runs here so the slider is smooth, then the same replay is read from the stress contract <AddrLink id={NET.d.stress} />.
          </p>
        </details>
      </div>
    </section>
  );
}

function StressChart({ r, label, height }: { r: Replay; label: string; height: number }) {
  const [ref, w] = useWidth<HTMLDivElement>(900);
  const [hover, setHover] = useState<number | null>(null);
  const n = r.fund.length;
  const fund = r.fund.map(nav);
  const loan = r.loan.map(nav);
  const pad = { l: 4, r: 64, t: 18, b: 30 };
  const hi = Math.max(1050, ...fund, ...loan) * 1.02;
  const lo = Math.max(0, Math.min(950, ...fund, ...loan) * 0.94);
  const x = (i: number) => pad.l + (i / (n - 1)) * (w - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (height - pad.t - pad.b);
  const line = (vs: number[], to = vs.length - 1) => vs.slice(0, to + 1).map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const loanEnd = r.loan_liquidated ?? n - 1;
  const fundEnd = r.fund_liquidated ?? n - 1;
  const step = [50, 100, 200, 250, 500, 1000, 2000, 5000, 10000, 20000, 50000].find((s) => (hi - lo) / s <= 5) ?? 100000;
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  const times = w < 520 ? [0, Math.floor(n / 2), n - 1] : [0, Math.floor(n / 4), Math.floor(n / 2), Math.floor((3 * n) / 4), n - 1];
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - b.left - pad.l) / (w - pad.l - pad.r)) * (n - 1)))));
  };
  const tagX = hover === null ? 0 : Math.min(w - 190, Math.max(0, x(hover) + 14));
  return (
    <div className="stress-chart" ref={ref}>
      <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} role="img" aria-label={`Value of $1,000 over the day: ${label} ends at ${usd(fund.at(-1)!, 0)}, the loan at ${usd(loan.at(-1)!, 0)}`} onPointerMove={move} onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="stress-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#2e3cf6" stopOpacity="0.18" />
            <stop offset="1" stopColor="#2e3cf6" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} className="grid-line" />
            <text x={w - pad.r + 10} y={y(v) + 5} className="axis-text">
              ${v.toLocaleString("en-US")}
            </text>
          </g>
        ))}
        {times.map((i, k) => (
          <text key={i} x={x(i)} y={height - 6} className="axis-text" textAnchor={k === 0 ? "start" : k === times.length - 1 ? "end" : "middle"}>
            {clock(r.times[i])}
          </text>
        ))}
        {/* one tick per crank */}
        {r.cranks.map((i) => (
          <line key={i} x1={x(i)} x2={x(i)} y1={height - pad.b - 9} y2={height - pad.b} className="crank-tick" />
        ))}
        <path d={`${line(fund, fundEnd)}L${x(fundEnd)},${height - pad.b}L${x(0)},${height - pad.b}Z`} fill="url(#stress-fill)" />
        <path d={line(loan, loanEnd)} className="loan-line" />
        <path d={line(fund, fundEnd)} className="fund-line" />
        {r.loan_liquidated !== undefined && (
          <g className="liq-mark" transform={`translate(${x(loanEnd)} ${y(loan[loanEnd])})`}>
            <circle r="11" />
            <path d="M-4-4 4 4M4-4-4 4" />
            <text x={loanEnd > n * 0.7 ? -18 : 18} y="5" textAnchor={loanEnd > n * 0.7 ? "end" : "start"}>
              Loan liquidated
            </text>
          </g>
        )}
        {hover !== null && (
          <g className="crosshair">
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} />
            <circle cx={x(hover)} cy={y(fund[hover])} r={5} className="dot-fund" />
            {hover <= loanEnd && <circle cx={x(hover)} cy={y(loan[hover])} r={5} className="dot-loan" />}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="stress-tag" style={{ left: tagX }}>
          <b>{clock(r.times[hover])} UTC</b>
          <span className="is-fund">Fund {usd(fund[hover], 0)}</span>
          <span className="is-loan">{hover > loanEnd ? "Loan closed" : `Loan ${usd(loan[hover], 0)}`}</span>
          <span>Leverage {fromUnits(r.leverage[hover]).toFixed(2)}×</span>
        </div>
      )}
    </div>
  );
}
