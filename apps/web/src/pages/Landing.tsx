import { useState } from "react";
import { Link } from "react-router-dom";
import { BLOCKED_REASON, NOTE_MARKETS } from "@mochlos/sdk";
import { FUNDS, borrowReserve, liquidationLeverage, useFunds, useNotesBook, usePool, type FundView } from "../lib/chain";
import { DEPLOY_LOG, KEEPER_LOG, mergeLogs, useChainEvents } from "../lib/events";
import { compactUsd, lev, n7, num, pct, priceStr, px } from "../lib/format";
import { Reveal, useInView } from "../lib/motion";
import { STANDARD, standardTerms, useQuote } from "../lib/quotes";
import { BandGauge, stateLabel } from "../ui/BandGauge";
import { FUND_META, FundGlyph, FundPlate, NotePlate, fundName, fundPath } from "../ui/FundPlate";
import { HorizonHero } from "../ui/HorizonHero";
import { IconArrow, IconChevron } from "../ui/icons";
import { CrankBar, KeeperLog } from "../ui/KeeperLog";
import { PayoffCard } from "../ui/PayoffCard";
import { Btn, SectionHead, Segmented, Shimmer, Stamp } from "../ui/primitives";
import { SolvencyMeter } from "../ui/SolvencyMeter";
import { SpecSheet, deploymentGroups } from "../ui/SpecSheet";
import { StateRow } from "../ui/StateCard";

