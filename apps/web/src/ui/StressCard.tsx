/**
 * The stress slider: a day of real prices, with every move multiplied by what the slider says, run through the contract's
 * own rebalance math. The fund is set against an ordinary loan of the same leverage that nobody rebalances.
 *
 * Three days: one that fell, one that spiked and turned back (both picked by a rule, see past-days.ts), and the last hours
 * of the fund's own feed, up to 22. Gold has only the last one; a young feed has it once it has an hour to show.
 *
 * It opens with costs: Blend's interest at today's rates, and what Blend's auction takes when a side breaks. The other
 * way is the stress contract's own replay, which leaves both out, and is compared with it number by number.
 */
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { agrees, fromUnits, isShare, PAST_DAYS, pastTape, replay, StressLens, type FundInfo, type LoanCosts, type Replay } from "@mochlos/sdk";
import { NET, useStressTape, type StressTape } from "../lib/chain";
import { signedPct, usd } from "../lib/format";
import { useWidth } from "../lib/motion";
import { AnimatePresence, Indicator, motion, TapButton, useGroupId } from "../motion/kit";
import { fundName } from "./FundPlate";
import { Num, Shimmer } from "./primitives";
import { ErrorLine } from "./ErrorLine";
import { why } from "../lib/net";

const MIN = 1;
const MAX = 20;
const clock = (t: bigint) => new Date(Number(t) * 1000).toISOString().slice(11, 16);
const nav = (v: bigint) => fromUnits(v);

type Day = "fell" | "spiked" | "today";
const dateOf = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).replace(",", "");

/** The smallest whole multiples at which the loan and the fund are liquidated, if any. */
function breaking(t: StressTape, costs?: LoanCosts): { loan?: number; fund?: number } {
  const out: { loan?: number; fund?: number } = {};
  for (let m = MIN; m <= MAX && (!out.loan || !out.fund); m++) {
    const r = replay(t.setup, t.tape, m * 100, costs);
    if (r.loan_liquidated !== undefined) out.loan ??= m;
    if (r.fund_liquidated !== undefined) out.fund ??= m;
  }
  return out;
}

/** Says which of the two ended with more, the same way round for both. */
function verdict(r: Replay) {
  const gap = Math.round(nav(r.fund.at(-1)!)) - Math.round(nav(r.loan.at(-1)!));
  if (Math.abs(gap) < 1) return "Both end level.";
  return `The ${gap > 0 ? "fund" : "loan"} ends ${usd(Math.abs(gap), 0)} higher.`;
}

/** Dollars and cents while small, dollars when not. */
const bill = (v: bigint) => usd(Math.abs(nav(v)), Math.abs(nav(v)) < 10 ? 2 : 0);

