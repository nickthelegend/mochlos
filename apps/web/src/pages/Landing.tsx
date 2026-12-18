import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { BLOCKED_REASON, NOTE_MARKETS } from "@mochlos/sdk";
import { FUNDS, liquidationLeverage, useFunds, useNotesBook, usePool, type FundView } from "../lib/chain";
import { DEPLOY_LOG, KEEPER_LOG, mergeLogs, useChainEvents, type LogRow } from "../lib/events";
import { ago, compactUsd, lev, n7, num, pct, priceStr, px } from "../lib/format";
import { Reveal, useInView } from "../lib/motion";
import { STANDARD, standardTerms, useQuote } from "../lib/quotes";
import { BandGauge, stateLabel } from "../ui/BandGauge";
import { FUND_META, FundCard, FundGlyph, NoteCard, fundName, fundPath } from "../ui/FundPlate";
import { HorizonHero } from "../ui/HorizonHero";
import { IconArrow, IconChevron } from "../ui/icons";
import { CrankBar, KeeperLog } from "../ui/KeeperLog";
import { PayoffCard } from "../ui/PayoffCard";
import { Btn, SectionHead, Shimmer, Stamp } from "../ui/primitives";
import { SolvencyMeter } from "../ui/SolvencyMeter";
import { SpecSheet, deploymentGroups } from "../ui/SpecSheet";
import { StateRow } from "../ui/StateCard";

