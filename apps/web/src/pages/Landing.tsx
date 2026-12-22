import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ASSETS, BLOCKED_REASON, NOTE_MARKETS } from "@mochlos/sdk";
import { LIVE_FUNDS, liquidationLeverage, useFunds, useNotesBook, usePools, type FundView } from "../lib/chain";
import { useChainEvents } from "../lib/events";
import { n7, px } from "../lib/format";
import { Reveal } from "../lib/motion";
import { STANDARD, standardTerms, useQuote } from "../lib/quotes";
import { BandGauge } from "../ui/BandGauge";
import { AssetLogo, FundCard, fundName } from "../ui/FundPlate";
import { Hero } from "../ui/Hero";
import { IconArrow, IconChevron } from "../ui/icons";
import { KeeperBench, KeeperControl, KeeperRuns, useBench } from "../ui/KeeperBot";
import { KeeperLog } from "../ui/KeeperLog";
import { PayoffCard } from "../ui/PayoffCard";
import { Btn, SectionHead, Segmented } from "../ui/primitives";
import { SolvencyMeter } from "../ui/SolvencyMeter";
import { SpecSheet, deploymentGroups } from "../ui/SpecSheet";
import { StressCard } from "../ui/StressCard";
import { TapLink } from "../motion/kit";

export function Landing() {
  const funds = useFunds();
  const book = useNotesBook();
  const events = useChainEvents();
  const views = (funds.data ?? LIVE_FUNDS.map((info): FundView => ({ info }))).filter((v) => v.info.version === 2);
  const x3 = views.find((f) => f.info.key === "XLM3L");

  return (
    <>
      <Hero fund={x3} vault={book.data?.vault} events={events.data} rpcError={!!funds.error} />

      <section className="band" aria-labelledby="products-title">
        <div className="wrap">
          <SectionHead
            id="products-title"
            title="Six funds, tilted by their live leverage."
            aside={
              <Link to="/funds" className="text-link">
                Compare all funds <IconArrow size={18} />
              </Link>
            }
          />
          {funds.error && <p className="error-line">Testnet is not answering: {funds.error.message}</p>}
          <div className="fcards">
            {views.map((v, i) => (
              <FundCard key={v.info.key} view={v} i={i} />
            ))}
          </div>
        </div>
      </section>

      <StressBand />
      <HowItWorks x3={x3} book={book} />
      <ProblemBand />
      <Markets />
      <KeeperBand views={views} />
      <Protections fund={x3} />
      <Compare />

      <section className="band" aria-labelledby="testnet-title">
        <div className="wrap">
          <SectionHead id="testnet-title" title="Everything here is on testnet, with a receipt." lede="Our own Blend v2 pools (from Blend's unmodified code), nine funds, the notes contract, and two contracts that only read: one replays a stress day, one batches reads for this app." />
          <KeeperLog rows={events.data} loading={events.loading} error={events.error} retry={events.reload} limit={6} compact />
          <details className="fold">
            <summary>
              Every contract address <IconChevron size={20} />
            </summary>
            <SpecSheet groups={deploymentGroups()} />
          </details>
        </div>
      </section>

      <Faq marginBps={book.data?.config.margin_bps} />

      <section className="closing" aria-labelledby="closing-title">
        <img src="/art/scene/hero.webp" alt="" loading="lazy" decoding="async" />
        <div className="wrap">
          <h2 id="closing-title">Pick a lever.</h2>
          <p className="lede">The guided try makes a testnet wallet for you, buys a fund, breaks a loan and pays you for a crank.</p>
          <div className="hero-ctas">
            <Btn to="/try" size="lg">
              Try it <IconArrow size={18} />
            </Btn>
            <Btn to="/docs" variant="ghost" size="lg">
              Read the docs
            </Btn>
          </div>
        </div>
      </section>
    </>
  );
}

/** The stress slider on the landing, with a switch between funds. */
function StressBand() {
  const [key, setKey] = useState("XLM3L");
  const info = LIVE_FUNDS.find((f) => f.key === key)!;
  return (
    <section className="band stress-band" aria-labelledby="stress-title">
      <div className="wrap">
        <div className="scene-head">
          <img src="/art/scene/stress.webp" alt="" loading="lazy" decoding="async" />
          <h2 id="stress-title">Break a loan with today's real prices.</h2>
          <p className="lede">Drag the slider to make the last day wilder. The same prices hit the fund and an ordinary loan with the same leverage.</p>
          <Segmented label="Fund to stress" value={key} onChange={setKey} options={LIVE_FUNDS.map((f) => ({ value: f.key, label: fundName(f) }))} />
        </div>
        <StressCard info={info} big />
      </div>
    </section>
  );
}

