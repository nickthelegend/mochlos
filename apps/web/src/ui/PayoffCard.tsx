/** Component 4: capped-note payoff with a welded countdown strip and an expected-price slider. */
import { useState, type ReactNode } from "react";
import { payoutAt } from "@mochlos/sdk";
import { countdown, n7, priceStr, px, usd } from "../lib/format";
import { useNow, useWidth } from "../lib/motion";
import { StateCard } from "./StateCard";

export interface PayoffTerms {
  up: boolean;
  leverage: bigint;
  cap_bps: number;
  notional: bigint;
  /** 14-decimal oracle price */
  strike: bigint;
  premium: bigint;
  max_payout: bigint;
  expiry: bigint;
}

const PS = 100_000_000_000_000; // 1e14

export function PayoffCard({
  terms,
  title,
  feed,
  spot,
  status = "quote",
  settled,
  loading,
  error,
  setup,
  empty,
  footnote,
}: {
  terms?: PayoffTerms;
  title: ReactNode;
  feed: string;
  spot?: number;
  status?: "quote" | "held";
  settled?: { price: number; payout: number };
  loading?: boolean;
  error?: string;
  setup?: string;
  empty?: ReactNode;
  footnote?: ReactNode;
}) {
  const now = useNow(1000);
  const [ref, w] = useWidth<HTMLDivElement>();
  const [expected, setExpected] = useState<number | null>(null);
  const h = w < 500 ? 220 : 300;

  if (setup)
    return (
      <section className="card payoff is-setup" aria-label="Payoff">
        <div className="weld weld-setup">{setup}</div>
        <div className="payoff-head">
          <img className="art-fit" src="/art/more/stock-index.webp" alt="" width={56} height={56} decoding="async" />
          <h3>{title}</h3>
        </div>
        <StateCard kind="setup" title="No live price for this market">
          Stock and index notes need a Pyth Pro key, verified on chain by the Pyth Lazer verifier. Until then nothing is quoted or sold here, and no price is estimated.
        </StateCard>
      </section>
    );

  if (!terms) {
    return (
      <section className="card payoff" aria-label="Payoff" aria-busy={loading}>
        <div className="weld">{error ? "Can't price this note" : loading ? "Reading terms…" : feed}</div>
        <div className="payoff-head">
          <img src="/art/cap.webp" alt="" width={56} height={56} />
          <h3>{title}</h3>
        </div>
        {error ? (
          <StateCard kind="error" title="Can't price this note">
            {error}
          </StateCard>
        ) : loading ? (
          <div className="payoff-plot drafting" style={{ height: h }}>
            <span className="g-wait">Reading terms…</span>
          </div>
        ) : (
          empty ?? <StateCard kind="empty" title="No notes open right now">Writers keep USDC in the vault; buyers open notes from a market page.</StateCard>
        )}
      </section>
    );
  }

  const strike = px(terms.strike);
  const premium = n7(terms.premium);
  const maxPayout = n7(terms.max_payout);
  const exposure = (n7(terms.notional) * Number(terms.leverage)) / 1e7;
  const cap = terms.cap_bps / 10_000;
  const range = Math.max(cap * 1.6, 0.02);
  const lo = strike * (1 - range);
  const hi = strike * (1 + range);
  const pnl = (p: number) => n7(payoutAt(terms, BigInt(Math.round(p * PS)))) - premium;
  const be = premium <= maxPayout && exposure > 0 ? strike * (terms.up ? 1 + premium / exposure : 1 - premium / exposure) : null;
  const yMin = -premium * 1.35 - 0.0001;
  const yMax = Math.max(maxPayout - premium, premium * 0.3) * 1.15 + 0.0001;
  const pad = { l: 12, r: 12, t: 18, b: 30 };
  const X = (p: number) => pad.l + ((p - lo) / (hi - lo)) * (w - pad.l - pad.r);
  const Y = (v: number) => pad.t + (1 - (v - yMin) / (yMax - yMin)) * (h - pad.t - pad.b);
  const N = 80;
  const pts = Array.from({ length: N + 1 }, (_, i) => lo + ((hi - lo) * i) / N);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${X(p).toFixed(1)},${Y(pnl(p)).toFixed(1)}`).join(" ");
  const exp = expected ?? (spot && spot > lo && spot < hi ? spot : strike);
  const expPnl = pnl(exp);
  const expiry = Number(terms.expiry);
  const expired = expiry * 1000 <= now;
  const strip = settled
    ? `Settled at ${priceStr(settled.price)} · paid ${settled.payout.toFixed(4)} USDC`
    : expired
      ? `Expired · waiting for anyone to settle from ${feed}`
      : `Settles in ${countdown(expiry, now)} · ${feed} · strike ${priceStr(strike)}`;
  const dir = terms.up ? "up" : "down";
  const lev = Number(terms.leverage) / 1e7;

  return (
    <section className="card payoff" aria-label="Payoff">
      <div className={`weld ${expired || settled ? "weld-sand" : ""}`}>{strip}</div>
      <div className="payoff-head">
        <img src="/art/cap.webp" alt="" width={56} height={56} />
        <div>
          <h3>{title}</h3>
          <p className="muted">{status === "held" ? "Your note, as written on chain" : "Live quote written by the notes contract"}</p>
        </div>
      </div>
      <div className="payoff-plot drafting" ref={ref}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Profit and loss at expiry from ${priceStr(lo)} to ${priceStr(hi)}; most you can lose is ${premium.toFixed(4)} USDC`}>
          <line className="pz-zero" x1={pad.l} x2={w - pad.r} y1={Y(0)} y2={Y(0)} />
          <line className="pz-loss" x1={pad.l} x2={w - pad.r} y1={Y(-premium)} y2={Y(-premium)} />
          <text className="pz-text down" x={w - pad.r} y={Y(-premium) + 16} textAnchor="end">
            max loss −{premium.toFixed(4)} USDC
          </text>
          <text className="pz-text" x={terms.up ? w - pad.r : pad.l} y={Y(maxPayout - premium) - 8} textAnchor={terms.up ? "end" : "start"}>
            cap +{(maxPayout - premium).toFixed(4)} USDC
          </text>
          {be !== null && be > lo && be < hi && (
            <g>
              <line className="pz-be" x1={X(be)} x2={X(be)} y1={pad.t} y2={h - pad.b} />
              <text className="pz-text" x={X(be) + (terms.up ? -6 : 6)} y={pad.t + (w < 480 ? 28 : 10)} textAnchor={terms.up ? "end" : "start"}>
                break-even {priceStr(be)}
              </text>
            </g>
          )}
          <path className="pz-curve" d={path} pathLength={1} />
          <line className="pz-exp" x1={X(exp)} x2={X(exp)} y1={Y(expPnl)} y2={h - pad.b} />
          <circle className="pz-dot" cx={X(exp)} cy={Y(expPnl)} r={5} />
          {spot !== undefined && spot > lo && spot < hi && <circle className="marker" cx={X(spot)} cy={Y(pnl(spot))} r={6} />}
          <text className="axis-text" x={pad.l} y={h - 8}>
            {priceStr(lo)}
          </text>
          <text className="axis-text" x={X(strike)} y={h - 8} textAnchor="middle">
            strike {priceStr(strike)}
          </text>
          <text className="axis-text" x={w - pad.r} y={h - 8} textAnchor="end">
            {priceStr(hi)}
          </text>
        </svg>
        <span className="pz-tag" style={{ left: Math.min(w - 170, Math.max(4, X(exp) - 80)), top: Math.max(0, Y(expPnl) - 44) }}>
          {expPnl >= 0 ? "+" : "−"}
          {Math.abs(expPnl).toFixed(4)} USDC at {priceStr(exp)}
        </span>
      </div>
      {!settled && (
        <label className="pz-slider">
          <span>Expected price at expiry</span>
          <input type="range" min={lo} max={hi} step={(hi - lo) / 400} value={exp} onChange={(e) => setExpected(Number(e.target.value))} aria-valuetext={`${priceStr(exp)}, result ${expPnl.toFixed(4)} USDC`} />
        </label>
      )}
      <dl className="rows">
        <div>
          <dt>Premium (you pay)</dt>
          <dd className="mono">{premium.toFixed(4)} USDC</dd>
        </div>
        <div>
          <dt>Max payout (locked in the vault)</dt>
          <dd className="mono">{maxPayout.toFixed(4)} USDC</dd>
        </div>
        <div>
          <dt>Break-even at expiry</dt>
          <dd className="mono">{be !== null ? priceStr(be) : "not reachable"}</dd>
        </div>
        <div>
          <dt>Most you can lose</dt>
          <dd className="mono down">{premium.toFixed(4)} USDC</dd>
        </div>
      </dl>
      <p className="plain">
        If the price at expiry is {dir === "up" ? "above" : "below"} {priceStr(strike)}, you get {lev.toFixed(0)}× the move on {n7(terms.notional).toFixed(0)} USDC, up to a {(cap * 100).toFixed(0)}% move ({usd(maxPayout)}). Otherwise the note pays nothing and you lose the premium. There is no margin and nothing to liquidate.
      </p>
      {footnote && <p className="footnote">{footnote}</p>}
    </section>
  );
}
