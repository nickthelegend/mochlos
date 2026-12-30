/** The order: which way, how much of your own, and how far you pull the lever. */
import { useState, type ReactNode } from "react";
import { assetInfo, Trade, xlm, type TradeOrder } from "@mochlos/sdk";
import { NET } from "../lib/chain";
import { useCost } from "../lib/cost";
import { mostStake, type Acts, type Desk } from "../lib/desk";
import { num, px, usd } from "../lib/format";
import { useSize } from "../lib/motion";
import { TRADE_ID, type Quote } from "../lib/ticks";
import { liquidationWords, coverStake, MIN_LEV, SLIP, toPrice, toUsdc, worse, wrongPrices, type Market, type Plan } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { TapButton } from "../motion/kit";
import { IconChevron } from "./icons";
import { Lever, STAND } from "./Lever";
import { PriceBox } from "./PriceBox";
import { Btn, Segmented, Shimmer } from "./primitives";
import { money } from "./Readings";

export interface Draft {
  long: boolean;
  stake: string;
  lev: number;
  limit: string;
  take: string;
  stop: string;
  /** Shares held somewhere else, in dollars, and the lever of the short against them. */
  cover: boolean;
  shares: string;
  coverLev: number;
}
export const EMPTY: Draft = { long: true, stake: "100", lev: 20, limit: "", take: "", stop: "", cover: false, shares: "1000", coverLev: 2 };
/** The order a draft stands for: covering is a short as large as the shares. */
export const orderOf = (d: Draft, max: number): Draft => {
  const lev = Math.max(MIN_LEV, Math.min(d.cover ? d.coverLev : d.lev, max));
  return d.cover ? { ...d, long: false, lev, stake: String(coverStake(Number(d.shares) || 0, lev)), limit: "", take: "", stop: "" } : { ...d, lev };
};

export function Direction({ draft, set }: { draft: Draft; set: (d: Partial<Draft>) => void }) {
  return (
    <Segmented
      label="Direction"
      value={draft.cover ? "cover" : draft.long ? "long" : "short"}
      onChange={(v) => set({ cover: v === "cover", ...(v !== "cover" && { long: v === "long", limit: "", take: "", stop: "" }) })}
      options={[
        { value: "long", label: "Long" },
        { value: "short", label: "Short" },
        { value: "cover", label: "Cover" },
      ]}
    />
  );
}

export function AmountBox({ id, value, set }: { id: string; value: string; set: (v: string) => void }) {
  return (
    <span className="tt-amt">
      <i aria-hidden="true">$</i>
      <input id={id} className="num" inputMode="decimal" autoComplete="off" value={value} size={Math.max(1, value.length)} onChange={(e) => /^\d{0,6}(\.\d{0,2})?$/.test(e.target.value) && set(e.target.value)} />
    </span>
  );
}