/** The open item on the left picks which live instrument shows on the right. */
function HowItWorks({ x3, book }: { x3?: FundView; book: ReturnType<typeof useNotesBook> }) {
  const [open, setOpen] = useState<"fund" | "note" | "vault">("note");
  const pools = usePools();
  const xq = useQuote(standardTerms("XLM"));
  const c = x3?.cfg;
  const items: { id: "fund" | "note" | "vault"; title: string; body: ReactNode; link: [string, string] }[] = [
    {
      id: "note",
      title: "A note caps the loss at the premium",
      body: "The contract prices it from Reflector's own last 20 records plus the writers' margin. Nobody types a price, and there is no margin to call.",
      link: ["/notes/XLM", "Price an XLM note"],
    },
    {
      id: "fund",
      title: "A fund holds its leverage for you",
      body: "You pay USDC. The fund borrows from its Blend pool, swaps at the Reflector price and posts the collateral, all in one transaction. When it drifts, anyone can put it back.",
      link: ["/funds/XLM3L", "Open 3× XLM"],
    },
    {
      id: "vault",
      title: "The vault locks every payout first",
      body: "A note only sells if the writer vault has free USDC for its full payout. That USDC stays locked until the note settles.",
      link: ["/vault", "Open the vault"],
    },
  ];
  return (
    <section className="band how" aria-labelledby="how-title">
      <div className="wrap">
        <SectionHead id="how-title" title="Two ways to hold leverage, one price source." lede="Funds and notes both read Reflector, so the price a fund is valued at is the price a note settles at." />
        <div className="how-grid">
          <div className="how-list">
            {items.map((it) => (
              <div key={it.id} className={`how-item ${open === it.id ? "open" : ""}`}>
                <button type="button" aria-expanded={open === it.id} aria-controls={`how-${it.id}`} onClick={() => setOpen(it.id)}>
                  <span>{it.title}</span>
                  <IconChevron size={22} />
                </button>
                <div id={`how-${it.id}`} className="how-body" hidden={open !== it.id}>
                  <p>{it.body}</p>
                  <Link to={it.link[0]} className="text-link">
                    {it.link[1]} <IconArrow size={18} />
                  </Link>
                </div>
              </div>
            ))}
          </div>
          <div className="how-stage" aria-live="polite">
            {open === "fund" && (
              <div className="card ctrl-main">
                <h3 className="card-title">3× XLM right now</h3>
                {c && x3?.snap ? <BandGauge value={Math.abs(n7(x3.snap.leverage))} target={3} lo={n7(c.band_lo)} hi={n7(c.band_hi)} ripcord={n7(c.ripcord)} liq={liquidationLeverage(x3.info, pools.data)} state={x3.state} /> : <BandGauge target={3} lo={2.85} hi={3.15} ripcord={3.6} error={!!x3?.error} />}
                <p>Inside the band the fund leaves itself alone, unless ten minutes have passed and it has drifted by half a percent. Then a crank opens and pays whoever sends it.</p>
              </div>
            )}
            {open === "note" && (
              <PayoffCard
                title={`XLM up to +${STANDARD.cap.crypto}% in 1 day at ${STANDARD.lev}×`}
                feed="XLM on Reflector"
                terms={xq.data ? { ...xq.data, strike: xq.data.spot } : undefined}
                spot={xq.data ? px(xq.data.spot) : undefined}
                loading={xq.loading}
                error={xq.error?.message}
                footnote="Live quote from the notes contract for 100 USDC."
              />
            )}
            {open === "vault" && (
              <div className="card vault-card">
                <h3 className="card-title">Writer vault right now</h3>
                <SolvencyMeter vault={book.data?.vault} error={book.error} retry={book.reload} />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Every market a note can be written on. */
function Markets() {
  const blocked = NOTE_MARKETS.filter((m) => !m.live);
  return (
    <section className="band markets-band" aria-labelledby="markets-title">
      <div className="wrap">
        <SectionHead
          id="markets-title"
          title={`Notes on ${ASSETS.length} markets.`}
          lede="Every crypto, currency and metal price that Reflector's testnet feeds really serve."
          aside={
            <Link to="/notes" className="text-link">
              See live premiums <IconArrow size={18} />
            </Link>
          }
        />
        <div className="market-cloud">
          {ASSETS.map((a, i) => (
            <TapLink key={a.id} i={Math.floor(i / 3)} to={`/notes/${a.id}`} className="market-pill">
              <AssetLogo id={a.id} size={36} />
              <span>
                <strong>{a.label}</strong>
                <span>{a.name}</span>
              </span>
            </TapLink>
          ))}
        </div>
        <p className="footnote">
          {blocked.map((m) => m.label).join(", ")}: {BLOCKED_REASON}. No stock price is shown or estimated without it.
        </p>
      </div>
    </section>
  );
}

function KeeperBand({ views }: { views: FundView[] }) {
  const focus = useBench(views);
  return (
    <section className="band keeper-band" aria-labelledby="crank-title">
      <div className="wrap keeper-band-in">
        <div>
          <h2 id="crank-title">Level a lever. Get paid.</h2>
          <p className="lede">When a fund drifts, the first person to crank it earns a cut of the trade. This button is a whole keeper: it makes a burner wallet, finds every open crank and sends them.</p>
          <KeeperControl />
          <KeeperRuns limit={3} />
        </div>
        <KeeperBench focus={focus} />
      </div>
    </section>
  );
}

/** What happens as a fund gets further from its target. */
function Protections({ fund }: { fund?: FundView }) {
  const c = fund?.cfg;
  const rows: [string, string, string][] = [
    ["Rebalance", "The fund trades back to its target in one transaction, and pays the caller a cut of that trade.", c ? `Outside ${n7(c.band_lo).toFixed(2)} to ${n7(c.band_hi).toFixed(2)}×, or drifted for ten minutes` : "Outside 2.85 to 3.15×"],
    ["Ripcord", "It sheds the extra leverage at once and pays the caller from the fund, long before Blend's own line.", c ? `Past ${n7(c.ripcord).toFixed(1)}×` : "Past 3.6×"],
    ["Wind-down", "New buys stop, anyone can unwind the debt, and holders can always redeem.", "If the admin has to close a fund"],
  ];
  return (
    <section className="band" aria-labelledby="prot-title">
      <div className="wrap">
        <SectionHead id="prot-title" title="Three things stand between a fund and liquidation." />
        <ol className="prot">
          {rows.map(([t, d, when], i) => (
            <Reveal as="li" key={t} delay={i * 70}>
              <h3>{t}</h3>
              <strong>{when}</strong>
              <p>{d}</p>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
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
          <Rail title="A 3× perp over a wick" steps={perp} tone="down" />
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

function Compare() {
  const cols = ["Mochlos", "Perp", "Blend loop by hand", "Turbolong"];
  const rows: [string, string[]][] = [
    ["Most you can lose", ["Fund: its value moves. Note: the premium", "Your margin, fast", "Your collateral", "Your position"]],
    ["Liquidation", ["Notes: never. Funds: ripcord far before Blend's line", "Yes, at maintenance margin", "Yes, when health < 1", "Yes, by Blend"]],
    ["Funding", ["Fund: Blend's rate, inside the price. Note: none", "Funding payments", "Blend borrow APR", "Blend borrow APR"]],
    ["Rebalancing", ["On chain, by anyone, with a bounty", "You", "You, by hand", "You, through the UI"]],
    ["Holds in a wallet", ["SEP-41 share token", "No", "A Blend position", "A Blend position"]],
    ["Oracle", ["Reflector, for funds and notes alike", "Venue's mark price", "Pool oracle", "Pool oracle"]],
  ];
  return (
    <section className="band" aria-labelledby="compare-title">
      <div className="wrap">
        <SectionHead
          id="compare-title"
          title="Same leverage. A different failure mode."
          lede="Turbolong (Blend leverage loops on Stellar) is prior art we credit: it is a UI over your own Blend position, where Mochlos issues a token and a note."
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
                      <td key={i} className={i === 0 ? "hl" : ""}>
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
    ["Mainnet money", "Everything runs on Stellar testnet with test XLM and test USDC. The Blend pools' lenders, the swap desk's inventory and the writer vault's depositors are the Mochlos team plus anyone who joins."],
    ["Liquidation-proof in every case for funds", "Notes can't be liquidated: the payout is prepaid. A fund could only reach Blend's liquidation line (5.0× for 3× XLM) if its leverage ran past the 3.6× ripcord with nobody, including our keeper, pulling it."],
    ["Stock trading yet", "Nasdaq-100, Apple and Nvidia notes need a Pyth Pro key verified by Pyth's on-chain Lazer verifier. They show Setup required: Pyth Pro key. No stock price is estimated."],
    ["Real BTC, ETH or gold", "There is no wrapped BTC, ETH or gold on Stellar testnet, so those funds hold stand-in tokens we issue. Their prices are Reflector's real feeds. XLM and USDC are the real testnet assets."],
    ["Our price opinion", `Premiums come from realised volatility of Reflector's own history, with a floor per market, plus the writers' margin${marginBps !== undefined ? ` (${(marginBps / 100).toFixed(0)}% on chain)` : ""}.`],
  ];
  return (
    <section className="band" aria-labelledby="faq-title">
      <div className="wrap faq">
        <SectionHead id="faq-title" title="What this is not." lede="Straight answers on what runs on testnet, what is a stand-in, and what still needs a key." />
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