export function Landing() {
  const funds = useFunds();
  const pool = usePool();
  const book = useNotesBook();
  const events = useChainEvents();
  const xq = useQuote(standardTerms("XLM"));
  const x3 = funds.data?.find((f) => f.info.key === "XLM3L");
  const rows = mergeLogs(events.data, [...KEEPER_LOG, ...DEPLOY_LOG]);
  const views = funds.data ?? FUNDS.map((info) => ({ info }) as FundView);

  return (
    <>
      <HorizonHero fund={x3} vault={book.data?.vault} rpcError={!!funds.error} />

      <section className="band products" aria-labelledby="products-title">
        <div className="wrap">
          <SectionHead
            id="products-title"
            title="Three funds and a note, live on testnet."
            aside={
              <Link to="/funds" className="text-link">
                Compare all funds <IconArrow size={16} />
              </Link>
            }
          />
          {funds.error && <p className="error-line">Testnet RPC unreachable: {funds.error.message}</p>}
          <div className="fcards">
            {views.map((v, i) => (
              <Reveal key={v.info.key} delay={i * 70}>
                <FundCard view={v} liq={liquidationLeverage(v.info, pool.data)} />
              </Reveal>
            ))}
            <Reveal delay={210}>
              <NoteCard premium={xq.data ? n7(xq.data.premium) : undefined} maxPayout={xq.data ? n7(xq.data.max_payout) : undefined} />
            </Reveal>
          </div>
          <div className="setup-strip">
            {NOTE_MARKETS.filter((m) => !m.live).length > 0 && (
              <StateRow kind="setup" title={`Stock notes: ${NOTE_MARKETS.filter((m) => !m.live).map((m) => m.label).join(", ")}`} detail={BLOCKED_REASON} />
            )}
          </div>
        </div>
        <Ticker rows={rows} />
      </section>

      <ProblemBand />
      <HowItWorks funds={funds.data} pool={pool.data} xq={xq} book={book} />
      <Protections fund={x3} funds={funds.data} />
      <Compare />

      <section className="band" aria-labelledby="testnet-title">
        <div className="wrap">
          <SectionHead
            id="testnet-title"
            title="Every contract, with a link."
            lede="Our own Blend v2 instance (deployed from Blend's unmodified wasm), the Reflector adapter, three funds, the swap desk and the notes contract. The lenders, desk inventory and vault LPs are the Mochlos team plus anyone who joins."
            aside={<img className="aside-art sq float" src="/art/more/chain-link.webp" alt="" width={170} height={144} loading="lazy" decoding="async" />}
          />
          <div className="testnet-grid">
            <Reveal>
              <SpecSheet groups={deploymentGroups()} title="Contracts" rev="DEC 2026" />
            </Reveal>
            <Reveal className="mini-log">
              <div className="mini-log-head">
                <h3 className="card-title with-icon">
                  <img className="title-icon" src="/art/more/log-tape.webp" alt="" width={40} height={40} loading="lazy" decoding="async" />
                  Last on chain
                </h3>
                <Link to="/keeper" className="text-link">
                  Full keeper log <IconArrow size={16} />
                </Link>
              </div>
              <KeeperLog rows={rows} loading={events.loading} error={events.error} retry={events.reload} limit={5} compact />
            </Reveal>
          </div>
        </div>
      </section>

      <Faq marginBps={book.data?.config.margin_bps} />

      <section className="closing" aria-labelledby="closing-title">
        <div className="wrap">
          <div className="bezel closing-shell">
            <div className="closing-in">
              <div>
                <h2 id="closing-title">Pick a lever.</h2>
                <p className="lede">Connect Freighter or make a testnet burner in one click. Friendbot and the testnet DEX fund it with test USDC.</p>
                <div className="hero-ctas">
                  <Btn to="/funds" size="lg">
                    Open the funds
                    <span className="btn-disc" aria-hidden="true">
                      <IconArrow size={16} />
                    </span>
                  </Btn>
                  <Btn to="/docs" variant="ghost" size="lg">
                    Read the docs
                  </Btn>
                </div>
              </div>
              <img src="/art/3x.webp" alt="" width={260} height={260} className="closing-art" loading="lazy" />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

/** Live activity marquee: real rows from the chain and the keeper's own log, newest first. */
function Ticker({ rows }: { rows: LogRow[] }) {
  const items = rows.slice(0, 12);
  if (!items.length) return null;
  const line = (r: LogRow, k: string) => (
    <li key={k}>
      <span className="tk-kind">{r.kind}</span>
      <span className="tk-what">{r.target === "notes" ? "Notes" : r.target === "setup" ? "Setup" : FUNDS.find((f) => f.key === r.target) ? fundName(FUNDS.find((f) => f.key === r.target)!) : r.target}</span>
      <span className="tk-detail">{r.detail}</span>
      <span className="tk-ago">{ago(r.at)}</span>
    </li>
  );
  return (
    <div className="ticker" aria-label="Latest on chain">
      <ul className="ticker-track">
        {items.map((r) => line(r, r.id))}
        {items.map((r) => line(r, `${r.id}-b`))}
      </ul>
    </div>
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
      <div className="wrap">
        <h2 id="problem-title" className="two-tone">
          Leverage usually fails at the worst moment. <span>A wick closes the position, and the recovery happens without you.</span>
        </h2>
        <div className="rail-cols">
          <Rail title="A 3× perp over a wick" steps={perp} tone="down" art="/art/more/perp-snap.webp" />
          <Rail title="A Mochlos 3× note" steps={note} tone="teal" art="/art/cap.webp" />
        </div>
        <p className="caption">Worked example with fixed illustrative numbers, not live prices. Live notes are priced by the contract on the notes pages.</p>
      </div>
    </section>
  );
}

function Rail({ title, steps, tone, art }: { title: string; steps: string[][]; tone: "down" | "teal"; art: string }) {
  return (
    <Reveal className={`rail rail-${tone}`}>
      <div className="rail-head">
        <h3>{title}</h3>
        <img className="rail-art float" src={art} alt="" width={96} height={72} loading="lazy" decoding="async" />
      </div>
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

type Q = ReturnType<typeof useQuote>;

/** Mercury-style explainer: the open item on the left picks which live instrument shows on the right. */
function HowItWorks({ funds, pool, xq, book }: { funds?: FundView[]; pool?: ReturnType<typeof usePool>["data"]; xq: Q; book: ReturnType<typeof useNotesBook> }) {
  const [open, setOpen] = useState<"fund" | "note" | "vault">("fund");
  const x3 = funds?.find((f) => f.info.key === "XLM3L");
  const items: { id: "fund" | "note" | "vault"; title: string; art: string; body: ReactNode; link: [string, string] }[] = [
    {
      id: "fund",
      art: "/art/more/fund-token.webp",
      title: "A fund holds its leverage for you",
      body: "You pay USDC. The fund flash-borrows from its Blend pool, swaps at the Reflector price and posts collateral at the target. Shares mint at NAV, and leaving the band is a public job anyone can do.",
      link: ["/funds/XLM3L", "Open 3× XLM"],
    },
    {
      id: "note",
      art: "/art/more/note-capsule.webp",
      title: "A note caps the loss at the premium",
      body: "The contract prices a capped call or put from Reflector's own last 20 records plus the writers' margin. Nobody types a price, and there is no margin to call.",
      link: ["/notes/XLM", "Price an XLM note"],
    },
    {
      id: "vault",
      art: "/art/ui/vault.webp",
      title: "The vault locks every payout first",
      body: "A note only sells if the writer vault has free USDC for the full max payout. That USDC stays locked until anyone calls settle after expiry.",
      link: ["/vault", "Open the vault"],
    },
  ];
  return (
    <section className="band how" aria-labelledby="how-title">
      <div className="wrap">
        <SectionHead id="how-title" title="Two ways to hold leverage, one oracle." lede="Funds and notes both read Reflector, so the price a fund marks at is the price a note settles at." />
        <div className="how-grid">
          <div className="how-list">
            {items.map((it) => (
              <div key={it.id} className={`how-item ${open === it.id ? "open" : ""}`}>
                <button type="button" aria-expanded={open === it.id} aria-controls={`how-${it.id}`} onClick={() => setOpen(it.id)}>
                  <span className="how-t">
                    <img src={it.art} alt="" width={44} height={44} loading="lazy" decoding="async" />
                    <span>{it.title}</span>
                  </span>
                  <IconChevron size={20} />
                </button>
                <div id={`how-${it.id}`} className="how-body" hidden={open !== it.id}>
                  <p>{it.body}</p>
                  <Link to={it.link[0]} className="text-link">
                    {it.link[1]} <IconArrow size={16} />
                  </Link>
                </div>
              </div>
            ))}
          </div>
          <div className="how-stage" aria-live="polite">
            {open === "fund" && <ControllerCard fund={x3} liq={x3 ? liquidationLeverage(x3.info, pool) : undefined} />}
            {open === "note" && (
              <PayoffCard
                title={`XLM up to +${STANDARD.cap}% in 1 day at ${STANDARD.lev}×`}
                feed="Reflector external, XLM"
                terms={xq.data ? { ...xq.data, strike: xq.data.spot } : undefined}
                spot={xq.data ? px(xq.data.spot) : undefined}
                loading={xq.loading}
                error={xq.error?.message}
                footnote="Live quote from the notes contract for 100 USDC notional."
              />
            )}
            {open === "vault" && (
              <div className="card vault-card">
                <h3 className="card-title">Writer vault, live</h3>
                <SolvencyMeter vault={book.data?.vault} error={book.error} retry={book.reload} compact />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function ControllerCard({ fund, liq }: { fund?: FundView; liq?: number }) {
  const c = fund?.cfg;
  const s = fund?.snap;
  const value = s ? Math.abs(n7(s.leverage)) : undefined;
  return (
    <div className="card ctrl-main">
      <div className="ctrl-head">
        <img src="/art/rebalance.webp" alt="" width={48} height={48} />
        <div>
          <h3>3× XLM, right now</h3>
          <span className="num muted">{s ? `${lev(n7(s.leverage))}, ${stateLabel(fund?.state)}, Reflector ${priceStr(px(s.collateral_price))}` : fund?.error ? "Can't read the fund" : "Reading the fund…"}</span>
        </div>
      </div>
      {c ? <BandGauge value={value} target={3} lo={n7(c.band_lo)} hi={n7(c.band_hi)} ripcord={n7(c.ripcord)} liq={liq} state={fund?.state} /> : <BandGauge target={3} lo={2.85} hi={3.15} ripcord={3.6} error={!!fund?.error} />}
      <LeverDiagram value={value} target={3} />
    </div>
  );
}

/** Toros-style protection rows, then the crank bars that send the real calls. */
function Protections({ fund, funds }: { fund?: FundView; funds?: FundView[] }) {
  const c = fund?.cfg;
  const rows: [string, string, string, string][] = [
    ["/art/rebalance.webp", "Rebalance", "Outside the band, anyone calls rebalance and the fund trades back to target in one transaction.", c ? `3× XLM band ${n7(c.band_lo).toFixed(2)} to ${n7(c.band_hi).toFixed(2)}×` : "3× XLM band 2.85 to 3.15×"],
    ["/art/ui/ripcord.webp", "Ripcord", "Past the ripcord the fund delevers at once and pays the caller a bounty from NAV, far before Blend's liquidation line.", c ? `ripcord ${n7(c.ripcord).toFixed(2)}×, bounty ${c.bounty_bps} bps` : "ripcord 3.60×"],
    ["/art/no-liq.webp", "Wind-down", "An admin switch stops new mints; anyone can then unwind the debt, and holders redeem at NAV.", "redeem stays open"],
  ];
  return (
    <section className="band" aria-labelledby="prot-title">
      <div className="wrap">
        <SectionHead id="prot-title" title="A band, a ripcord and a wind-down. All on chain." />
        <div className="prot-rows">
          {rows.map(([art, t, d, m], i) => (
            <Reveal key={t} className="prot-row" delay={i * 60}>
              <img src={art} alt="" width={64} height={64} loading="lazy" />
              <h3>{t}</h3>
              <p>{d}</p>
              <span className="num prot-m">{m}</span>
            </Reveal>
          ))}
        </div>
        <Reveal className="crank-band">
          <div className="crank-band-head">
            <img src="/art/ui/keeper-crank.webp" alt="" width={64} height={64} />
            <div>
              <h3>Anyone can crank. Our keeper always does.</h3>
              <p className="muted">These buttons send the real call from your wallet. They only light up when a fund is out of band or past its ripcord.</p>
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

function LeverDiagram({ value, target }: { value?: number; target: number }) {
  const [ref, seen] = useInView<SVGSVGElement>(0.3);
  // tilt grows with the distance from target: a drawing of the live state, not decoration
  const tilt = value !== undefined ? Math.max(-8, Math.min(8, (value - target) * 20)) : 0;
  return (
    <svg ref={ref} className={`lever-diagram ${seen ? "draw" : ""}`} viewBox="0 0 560 260" role="img" aria-label={`Lever drawing: equity on the short arm, ${value !== undefined ? value.toFixed(2) : target.toFixed(2)}× exposure on the long arm`}>
      <defs>
        <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" stroke="#121a36" strokeOpacity="0.35" strokeWidth="1" />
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
        <SectionHead
          id="compare-title"
          title="Same leverage. A different failure mode."
          lede="Turbolong (Blend leverage loops on Stellar) is prior art we credit: it is a UI over your own Blend position, where Mochlos issues a token and a note."
          aside={<img className="aside-art float" src="/art/more/caliper.webp" alt="" width={200} height={130} loading="lazy" decoding="async" />}
        />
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
        <div>
          <SectionHead id="faq-title" title="What this is not." lede="Straight answers on what runs on testnet, what is a stand-in, and what still needs a key." />
          <img className="faq-art float" src="/art/more/loupe.webp" alt="" width={180} height={172} loading="lazy" decoding="async" />
        </div>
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