export function Landing() {
  const funds = useFunds();
  const pool = usePool();
  const book = useNotesBook();
  const events = useChainEvents();
  const xq = useQuote(standardTerms("XLM"));
  const gq = useQuote(standardTerms("GOLD"));
  const x3 = funds.data?.find((f) => f.info.key === "XLM3L");
  const rows = mergeLogs(events.data, [...KEEPER_LOG, ...DEPLOY_LOG]);

  return (
    <>
      <HorizonHero fund={x3} vault={book.data?.vault} rpcError={!!funds.error} />
      <FactStrip />
      <LiveBoard funds={funds.data} pool={pool.data} xq={xq} gq={gq} error={funds.error} />
      <ProblemBand />
      <TwoWays funds={funds.data} pool={pool.data} premium={xq.data ? n7(xq.data.premium) : undefined} maxPayout={xq.data ? n7(xq.data.max_payout) : undefined} />
      <Controller fund={x3} liq={x3 ? liquidationLeverage(x3.info, pool.data) : undefined} funds={funds.data} />
      <section className="band paper" aria-labelledby="notes-title">
        <span className="crop c-tl" />
        <span className="crop c-tr" />
        <span className="crop c-bl" />
        <span className="crop c-br" />
        <div className="wrap">
          <SectionHead id="notes-title" eyebrow="04 — Capped notes" title="Every max payout is in the vault before you click." lede="A note pays a multiple of the move up to a cap. The writer vault locks the whole max payout when you buy, so the most you can lose is the premium and there is nothing to liquidate." />
          <div className="notes-split">
            <Reveal>
              <PayoffCard
                title={`XLM up to +${STANDARD.cap}% in 1 day at ${STANDARD.lev}×`}
                feed="Reflector external · XLM"
                terms={xq.data ? { ...xq.data, strike: xq.data.spot } : undefined}
                spot={xq.data ? px(xq.data.spot) : undefined}
                loading={xq.loading}
                error={xq.error?.message}
                footnote="Live quote from the notes contract for 100 USDC notional. Buying it is one transaction on the XLM market page."
              />
            </Reveal>
            <Reveal className="card vault-card" delay={120}>
              <h3 className="card-title">Writer vault, live</h3>
              <SolvencyMeter vault={book.data?.vault} error={book.error} retry={book.reload} compact />
              <Btn to="/vault" variant="ghost">
                Open the vault <IconArrow size={18} />
              </Btn>
            </Reveal>
          </div>
        </div>
      </section>
      <Compare />
      <section className="band" aria-labelledby="testnet-title">
        <div className="wrap">
          <SectionHead id="testnet-title" eyebrow="06 — On testnet now" title="Every contract, with a link." lede="Our own Blend v2 instance (deployed from Blend's unmodified wasm), the Reflector adapter, three funds, the swap desk and the notes contract. The lenders, desk inventory and vault LPs are the Mochlos team plus anyone who joins." />
          <Reveal>
            <SpecSheet groups={deploymentGroups()} title="Contracts" rev="DEC 2026" />
          </Reveal>
          <Reveal className="mini-log">
            <div className="mini-log-head">
              <h3 className="card-title">Last on chain</h3>
              <Link to="/keeper" className="text-link">
                Full keeper log <IconArrow size={16} />
              </Link>
            </div>
            <KeeperLog rows={rows} loading={events.loading} error={events.error} retry={events.reload} limit={5} compact />
          </Reveal>
        </div>
      </section>
      <Faq marginBps={book.data?.config.margin_bps} />
      <section className="closing" aria-labelledby="closing-title">
        <div className="wrap closing-in">
          <img src="/art/3x.webp" alt="" width={220} height={220} className="float" loading="lazy" />
          <div>
            <h2 id="closing-title">Pick a lever.</h2>
            <p className="lede">Connect Freighter or make a testnet burner in one click. Friendbot and the testnet DEX fund it with test USDC.</p>
            <div className="hero-ctas">
              <Btn to="/funds" size="lg">
                Open the funds
              </Btn>
              <Btn to="/docs" variant="ghost" size="lg">
                Read the docs
              </Btn>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function FactStrip() {
  const facts = [
    ["Leverage", "Held constant"],
    ["Priced at", "Reflector NAV"],
    ["Rebalanced by", "Anyone, for a bounty"],
    ["Note loss", "Premium, never more"],
  ];
  return (
    <section className="facts" aria-label="Mochlos in four facts">
      {facts.map(([k, v]) => (
        <div key={k} className="fact">
          <span className="label">{k}</span>
          <span className="fact-v">{v}</span>
        </div>
      ))}
    </section>
  );
}

type Q = ReturnType<typeof useQuote>;

function LiveBoard({ funds, pool, xq, gq, error }: { funds?: FundView[]; pool?: ReturnType<typeof usePool>["data"]; xq: Q; gq: Q; error?: Error }) {
  const [tab, setTab] = useState<"funds" | "notes">("funds");
  return (
    <section className="band board-band" aria-labelledby="board-title">
      <div className="wrap">
        <Reveal className="card board">
          <div className="board-head">
            <div>
              <h2 id="board-title" className="card-title">
                Live on Stellar testnet
              </h2>
              <p className="muted">Read from the contracts in your browser · NAV from each fund's snapshot · premiums written by the notes contract</p>
            </div>
            <Segmented
              label="Board"
              value={tab}
              onChange={setTab}
              options={[
                { value: "funds", label: "Leverage funds", count: FUNDS.length },
                { value: "notes", label: "Capped notes", count: NOTE_MARKETS.length },
              ]}
            />
            <Btn to={tab === "funds" ? "/funds" : "/notes"} variant="ghost" size="sm">
              {tab === "funds" ? "Open the funds" : "All notes"}
            </Btn>
          </div>
          {tab === "funds" ? (
            <div className="table" role="table" aria-label="Leverage funds">
              <div className="tr th" role="row">
                <span role="columnheader">Fund</span>
                <span role="columnheader">NAV / share</span>
                <span role="columnheader">Live leverage</span>
                <span role="columnheader">TVL</span>
                <span role="columnheader">Borrow APR</span>
                <span role="columnheader" className="sr-only">
                  Open
                </span>
              </div>
              {error && <p className="error-line">Testnet RPC unreachable: {error.message}</p>}
              {(funds ?? FUNDS.map((info) => ({ info }) as FundView)).map((v) => (
                <FundRow key={v.info.key} v={v} liq={liquidationLeverage(v.info, pool)} apr={borrowReserve(v.info, pool)?.borrowApr} />
              ))}
            </div>
          ) : (
            <div className="table notes-table" role="table" aria-label="Capped note markets">
              <div className="tr th" role="row">
                <span role="columnheader">Market</span>
                <span role="columnheader">Reflector mark</span>
                <span role="columnheader">Terms</span>
                <span role="columnheader">Premium</span>
                <span role="columnheader">Max payout (locked)</span>
                <span role="columnheader" className="sr-only">
                  Open
                </span>
              </div>
              {NOTE_MARKETS.map((m) => {
                if (!m.live)
                  return (
                    <div className="tr" role="row" key={m.id}>
                      <StateRow kind="setup" title={`${m.label} note · ${m.feed}`} detail={BLOCKED_REASON} />
                    </div>
                  );
                const q = m.id === "XLM" ? xq : gq;
                return (
                  <Link className="tr" role="row" to={`/notes/${m.id}`} key={m.id}>
                    <span role="cell" className="cell-name">
                      <span className="glyph" aria-hidden="true">
                        <img src={m.id === "GOLD" ? "/art/gold-2x.webp" : "/art/cap.webp"} alt="" width={36} height={36} />
                      </span>
                      <span>
                        <strong>{m.label}</strong>
                        <span className="sub">{m.feed}</span>
                      </span>
                    </span>
                    <span role="cell" className="mono">
                      {q.data ? priceStr(px(q.data.spot)) : q.error ? <span className="err-text">{q.error.message}</span> : <Shimmer w={70} />}
                    </span>
                    <span role="cell" className="mono">
                      +{STANDARD.cap}% · 1 d · {STANDARD.lev}×
                    </span>
                    <span role="cell" className="mono">
                      {q.data ? `${n7(q.data.premium).toFixed(4)} USDC` : <Shimmer w={80} />}
                    </span>
                    <span role="cell" className="mono">
                      {q.data ? `${n7(q.data.max_payout).toFixed(2)} USDC` : <Shimmer w={60} />}
                    </span>
                    <span role="cell" className="arrow-disc" aria-hidden="true">
                      <IconArrow size={18} />
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </Reveal>
      </div>
    </section>
  );
}

export function FundRow({ v, liq, apr }: { v: FundView; liq?: number; apr?: number }) {
  const { info, snap, cfg, state, error } = v;
  const m = FUND_META[info.key];
  const l = snap ? n7(snap.leverage) : undefined;
  return (
    <Link className="tr" role="row" to={fundPath(info.key)} aria-label={`${fundName(info)}: open`}>
      <span role="cell" className="cell-name">
        <FundGlyph info={info} />
        <span>
          <strong>{fundName(info)}</strong> <Stamp tone={m.tone}>{m.stamp}</Stamp>
          <span className="sub">{m.line}</span>
        </span>
      </span>
      <span role="cell" className="mono num-cell">
        {snap ? `$${n7(snap.nav_per_share).toFixed(4)}` : error ? <span className="err-text">can't read</span> : <Shimmer w={70} />}
      </span>
      <span role="cell" className="lev-cell">
        <span className="mono">{l !== undefined ? lev(l) : "…"}</span>
        {cfg && <BandGauge size="mini" value={l !== undefined ? Math.abs(l) : undefined} target={Math.abs(info.target)} lo={n7(cfg.band_lo)} hi={n7(cfg.band_hi)} ripcord={n7(cfg.ripcord)} liq={liq} state={state} />}
        <span className="sub">{stateLabel(state)}</span>
      </span>
      <span role="cell" className="mono num-cell">
        {snap ? compactUsd(n7(snap.nav)) : "…"}
        <span className="sub">{snap ? `${num(n7(snap.supply), 0)} shares` : ""}</span>
      </span>
      <span role="cell" className="mono num-cell">
        {apr !== undefined ? pct(apr) : "…"}
        <span className="sub">{info.long ? "USDC" : "XLM"} · Blend</span>
      </span>
      <span role="cell" className="arrow-disc" aria-hidden="true">
        <IconArrow size={18} />
      </span>
    </Link>
  );
}

function ProblemBand() {
  const perp = [
    ["Open", "3× long XLM with 100 USDC of margin at $0.120."],
    ["Wick", "XLM drops 30% to $0.084 within the hour."],
    ["Margin call", "Your margin is nearly gone; the exchange closes you."],
    ["Liquidated", "100 USDC lost, plus the liquidation fee."],
    ["Recovery", "By Friday XLM is back at $0.125. You are not there for it."],
  ];
  const note = [
    ["Buy", "A note at strike $0.120: up to +10% at 3× on 100 USDC. Premium 4.20 USDC."],
    ["Wick", "Same drop to $0.084. No margin, so nothing happens."],
    ["Vault", "The full 30 USDC max payout stays locked in the vault."],
    ["Expiry", "Reflector records $0.125 at expiry: +4.17%."],
    ["Paid", "3 × 4.17% × 100 = 12.50 USDC. Net +8.30 after the premium."],
  ];
  return (
    <section className="band paper" aria-labelledby="problem-title">
      <span className="crop c-tl" />
      <span className="crop c-tr" />
      <span className="crop c-bl" />
      <span className="crop c-br" />
      <div className="wrap">
        <span className="eyebrow">01 — The problem</span>
        <h2 id="problem-title" className="two-tone">
          Leverage usually fails at the worst moment. <span>A wick closes the position, and the recovery happens without you.</span>
        </h2>
        <div className="rail-cols">
          <Rail title="A 3× perp over a wick" steps={perp} tone="down" />
          <div className="rail-axis" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((i) => (
              <span key={i}>{String(i).padStart(2, "0")}</span>
            ))}
          </div>
          <Rail title="A Mochlos 3× note" steps={note} tone="teal" />
        </div>
        <p className="caption">Worked example with fixed illustrative numbers, not live prices. Live notes are priced by the contract on the notes pages.</p>
      </div>
    </section>
  );
}

function Rail({ title, steps, tone }: { title: string; steps: string[][]; tone: "down" | "teal" }) {
  return (
    <Reveal className={`rail rail-${tone}`}>
      <h3>{title}</h3>
      <ol>
        {steps.map(([k, v]) => (
          <li key={k}>
            <span className="rail-k">{k}</span>
            <span>{v}</span>
          </li>
        ))}
      </ol>
    </Reveal>
  );
}

function TwoWays({ funds, pool, premium, maxPayout }: { funds?: FundView[]; pool?: ReturnType<typeof usePool>["data"]; premium?: number; maxPayout?: number }) {
  const [ref, seen] = useInView<HTMLDivElement>(0.4);
  const views = funds ?? FUNDS.map((info) => ({ info }) as FundView);
  const tilt = [-4, -1.5, 1.5, 4];
  const lift = [0, 12, 12, 0];
  const style = (i: number) => ({ transform: seen ? "none" : `rotate(${tilt[i]}deg) translateY(${lift[i]}px)` });
  return (
    <section className="band" aria-labelledby="ways-title">
      <div className="wrap">
        <SectionHead id="ways-title" eyebrow="02 — Two ways to lever" title="A token that holds its leverage, or a note that caps your loss." />
        <div className={`fan ${seen ? "flat" : ""}`} ref={ref}>
          {views.map((v, i) => (
            <FundPlate key={v.info.key} view={v} liq={liquidationLeverage(v.info, pool)} style={style(i)} />
          ))}
          <NotePlate premium={premium} maxPayout={maxPayout} style={style(3)} />
        </div>
        <div className="ways">
          <Reveal>
            <h3>Leverage funds</h3>
            <Accordion
              items={[
                ["How it mints", "You pay USDC. The fund flash-borrows from its Blend pool, swaps at the Reflector price on the desk, and posts the result as collateral at the target leverage. Shares mint at NAV = collateral − debt, in the same transaction."],
                ["How it rebalances", "When leverage leaves its band (3×: 2.85–3.15), anyone can call rebalance to bring it back to target. Past the ripcord (3.6×) anyone can pull it and is paid a bounty of 10 bps of NAV."],
                ["How you exit", "Redeem burns your shares and pays your share of NAV in USDC. It works in wind-down too. Shares are SEP-41 tokens, so they sit in any Stellar wallet."],
              ]}
            />
          </Reveal>
          <Reveal delay={120}>
            <h3>Capped notes</h3>
            <Accordion
              items={[
                ["How the premium is priced", "The contract reads Reflector's own last 20 records, computes realised volatility with a floor per market, prices the capped call or put, and adds the writers' margin. Nobody types a price."],
                ["Who locks the payout", "The writer vault. A note only sells if the vault has free USDC for the full max payout, and that USDC stays locked until the note settles."],
                ["How it settles", "After expiry anyone can call settle. The contract reads Reflector's recorded price for the expiry slot and pays the buyer from the locked USDC; the rest is freed."],
              ]}
            />
          </Reveal>
        </div>
      </div>
    </section>
  );
}

function Accordion({ items }: { items: string[][] }) {
  return (
    <div className="accordion">
      {items.map(([q, a]) => (
        <details key={q}>
          <summary>
            <span>{q}</span>
            <IconChevron size={20} />
          </summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  );
}

function LeverDiagram({ value, target }: { value?: number; target: number }) {
  const [ref, seen] = useInView<SVGSVGElement>(0.3);
  // tilt grows with the distance from target: a drawing of the live state, not decoration
  const tilt = value !== undefined ? Math.max(-8, Math.min(8, (value - target) * 20)) : 0;
  return (
    <svg ref={ref} className={`lever-diagram ${seen ? "draw" : ""}`} viewBox="0 0 560 260" role="img" aria-label={`Lever drawing: equity on the short arm, ${value !== undefined ? value.toFixed(2) : target.toFixed(2)}× exposure on the long arm`}>
      <defs>
        <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" stroke="#e9dcc3" strokeOpacity="0.5" strokeWidth="1" />
        </pattern>
      </defs>
      <g className="dim">
        <line x1="60" y1="40" x2="500" y2="40" />
        <line x1="60" y1="70" x2="190" y2="70" />
        <line x1="190" y1="70" x2="500" y2="70" />
        <line x1="60" y1="32" x2="60" y2="120" />
        <line x1="500" y1="32" x2="500" y2="110" />
        <line x1="190" y1="62" x2="190" y2="140" />
        <text x="125" y="62" textAnchor="middle">equity 1.00</text>
        <text x="345" y="62" textAnchor="middle">
          exposure {value !== undefined ? value.toFixed(2) : "…"}×
        </text>
        <text x="280" y="32" textAnchor="middle">
          target {target.toFixed(2)}×
        </text>
      </g>
      <g className="beam" style={{ transform: `rotate(${-tilt}deg)`, transformOrigin: "190px 150px" }}>
        <path className="ln" d="M58 156 L502 140 L502 132 L58 148 Z" pathLength={1} />
        <rect x="62" y="122" width="34" height="26" fill="url(#hatch)" className="weight" />
      </g>
      <circle cx="190" cy="148" r="8" className="pivot ln" pathLength={1} />
      <circle cx="190" cy="148" r="3" className="pivot-in" />
      <path d="M190 156 L152 220 L228 220 Z" className="fulcrum ln" pathLength={1} />
      <line x1="120" y1="222" x2="260" y2="222" className="ground" />
      {Array.from({ length: 14 }, (_, i) => (
        <line key={i} x1={122 + i * 10} y1="224" x2={116 + i * 10} y2="232" className="ground-hatch" />
      ))}
    </svg>
  );
}

function Controller({ fund, liq, funds }: { fund?: FundView; liq?: number; funds?: FundView[] }) {
  const c = fund?.cfg;
  const s = fund?.snap;
  const value = s ? Math.abs(n7(s.leverage)) : undefined;
  return (
    <section className="band controller-band" aria-labelledby="ctrl-title">
      <div className="wrap">
        <SectionHead id="ctrl-title" eyebrow="03 — The controller" title="A band, a ripcord and a wind-down. All on chain." lede="Each fund holds its target leverage inside a band. Leaving the band is a public job anyone can do; the ripcord pays whoever pulls it." />
        <div className="ctrl-grid">
          <Reveal className="card ctrl-main">
            <div className="ctrl-head">
              <img src="/art/rebalance.webp" alt="" width={44} height={44} />
              <div>
                <h3>3× XLM, right now</h3>
                <span className="mono muted">{s ? `${lev(n7(s.leverage))} · ${stateLabel(fund?.state)} · Reflector ${priceStr(px(s.collateral_price))}` : fund?.error ? "can't read the fund" : "reading the fund…"}</span>
              </div>
            </div>
            {c ? <BandGauge value={value} target={3} lo={n7(c.band_lo)} hi={n7(c.band_hi)} ripcord={n7(c.ripcord)} liq={liq} state={fund?.state} /> : <BandGauge target={3} lo={2.85} hi={3.15} ripcord={3.6} error={!!fund?.error} />}
            <LeverDiagram value={value} target={3} />
          </Reveal>
          <div className="ctrl-cards">
            <Reveal className="card mode-card">
              <span className="kind k-routine">ROUTINE</span>
              <h3>Rebalance</h3>
              <p>Outside the band, anyone calls rebalance and the fund trades back to target in one transaction.</p>
              <span className="mono">band {c ? `${n7(c.band_lo).toFixed(2)}–${n7(c.band_hi).toFixed(2)}×` : "2.85–3.15×"}</span>
            </Reveal>
            <Reveal className="card mode-card" delay={80}>
              <img src="/art/ui/ripcord.webp" alt="" width={56} height={56} className="mode-art" />
              <span className="kind k-ripcord">RIPCORD</span>
              <h3>Ripcord</h3>
              <p>Past the ripcord the fund delevers at once and pays the caller a bounty from NAV.</p>
              <span className="mono">ripcord {c ? `${n7(c.ripcord).toFixed(2)}× · bounty ${c.bounty_bps} bps` : "3.60×"}</span>
            </Reveal>
            <Reveal className="card mode-card" delay={160}>
              <span className="kind k-wind">WIND-DOWN</span>
              <h3>Wind-down</h3>
              <p>An admin switch stops new mints; anyone can then unwind the debt, and holders redeem at NAV.</p>
              <span className="mono">admin-initiated · redeem stays open</span>
            </Reveal>
          </div>
        </div>
        <Reveal className="crank-band">
          <div className="crank-band-head">
            <img src="/art/ui/keeper-crank.webp" alt="" width={64} height={64} className="float" />
            <div>
              <h3>Anyone can crank. Our keeper always does.</h3>
              <p className="muted">The buttons below send the real call from your wallet; they only light up when a fund is out of band or past its ripcord.</p>
            </div>
          </div>
          <div className="cranks">
            {(funds ?? FUNDS.map((info) => ({ info }) as FundView)).map((v) => (
              <CrankBar key={v.info.key} view={v} />
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Compare() {
  const cols = ["Perp", "Blend loop by hand", "Turbolong", "Mochlos"];
  const rows: [string, string[]][] = [
    ["Most you can lose", ["Your margin, fast", "Your collateral", "Your position", "Fund: NAV moves. Note: the premium"]],
    ["Liquidation", ["Yes, at maintenance margin", "Yes, when health < 1", "Yes, by Blend", "Notes: never. Funds: ripcord far before Blend's line"]],
    ["Funding", ["Funding payments", "Blend borrow APR", "Blend borrow APR", "Fund: Blend APR inside NAV. Note: none"]],
    ["Rebalancing", ["You", "You, by hand", "You, through the UI", "On chain, by anyone, with a bounty"]],
    ["Holds in a wallet", ["No", "A Blend position", "A Blend position", "SEP-41 share token"]],
    ["Oracle", ["Venue's mark price", "Pool oracle", "Pool oracle", "Reflector, same read for NAV and notes"]],
  ];
  return (
    <section className="band" aria-labelledby="compare-title">
      <div className="wrap">
        <SectionHead id="compare-title" eyebrow="05 — Why it's different" title="Same leverage. A different failure mode." lede="Turbolong (Blend leverage loops on Stellar) is prior art we credit: it is a UI over your own Blend position, where Mochlos issues a token and a note." />
        <Reveal className="card compare">
          <div className="compare-scroll" tabIndex={0} role="region" aria-label="Comparison table, scrolls sideways on small screens">
            <table>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="sr-only">Property</span>
                  </th>
                  {cols.map((c) => (
                    <th scope="col" key={c} className={c === "Mochlos" ? "hl" : ""}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(([k, v]) => (
                  <tr key={k}>
                    <th scope="row">{k}</th>
                    {v.map((x, i) => (
                      <td key={i} className={i === 3 ? "hl" : ""}>
                        {x}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Faq({ marginBps }: { marginBps?: number }) {
  const items = [
    ["A perp", "There are no funding payments and no margin calls. Funds carry Blend's borrow rate inside NAV; notes cost one premium up front."],
    ["Mainnet money", "Everything runs on Stellar testnet with test XLM and test USDC. The Blend pool's lenders, the swap desk's inventory and the writer-vault LPs are the Mochlos team plus anyone who joins."],
    ["Liquidation-proof in every case for funds", "Notes can't be liquidated: the payout is prepaid. A fund could only reach Blend's liquidation line (5.0× for 3× XLM) if its leverage ran past the 3.6× ripcord with nobody, including our keeper, pulling it."],
    ["Stock trading yet", "Nasdaq-100, Apple and Nvidia notes need a Pyth Pro key verified by Pyth's on-chain Lazer verifier. They show Setup required: Pyth Pro key. No stock price is estimated."],
    ["A real gold token", "The 2× Gold fund holds a GOLD stand-in token we issue, priced by Reflector's real XAU feed. It is labelled as a stand-in everywhere."],
    ["Our price opinion", `Premiums come from realised volatility of Reflector's own history, with a floor per market, plus the writers' margin${marginBps !== undefined ? ` (${(marginBps / 100).toFixed(0)}% on chain)` : ""}.`],
  ];
  return (
    <section className="band" aria-labelledby="faq-title">
      <div className="wrap faq">
        <SectionHead id="faq-title" eyebrow="FAQ" title="What this is not." />
        <div className="accordion big">
          {items.map(([q, a]) => (
            <details key={q}>
              <summary>
                <span>Not {q.charAt(0).toLowerCase() + q.slice(1)}</span>
                <IconChevron size={20} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