/** `draft` is what `orderOf` made of the inputs, `p` its plan at the price of now. */
export function TradeTicket({ market, quote, draft, p, set, desk, usdc, acts, explain, sent, phone = false }: { phone?: boolean; market: Market; quote: Quote; draft: Draft; p: Plan; set: (d: Partial<Draft>) => void; desk?: Desk; usdc?: number; acts: Acts; explain: () => void; sent: (id: bigint) => void }) {
  const a = assetInfo(market.id);
  const stake = Number(draft.stake) || 0;
  const { lev } = draft;
  const limit = Number(draft.limit) || 0;
  const price = limit || quote.price ? px(p.quote.entry) : undefined;
  const [more, setMore] = useState(!!(draft.limit || draft.take || draft.stop));
  const extra = quote.said && worse(market, stake, lev, draft.long, quote.said);
  /** What fits right now: into the pool on this side, and out of this wallet. */
  const fits = desk && Math.floor(Math.min(mostStake(desk, market.id, draft.long, lev), usdc !== undefined && usdc >= 1 ? usdc : Infinity));
  const wrong = wrongPrices({ long: draft.long, take: Number(draft.take) || 0, stop: Number(draft.stop) || 0, price, liq: p.liq });
  return (
    <div className="tt">
      <Direction draft={draft} set={set} />
      <div className="tt-stake">
        <span className="tt-stake-l">
          <label htmlFor="tt-stake">Stake</label>
          {!!fits && (
            <TapButton type="button" className="tt-max num" onClick={() => set({ stake: String(fits) })}>
              max {money(fits)}
            </TapButton>
          )}
        </span>
        <AmountBox id="tt-stake" value={draft.stake} set={(v) => set({ stake: v })} />
      </div>
      <LeverStage lev={lev} max={market.max} stake={stake} size={p.size} label={a.label} set={(v) => set({ lev: v })} over={phone ? STAKE_ROW : 0} />
      <dl className="tt-rows">
        <div className="is-line">
          <dt>Liquidated at</dt>
          <dd className="num">{p.liq > 0 ? <span className="is-liq">{usd(p.liq)}</span> : quote.error ? "–" : <Shimmer w={70} h={16} />}</dd>
        </div>
        <div className="is-win">
          <dt>Maximum win</dt>
          <dd className="num">{money(p.maxWin)}</dd>
        </div>
        <div>
          <dt>Fees</dt>
          <dd className="num">
            {usd(p.fee)} in, {usd(p.fee)} out
          </dd>
        </div>
        <div className="is-hour">
          <dt>Hourly</dt>
          <dd className="num">{usd(p.hour, p.hour && p.hour < 0.01 ? 4 : 2)}</dd>
        </div>
        {/* one row, whatever the cause: the sum has both in it */}
        {!!extra && (extra.pair > 0 || extra.spread > 0) && (
          <div className="is-worse">
            <dt>{extra.pair ? "Price gap" : `Opens ${market.spreadBps / 100}% worse`}</dt>
            <dd className="num">
              ≈{cent(extra.pair + extra.spread)} to open and close
            </dd>
          </div>
        )}
      </dl>
      <details className="tt-more" open={more} onToggle={(e) => {
        setMore(e.currentTarget.open);
        // on a small phone the boxes and the button under them need the sheet's lower end
        if (e.currentTarget.open && phone) e.currentTarget.closest(".trade-side")?.scrollTo({ top: 1e4 });
      }}>
        <summary>
          Limit, take profit, stop loss <IconChevron size={18} />
        </summary>
        <div className="pboxes">
          <PriceBox id="tt-limit" label="Limit" value={draft.limit} set={(v) => set({ limit: v })} />
          <PriceBox id="tt-take" label="Take profit" value={draft.take} set={(v) => set({ take: v })} bad={!!wrong && wrong.startsWith("Take")} />
          <PriceBox id="tt-stop" label="Stop loss" value={draft.stop} set={(v) => set({ stop: v })} bad={!!wrong && !wrong.startsWith("Take")} />
        </div>
        {wrong && (
          <p className="tt-why is-bad" role="alert">
            {wrong}
          </p>
        )}
      </details>
      {p.marketable && price && <p className="tt-why" role="status">May fill immediately near {usd(price)}.</p>}
      <Act market={market} quote={quote} draft={draft} wrong={wrong} said={more} desk={desk} usdc={usdc} acts={acts} set={set} sent={sent} />
      {/* on the phone the red strip right above says it */}
      <p className="tt-risk">
        {!phone && (
          <>
            {liquidationWords(p, draft.long)}
          </>
        )}
        <button type="button" onClick={explain} aria-label={`What ${lev} times means`}>
          ?
        </button>
      </p>
    </div>
  );
}

const cent = (v: number) => (v < 0.005 ? "$0.01" : usd(v));

