import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { ASSETS, assetInfo, priceSource } from "@mochlos/sdk";
import { SpecSheet, deploymentGroups } from "../ui/SpecSheet";

const SECTIONS: [string, string][] = [
  ["funds", "How funds work"],
  ["prices", "Where the prices come from"],
  ["year", "A year next to a loan"],
  ["stress", "The stress replay"],
  ["notes", "How notes work"],
  ["vault", "The vault"],
  ["contracts", "Contracts on testnet"],
  ["risks", "Risks"],
  ["compare", "Next to a perp"],
  ["not", "What this is not"],
  ["agent", "Agent and keeper"],
  ["credit", "Prior art and credit"],
];

/** The five objects on the bench, left to right, by where each one stands in the picture. */
const BENCH: [string, string, number][] = [
  ["funds", "Funds", 15.8],
  ["notes", "Notes", 33.7],
  ["vault", "Vault", 51.7],
  ["agent", "Keeper", 68.4],
  ["contracts", "Contracts", 87.8],
];

/** Fixed, illustrative numbers. */
const EXAMPLE: [string, string, string][] = [
  ["Open", "100 USDC of margin at $140", "Pay 4.20 USDC: up to +10%, 100 USDC, strike $140"],
  ["Drop to $98", "Margin nearly gone, the exchange closes you", "No margin, so nothing happens"],
  ["Back to $145.83", "You are not there for it", "The feed records +4.17%"],
  ["End", "100 USDC lost, plus a fee", "Paid 12.50 USDC, 8.30 after the premium"],
];

const COMPARE: [string, string, string, string, string][] = [
  ["Most you can lose", "Fund: its value moves. Note: the premium", "Your margin, fast", "Your collateral", "What you put in"],
  ["Liquidation", "Notes: never. Funds: an emergency line far before Blend's", "At maintenance margin", "When health < 1", "Not by price: it borrows the coin it holds"],
  ["Funding", "Fund: Blend's rate, inside the price. Note: none", "Funding payments", "Blend borrow APR", "Blend borrow APR"],
  ["Rebalancing", "On chain, by anyone, with a bounty", "You", "You, by hand", "You, on mainnet. A vault does it on testnet"],
  ["In a wallet", "SEP-41 share token", "No", "A Blend position", "A Blend position. Vault shares on testnet"],
  ["Price", "Our stock feed for stocks and ETFs, Reflector for the rest", "Venue's mark price", "Pool oracle", "Pool oracle"],
];

/** docs/YEAR.md, "What the daily reset costs": pnpm year on Dec 23 2026, with the rules of the funds on testnet. */
const YEAR: string[][] = [
  ["3× SPY", "0", "$4.50", "$24", "$2.50"],
  ["3× QQQ", "0", "$8.50", "$38", "$2.70"],
  ["3× NVDA", "45 of 336", "$25.20", "$252", "$4.20"],
  ["−2× QQQ", "0", "$10.90", "$43", "$3.30"],
];

const NOT: [string, string][] = [
  ["A perp.", "There are no funding payments and no margin calls. Funds carry Blend's borrow rate inside their value; notes cost one premium up front."],
  ["Mainnet money.", "Everything runs on Stellar testnet with test XLM and test USDC. The pools' lenders, the swap desk's inventory and the writer vault's depositors are the Mochlos team plus anyone who joins."],
  ["Liquidation-proof in every case.", "Notes can't be liquidated: the payout is prepaid. A fund can reach Blend's line (5.0× for 3× SPY): when nobody pulls it back in time, or when one price falls so far that nobody could."],
  ["A real share.", "SPY, QQQ, NVDA, BTC, ETH and GOLD in the funds are test tokens of ours. They have no claim on the real thing: no dividends, no votes, nothing to redeem. Only their prices are real. XLM and USDC are testnet's own."],
  ["Our price opinion.", "Premiums come from the realised volatility of the feed's own history, with a floor per market, plus the writers' margin set on chain."],
];

