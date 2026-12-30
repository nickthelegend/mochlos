/** Shares held somewhere else and one short against them: what is left of a fall, and of a rise, before anything is pressed. */
import year from "../lib/cover-year.json";
import { assetInfo } from "@mochlos/sdk";
import type { Acts, Desk } from "../lib/desk";
import { signedPct, signedUsd, usd } from "../lib/format";
import type { Quote } from "../lib/ticks";
import { covered, type Market, type Plan } from "../lib/trade";
import { Act, AmountBox, Direction, LeverStage, type Draft } from "./TradeTicket";
import { Shimmer } from "./primitives";

const MOVES = [-0.1, -0.05, 0.1];

/** `draft` is the order itself: the short, with its stake worked out (`orderOf`). `p` is its plan. */
export function CoverTicket({ market, quote, draft, p, set, desk, usdc, acts, explain, sent, phone = false }: { market: Market; quote: Quote; draft: Draft; p: Plan; set: (d: Partial<Draft>) => void; desk?: Desk; usdc?: number; acts: Acts; explain: () => void; sent: (id: bigint) => void; phone?: boolean }) {
  const a = assetInfo(market.id);
  const shares = Number(draft.shares) || 0, stake = Number(draft.stake);
  const rows = quote.said && shares > 0 ? MOVES.map((move) => ({ move, ...covered(market, shares, draft.lev, quote.said!, move) })) : undefined;
  return (
    <div className="tt is-cover">
      <Direction draft={draft} set={set} />
      <div className="tt-stake">
        <label htmlFor="tt-shares">{a.label} I hold</label>
        <AmountBox id="tt-shares" value={draft.shares} set={(v) => set({ shares: v })} />
      </div>
      <LeverStage lev={draft.lev} max={market.max} stake={stake} size={p.size} label={a.label} set={(v) => set({ coverLev: v })} over={phone ? 44 : 0} />
      <table className="tt-moves">
        <thead>
          <tr>
            <th scope="col">After a day</th>
            <th scope="col">Shares</th>
            <th scope="col">Cover</th>
            <th scope="col">Both</th>
          </tr>
        </thead>
        <tbody>
          {MOVES.map((move, i) => {
            const r = rows?.[i];
            return (
              <tr key={move}>
                <th scope="row" className="num">
                  {signedPct(move, 0)}
                </th>
                {r ? (
                  <>
                    <td className={`num ${r.shares < 0 ? "down" : "up"}`}>{signedUsd(r.shares)}</td>
                    <td className={`num ${r.cover < 0 ? "down" : "up"}`}>{signedUsd(r.cover)}</td>
                    <td className="num is-both">{signedUsd(r.both)}</td>
                  </>
                ) : (
                  <td colSpan={3}>{quote.error ? "–" : shares > 0 && <Shimmer w="100%" h={14} />}</td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <dl className="tt-rows">
        <div className="is-line">
          <dt>Stake</dt>
          <dd className="num">{usd(stake)}</dd>
        </div>
        <div className="is-win">
          <dt>Maximum loss</dt>
          <dd className="num">{usd(stake)}</dd>
        </div>
      </dl>
      <p className="tt-both">
        <span>Cover gives up gains.</span>
        <span>
          Liquidated at <b className="num">{p.liq > 0 ? usd(p.liq) : "…"}</b>.
        </span>
      </p>
      <Act market={market} quote={quote} draft={draft} said={false} desk={desk} usdc={usdc} acts={acts} set={set} sent={sent} />
      <PastLoss ticker={market.id} lev={draft.lev} />
      <p className="tt-risk">
        <button type="button" onClick={explain} aria-label={`What ${draft.lev} times means`}>
          ?
        </button>
      </p>
    </div>
  );
}

/** The same year at the leverage chosen above, or at the next one we measured (docs/COVER.md). */
function PastLoss({ ticker, lev }: { ticker: string; lev: number }) {
  const sample = year.data[ticker as keyof typeof year.data];
  if (!sample) return null;
  const [level, both] = Object.entries(sample.levels).find(([l]) => Number(l) >= lev) ?? Object.entries(sample.levels).at(-1)!;
  const { held } = sample;
  const bar = (label: string, loss: number) => (
    <div>
      {label}
      <i aria-hidden="true">
        <i style={{ transform: `scaleX(${loss / Math.max(held.loss, both.loss)})` }} />
      </i>
      <b className="num">{signedUsd(-loss)}</b>
    </div>
  );
  return (
    <figure className="tt-past">
      <figcaption>
        Worst 30 days, {usd(year.shares, 0)} at {level}×<span>Past, not a promise</span>
      </figcaption>
      {bar("Alone", held.loss)}
      {bar("Covered", both.loss)}
      {both.ended > 0 && (
        <p>
          Ended early {both.ended} of {year.days} times.
        </p>
      )}
    </figure>
  );
}