/** The button, and the one line under it: why it is off, what went wrong, or what the network asks for it. */
export function Act({ market, quote, draft, wrong, said, desk, usdc, acts, set, sent }: { market: Market; quote: Quote; draft: Draft; wrong?: string; /** The reason stands under the prices already. */ said: boolean; desk?: Desk; usdc?: number; acts: Acts; set: (d: Partial<Draft>) => void; sent: (id: bigint) => void }) {
  const w = useWallet();
  const a = assetInfo(market.id);
  const { lev } = draft;
  const stake = Number(draft.stake) || 0;
  const limit = Number(draft.limit) || 0;
  const most = desk ? mostStake(desk, market.id, draft.long, lev) : Infinity;
  const full = stake > most;
  const name = draft.cover ? `Cover ${money(Number(draft.shares) || 0)} of ${a.label}` : `${draft.long ? "Long" : "Short"} ${a.label} ${lev}×`;
  const order: TradeOrder = {
    ticker: market.id,
    long: draft.long,
    stake: toUsdc(stake),
    leverage: lev * 100,
    limit: limit ? toPrice(limit) : quote.price ? toPrice(quote.price * (draft.long ? 1 + SLIP : 1 - SLIP)) : 0n,
    rest: !!limit,
    take: toPrice(Number(draft.take) || 0),
    stop: toPrice(Number(draft.stop) || 0),
  };
  const ready = !!TRADE_ID && !!w.signer && !w.wrongNetwork && !!desk && !desk.pool.stopped && market.max >= MIN_LEV && !!quote.price && !wrong && stake >= 1 && usdc !== undefined && stake <= usdc && !full;
  // what it costs doesn't depend on the numbers in it
  const cost = useCost(ready ? `trade:${w.address}:${market.id}:${!!limit}` : null, async () => (await Trade.connect(NET, w.signer)).openCost(w.address!, order));
  const err = acts.error?.key === "open" ? acts.error.text : undefined;

  const off = (why?: ReactNode, text: ReactNode = name) => (
    <div className="tt-act">
      <Btn size="lg" full disabled>
        {text}
      </Btn>
      {why && <span className="tt-why">{why}</span>}
    </div>
  );
  const on = (text: ReactNode, go: () => void, under?: ReactNode, bad = false) => (
    <div className="tt-act">
      <Btn size="lg" full onClick={go}>
        {text}
      </Btn>
      {under && (
        <span className={`tt-why ${bad ? "is-bad" : ""}`} role={bad ? "alert" : undefined}>
          {under}
        </span>
      )}
    </div>
  );
  const use = (v: number) => (
    <TapButton type="button" className="link-btn" onClick={() => set(draft.cover ? { shares: String(Math.floor(v * lev)) } : { stake: String(v) })}>
      Use it
    </TapButton>
  );

  if (!TRADE_ID) return off("Trading isn't open yet");
  if (market.max < MIN_LEV) return off(`No new ${a.label} positions for now`);
  if (desk?.pool.stopped) return off("No new positions for now");
  if (!w.address)
    return w.connecting
      ? off("Getting your test money…")
      : on(
          "Connect wallet",
          () => w.openPanel(true),
          <TapButton type="button" className="link-btn" onClick={() => void w.startBurner()}>
            Or use a test wallet
          </TapButton>,
        );
  if (w.wrongNetwork) return off(`Switch ${w.name} to Testnet`);
  if (acts.busy === "open") return off(w.toppingUp ? "Getting more test XLM…" : w.isBurner ? "Sending…" : "Sign it in your wallet");
  if (w.connecting) return off("Getting your test money…");
  if (usdc !== undefined && usdc < 1) return on("Get test USDC", () => void w.getUsdc());
  if (!quote.price) return off("No price right now");
  if (stake < 1) return off("The smallest stake is $1");
  if (usdc !== undefined && stake > usdc) return off(<>You have {usd(Math.floor(usdc * 100) / 100)} {use(Math.floor(usdc * 100) / 100)}</>);
  if (wrong) return off(said ? undefined : wrong);
  if (full) {
    if (most >= 1) return off(<>The pool takes ${num(most, 0)} at {lev}× now {use(most)}</>);
    const other = !draft.cover && !!desk && mostStake(desk, market.id, !draft.long, lev) >= 1;
    if (!other) return off(`${a.label} is full right now.`);
    return off(
      <>
        {a.label} is full on the {draft.long ? "long" : "short"} side.{" "}
        <TapButton type="button" className="link-btn" onClick={() => set({ long: !draft.long, limit: "", take: "", stop: "" })}>
          {draft.long ? "Short" : "Long"} is open
        </TapButton>
        .
      </>,
    );
  }
  if (cost.error) return off(cost.error);
  if (cost.busy || !cost.cost) return off("Checking the network fee…");
  return on(
    limit ? `${name} · limit ${usd(limit)}` : name,
    () =>
      void acts
        .run("open", (t, me) => t.open(me, order))
        .then((r) => {
          if (!r) return;
          set({ limit: "", take: "", stop: "" });
          sent(r.result);
        }),
    err ?? `Network fee about ${xlm(cost.cost.fee)} XLM`,
    !!err,
  );
}