function Table({ head, rows, label }: { head: string[]; rows: string[][]; label: string }) {
  return (
    <div className="card compare">
      <div className="compare-scroll" tabIndex={0} role="region" aria-label={`${label}, scrolls sideways on small screens`}>
        <table>
          <thead>
            <tr>
              {head.map((h, i) => (
                <th scope="col" key={h || i} className={h === "Mochlos" ? "hl" : ""}>
                  {h || <span className="sr-only">Property</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, ...v]) => (
              <tr key={k}>
                <th scope="row">{k}</th>
                {v.map((x, i) => (
                  <td key={i} className={head[i + 1] === "Mochlos" ? "hl" : ""}>
                    {x}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Docs() {
  const { hash } = useLocation();
  // this page loads on demand, so a link to a section has to wait for it
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);
  return (
    <div className="page wrap">
      <header className="docs-top">
        <h1 tabIndex={-1}>Docs</h1>
        <nav className="docs-bench" aria-label="Start here">
          <img src="/art/scene/docs.webp" alt="" width={1536} height={440} decoding="async" fetchPriority="high" />
          {BENCH.map(([id, t, x]) => (
            <a key={id} href={`#${id}`} style={{ left: `${x}%` }}>
              {t}
            </a>
          ))}
        </nav>
      </header>
      <div className="docs">
        <aside className="docs-side">
          <nav aria-label="Docs sections">
            {SECTIONS.map(([id, t]) => (
              <a key={id} href={`#${id}`}>
                {t}
              </a>
            ))}
          </nav>
        </aside>
        <article className="docs-body">
          <p className="lede">Leveraged stocks and ETFs on Stellar testnet, in two forms: tokens that hold 3×, −2× or 2×, and capped notes where the most you can lose is the premium. Crypto, gold and currencies work the same way.</p>

        <h2 id="funds">How funds work</h2>
        <p>
          Each fund is a Soroban contract that is also a SEP-41 token. It holds one leveraged position in our own Blend v2 pool. A long fund posts the asset and borrows USDC; a short fund posts USDC and borrows the asset. What the fund is worth is its collateral minus its debt, both priced through an adapter contract with no admin and no way to set a price.
        </p>
        <ul>
          <li>
            <strong>Buy:</strong> you pay USDC; the fund flash-borrows, swaps on the desk at the feed's price, and posts collateral at its target leverage. You get shares at what the fund is worth, in the same transaction, or it fails if you would get too few.
          </li>
          <li>
            <strong>Redeem:</strong> burns shares and pays your part of the fund in USDC. This stays open during a wind-down.
          </li>
          <li>
            <strong>Levelling</strong> (<code>rebalance</code> in the contract): anyone may put a fund back on target when it leaves its band (2.85 to 3.15× for a 3× fund, 1.9 to 2.1× for a 2× one). Inside its band, once it has drifted by half a percent, a stock or ETF fund is due a day after the last time, as leveraged ETFs are; the crypto funds after ten minutes. The caller is paid 0.2% of what the fund trades.
          </li>
          <li>
            <strong>Emergency</strong> (<code>ripcord</code> in the contract): at 3.6× (3× fund) or 2.4× (the others) anyone may bring the fund back to its target at once. It pays the caller 0.1% of the fund.
          </li>
          <li>
            <strong>Wind-down:</strong> an admin switch stops new mints; anyone may unwind the debt; holders redeem at NAV.
          </li>
        </ul>

        <h2 id="prices">Where the prices come from</h2>
        <p>{priceSource(assetInfo("SPY"))} QQQ, NVDA, AAPL, TSLA and GLD work the same way.</p>
        <ul>
          <li>
            <strong>Tokenized shares trade around the clock,</strong> so there is a price at night and on weekends too. It is what those tokens trade at, and it can differ from the stock exchange's.
          </li>
          <li>
            <strong>Three reporters</strong> read one place each, every five minutes. The contract keeps the median of those that lie within 1% of another one, and nothing when fewer than two do. Then the funds and notes wait: nobody can buy, redeem or level on a price older than ten minutes. We run all three, so today you trust us for these prices.
          </li>
          <li>
            <strong>Why not Pyth now?</strong> Pyth's and RedStone's stock prices need a paid key. The funds and notes read any feed with the SEP-40 interface.
          </li>
          <li>
            <strong>Crypto, currencies and gold</strong> come from Reflector.
          </li>
        </ul>

        <h2 id="year">A year next to a loan</h2>
        <p>
          $1,000 in the fund and $1,000 in a plain loan with the same leverage, held 30 days from every midnight to Dec 23 2026: 336 holds that overlap. No fund was liquidated. On SPY and QQQ no loan was either, and most loans ended a little higher. What a fund gives you is 3× in one token you can hold and pass on, with no loan to manage.
        </p>
        <Table label="A year next to a loan" head={["Per $1,000 a month", "Loans liquidated", "Behind the loan", "At worst", "Behind each day's move"]} rows={YEAR} />
        <ul>
          <li>
            <strong>Why behind:</strong> every reset trades, which costs 0.3% of the trade, and it buys after a rise and sells after a fall. Medians, on Gate's hourly closes of SPYx, QQQx and NVDAx.
          </li>
          <li>
            <strong>Borrowing comes on top.</strong> At 5% a year, which is our assumption, a 3× fund ends about $8 further behind each day's move. A loan pays about the same interest.
          </li>
          <li>
            <strong>It is a test on past prices,</strong> with somebody levelling the fund every hour it is due. <a href="https://github.com/nickthelegend/mochlos/blob/main/docs/YEAR.md">All tables and limits</a>
          </li>
        </ul>

        <h2 id="stress">The stress replay</h2>
        <p>
          The stress contract takes a fund's own rules and the last 88 prices its feed recorded, 15 minutes apart, multiplies every move, and steps a $1,000 position through them with the same rebalance code the fund runs. The slider starts at the real moves. Next to it, an ordinary loan with the same leverage and the same liquidation line gets no rebalancing.
        </p>
        <ul>
          <li>
            <strong>Three days.</strong> The feeds keep a day or two, so two older days come from public prices: the 24 hours in which it fell the most, and the 24 hours in which it rose the most and still ended within 1% of where it began. For stocks and ETFs they are SPYx, QQQx and NVDAx on Gate from Sep 14 to Dec 23 2026, for coins Coinbase in the year to Dec 23 2026. The page runs the same math on them; the contract can only be asked about today.
          </li>
          <li>
            <strong>With costs</strong> adds today's Blend interest and, when the loan breaks, Blend's auction. After the auction it goes on with what is left. <strong>Without</strong> is exactly what the contract answers, and stops where the loan breaks. Both assume someone levels the fund at every point.
          </li>
          <li>
            <strong>It does not promise profit.</strong> In a day that swings hard, a fund sells low and buys high to stay alive. At the far end of the slider it can end with less than the loan had left when it was closed.
          </li>
        </ul>

        <h2 id="notes">How notes work</h2>
        <p>A capped note pays a multiple of the move from the strike, up to a cap, at expiry. You choose the direction, the multiplier (1 to 5×), the cap, the amount and the date, from 10 minutes to 60 days away. There are {ASSETS.length} markets: SPY, QQQ, NVDA, AAPL, TSLA and GLD, then the crypto, currency and gold prices that Reflector's testnet feeds really serve.</p>
        <ul>
          <li>
            <strong>Premium:</strong> the contract reads the feed's last 20 records, works out how much the price swings, with a floor per market (SPY 15% a year, NVDA 40%, XLM 50%), prices the capped option and adds the writers' margin. The quote you see is the contract's own simulation.
          </li>
          <li>
            <strong>Settlement:</strong> after expiry anyone calls settle; the contract takes the feed's first recorded price at or after it and pays the owner. If the owner's account can't receive USDC, the payout is booked for them, and anyone can send it on later.
          </li>
          <li>
            <strong>No price:</strong> if none comes for 7 days after the end, anyone calls refund and the owner gets the premium back.
          </li>
        </ul>

        <h2 id="vault">The vault</h2>
        <p>
          Put in USDC and you earn the premiums people pay for notes, a little every second until each note ends. If a note pays out, the money comes from the vault. A note only sells if the vault has free USDC for its whole max payout; that USDC is locked until settlement, and only free USDC can be withdrawn.
        </p>

        <h3>A wick, twice</h3>
        <p>The same 3× on NVDA. Fixed numbers for illustration, not live prices.</p>
        <Table label="Worked example" head={["", "A 3× perp", "Mochlos"]} rows={EXAMPLE} />

        <h2 id="contracts">Contracts on testnet</h2>
        <p>Each address links to stellar.expert.</p>
        <SpecSheet groups={deploymentGroups()} />

        <h2 id="risks">Risks</h2>
        <ul>
          <li>
            <strong>The stock feed is ours:</strong> we run its three reporters. If they stop, the price gets old and nothing trades on it. If they lied, the funds and notes would believe them.
          </li>
          <li>
            <strong>Oracle staleness:</strong> the stock funds do nothing on a price older than 10 minutes, the crypto funds on one older than 15; notes are not sold on an old price either. The page then says "No fresh price: it waits".
          </li>
          <li>
            <strong>Blend pool risk:</strong> these are our own Blend v2 pools. Their lenders and backstop are us, with testnet tokens. A fund can be liquidated by Blend when nobody levels it in time, or when one price jumps past Blend's line.
          </li>
          <li>
            <strong>Writer-vault solvency:</strong> every max payout is locked at purchase, so the vault cannot owe more than it holds; LPs can only withdraw free USDC.
          </li>
          <li>
            <strong>Test tokens:</strong> SPY, QQQ, NVDA, BTC, ETH and GOLD in the funds are ours, with no claim on the real thing. The swap desks' inventory is ours; on mainnet the swap leg would route through a DEX aggregator.
          </li>
        </ul>

        <h2 id="compare">Next to a perp</h2>
        <Table label="Comparison table" head={["", "Mochlos", "Perp", "Blend loop by hand", "Turbolong"]} rows={COMPARE} />

        <h2 id="not">What this is not</h2>
        <ul>
          {NOT.map(([k, v]) => (
            <li key={k}>
              <strong>{k}</strong> {v}
            </li>
          ))}
        </ul>

        <h2 id="agent">Agent and keeper</h2>
        <p>
          The Keeper page runs a keeper in your browser: it reads every fund and open note, sends each call that is due, and reads back what the fund paid. <code>pnpm keeper</code> does the same from a terminal. The agent on that page is Claude Haiku with tools that read the chain; every tool call it makes is shown with its input and output.
        </p>

        <h2 id="credit">Prior art and credit</h2>
        <ul>
          <li>
            <strong>moor.fund</strong> (Solana): leveraged stock and coin tokens with a rebalance band; the layout of our funds pages follows it.
          </li>
          <li>
            <strong>Roster Finance</strong> (Stocklana 1st place): no-liquidation stock leverage with prepaid payouts; our notes follow its model.
          </li>
          <li>
            <strong>Turbolong</strong> (Stellar): Blend leverage loops on mainnet, a rebalancing vault on testnet.
          </li>
          <li>
            <strong>OrbitSpread</strong>: collateralized option spreads on Stellar.
          </li>
          <li>
            <strong>Blend</strong> does all the lending (pool factory, backstop, isolated pools, flash loans in v2). <strong>Reflector</strong> provides the prices that aren't stocks.
          </li>
        </ul>
        </article>
      </div>
    </div>
  );
}