/** What the costs came to on each side. */
function CostLine({ r }: { r: Replay }) {
  const c = r.costs!;
  const side = (name: string, x: { interest: bigint; penalty: bigint }) => `${name} ${bill(x.interest + x.penalty)}`;
  return (
    <>
      Costs: <span className="num">{side("fund", c.fund)}</span>, <span className="num">{side("loan", c.loan)}</span>
    </>
  );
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
        if (!gone) setCheck({ state: agrees(t.setup, t.tape, amp * 100, theirs) ? "same" : "differs" });
      } catch (e) {
        if (!gone) setCheck({ state: "error", text: why(e) });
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
  const past = PAST_DAYS[info.assetId];
  const [day, setDay] = useState<Day>(past ? "fell" : "today");
  const old = past && day !== "today" ? past[day] : undefined;
  const t = useMemo(() => tape.data && (old ? { ...tape.data, tape: pastTape(old) } : tape.data), [tape.data, old]);
  // the feed's own last hours, once there are enough of them to call it a day
  const lived = !tape.data || tape.data.tape.length >= 5;
  const [withCosts, setWithCosts] = useState(true);
  const costs = withCosts ? t?.costs : undefined;
  const group = useGroupId("costs");
  const days = useGroupId("days");
  const breaks = useMemo(() => (t ? breaking(t, costs) : {}), [t, costs]);
  const [picked, setPicked] = useState<number>();
  useEffect(() => setPicked(undefined), [info.key]);
  // it opens on what really happened
  const amp = picked ?? MIN;
  const r = useMemo(() => (t ? replay(t.setup, t.tape, Math.round(amp * 100), costs) : undefined), [t, amp, costs]);
  const check = useContractCheck(info, t, withCosts || old ? undefined : r, amp);
  const move = r ? Number(r.path.at(-1)!) / 1e7 - 1 : 0;
  const loanDead = r?.loan_liquidated !== undefined;
  const fundDead = r?.fund_liquidated !== undefined;
  const pos = (v: number) => `${((v - MIN) / (MAX - MIN)) * 100}%`;
  // where the first side breaks, and the other one if its name fits next to it
  const [first, second] = [{ at: breaks.loan, who: "loan" }, { at: breaks.fund, who: "fund" }].filter((x): x is { at: number; who: string } => !!x.at).sort((a, b) => a.at - b.at);
  const marks = [first, second].filter((x) => x && x.at > 2 && (x === first || first.at <= 2 || (x.at > first.at + 4 && x.at < MAX - 3)));
  const near = marks[0]?.at ?? MAX / 2;
  const far = marks.at(-1)?.at ?? MIN;

  return (
    <section className={`stress ${big ? "is-big" : ""}`} aria-label={`Stress test for ${fundName(info)}`}>
      <div className="stress-ctl">
        {past && (
          <div className="seg stress-days" role="group" aria-label="Which day">
            {([["fell", `Fell: ${dateOf(past.fell.from)}`], ["spiked", "Spiked and turned back"], ["today", "Today, live"]] as const).filter(([v]) => v !== "today" || lived).map(([v, l]) => (
              <TapButton key={v} type="button" aria-pressed={day === v} className={day === v ? "on" : ""} onClick={() => setDay(v)}>
                {day === v && <Indicator group={days} />}
                {l}
              </TapButton>
            ))}
          </div>
        )}
        <label htmlFor={`amp-${info.key}`}>
          Wilder by <b className="num">{amp}×</b>
        </label>
        <div className="stress-range" style={{ "--fill": pos(amp), "--brk": first ? pos(first.at) : "100%" } as React.CSSProperties}>
          <input id={`amp-${info.key}`} type="range" min={MIN} max={MAX} step={0.5} value={amp} disabled={!t} onChange={(e) => setPicked(Number(e.target.value))} aria-valuetext={`${amp} times the real moves`} />
          <div className={`stress-stops ${near < 8 ? "is-near" : ""} ${far > 14 ? "is-far" : ""} ${far > 18 ? "is-end" : ""}`} aria-hidden="true">
            <span style={{ left: pos(MIN) }}>real</span>
            {marks.map((m) => (
              <span key={m.who} className="is-break" style={{ left: pos(m.at) }}>
                {m.who} breaks
              </span>
            ))}
            <span style={{ left: pos(MAX) }}>20×</span>
          </div>
        </div>
      </div>

      <div className="stress-score">
        <div className="is-fund">
          <span>
            <i aria-hidden="true" />
            Fund
          </span>
          <strong>{r ? <Num value={nav(r.fund.at(-1)!)} prefix="$" digits={0} /> : tape.error ? "–" : <Shimmer w={120} h={44} />}</strong>
          <em className={fundDead ? "down" : ""}>{r ? (fundDead ? "Liquidated" : "Open") : ""}</em>
        </div>
        <div className="is-loan">
          <span>
            <i aria-hidden="true" />
            Loan
          </span>
          <strong>{r ? <Num value={nav(r.loan.at(-1)!)} prefix="$" digits={0} /> : tape.error ? "–" : <Shimmer w={120} h={44} />}</strong>
          <em className={loanDead ? "down" : ""}>{r ? (loanDead ? `Liquidated at ${clock(r.times[r.loan_liquidated!])}` : "Open") : ""}</em>
        </div>
        <p>
          <span className="num">$1,000</span> each. {info.asset}{" "}
          <span className="num">{signedPct(move, 1)}</span>
          <br />
          {old ? `${isShare(info.assetId) ? `${info.assetId}x on Gate` : "Coinbase"}, ${dateOf(old.from)}` : isShare(info.assetId) ? "Our stock feed" : "Reflector"}
        </p>
      </div>

      {r ? <StressChart r={r} label={fundName(info)} height={big ? 380 : 320} /> : <div className="stress-wait">{tape.error ? <ErrorLine error={tape.error} retry={tape.reload} /> : <Shimmer w="100%" h={big ? 380 : 320} />}</div>}

      <div className="stress-foot">
        <p className="stress-verdict" aria-live="polite">
          {r ? verdict(r) : "Reading prices…"}
        </p>
        <div className="seg stress-seg" role="group" aria-label="Interest and liquidation costs">
          {([[true, "With costs"], [false, "Without"]] as const).map(([v, l]) => (
            <TapButton key={l} type="button" aria-pressed={withCosts === v} className={withCosts === v ? "on" : ""} onClick={() => setWithCosts(v)}>
              {withCosts === v && <Indicator group={group} />}
              {l}
            </TapButton>
          ))}
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.p key={withCosts ? "costs" : old ? "old" : check.state} className={`stress-check is-${withCosts ? "costs" : old ? "old" : check.state}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            {withCosts
              ? r && <CostLine r={r} />
              : old
                ? "The contract only keeps today"
                : check.state === "same" && r
                  ? "The contract agrees"
                  : check.state === "differs"
                    ? "The contract disagrees"
                    : check.state === "error"
                      ? `Contract not reached: ${check.text}`
                      : "Asking the contract…"}
          </motion.p>
        </AnimatePresence>
        <Link to="/docs#stress" className="text-link">
          The math
        </Link>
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
  // the contract's replay stops a side that breaks; with costs it goes on with what the auction left
  const loanEnd = (r.costs ? undefined : r.loan_liquidated) ?? n - 1;
  const fundEnd = (r.costs ? undefined : r.fund_liquidated) ?? n - 1;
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
            <stop offset="0" style={{ stopColor: "var(--accent)" }} stopOpacity="0.2" />
            <stop offset="1" style={{ stopColor: "var(--accent)" }} stopOpacity="0" />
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
          <g className="liq-mark" transform={`translate(${x(r.loan_liquidated)} ${y(loan[r.loan_liquidated])})`}>
            <circle r="11" />
            <path d="M-4-4 4 4M4-4-4 4" />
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