/** The left half of the stake's row is empty on the phone, and the arm may rise into it. */
const STAKE_ROW = 44;

/** The lever fills whatever room the ticket has left. Without `set` it only shows what was ordered. */
export function LeverStage({ lev, max, stake, size, label, set, angle, over = 0 }: { /** Free height above it, on the arm's side. */ over?: number; lev: number; max: number; stake: number; size: number; label: string; set?: (v: number) => void; angle?: number }) {
  const [ref, box] = useSize<HTMLDivElement>();
  const { w } = box;
  // buttons stand right under a lever that only shows something
  const h = box.h - (set ? 0 : Math.min(14, box.h));
  const bare = !set && h < 210;
  // where there is little height, what it is worth stands under the beam instead of on the tower
  const flat = h < 180 && !!set;
  // hardly any, because the chart needs it more: the arm hangs low, and both numbers stand under it
  const squat = flat && h < 140;
  const s = Math.min(0.235, w / 1560, h / (flat ? 800 : 940));
  const short = 400 * s;
  const right = short + 150 * s;
  const long = w - right - 146 * s - 44;
  const knob = Math.max(44, 230 * s);
  const cord = squat ? 30 : knob / 2 + 40 * s + 8;
  const y = h - Math.max(knob / 2 + cord + (squat ? 2 : 8) + long * 0.07, h * 0.33);
  // its tray never leaves the room there is
  const up = Math.min(29, (Math.asin(Math.max(0.1, Math.min(1, (y + over - 90 * s - 6) / long))) * 180) / Math.PI);
  // not drawn before its room is known: it would jump
  if (!h || (!set && h < 120)) return <div className="tt-lever" ref={ref} />;
  // under the beam, between the knob with its ring and the stand
  const stand = ((h - y) * STAND.x) / (STAND.foot - STAND.y);
  const worth = money(size);
  const room = long - knob / 2 - stand - 22 - (squat ? 66 : 0);
  return (
    <div className="tt-lever" ref={ref}>
      {set && !squat && <output className="tt-lev num" style={{ right: right - short + 131 * s + 12, bottom: h - y + 172 * s, fontSize: flat ? 38 : Math.max(44, Math.min(68, h * 0.26)) }}>
        {lev}
        <i>×</i>
      </output>}
      {flat && (
        <p className={`tt-size ${squat ? "is-row" : ""}`} style={{ right: right + stand + 8 }}>
          {squat ? (
            <output className="tt-x num">
              {lev}
              <i>×</i>
            </output>
          ) : (
            room > 70 && "Position"
          )}
          <b className="num" style={{ fontSize: Math.min(squat ? 18 : 20, room / (worth.length * 0.61)) }}>
            {worth}
          </b>
        </p>
      )}
      <Lever
        value={lev}
        min={MIN_LEV}
        max={max}
        onChange={set}
        width={w}
        height={h}
        scale={s}
        x={w - right}
        y={y}
        long={long}
        short={short}
        tilt={[up, -4]}
        angle={angle && bare ? angle * 0.7 : angle}
        cord={cord}
        knob={knob}
        per={flat ? 2 : 1}
        tower={y - 64 * s - (flat || bare ? 6 : 46)}
        held={flat || bare ? undefined : <b className="num">{worth}</b>}
        say={`${lev} times, ${money(size)} of ${label} for ${money(stake)}`}
      />
    </div>
  );
}
