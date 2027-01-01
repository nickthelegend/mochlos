import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { ASSETS, assetInfo, priceSource, TRADE } from "@mochlos/sdk";
import { useDesk, useMarkets, withRules } from "../lib/desk";
import { GROUP_NAME, GROUPS, listing } from "../lib/listing";
import { FEES } from "../desk/pool";
import { usd } from "../lib/format";
import { POOLS } from "../lib/ticks";
import { daysGone } from "../lib/trade";
import { Table } from "../ui/Table";
import { SpecSheet, deploymentGroups } from "../ui/SpecSheet";

const SECTIONS: [string, string][] = [
  ["trade", "How trading works"],
  ["fees", "Fees"],
  ["pool", POOLS ? "The trading pools" : "The trading pool"],
  ["funds", "How funds work"],
  ["prices", "Where the prices come from"],
  ["year", "A year next to a loan"],
  ["stress", "The stress replay"],
  ["notes", "How notes work"],
  ["vault", "The notes vault"],
  ["contracts", "Contracts on testnet"],
  ["checks", "How trades are checked"],
  ["risks", "Risks"],
  ["compare", "Trade, funds and notes"],
  ["not", "What this is not"],
  ["agent", "Agent and keeper"],
  ["credit", "Prior art and credit"],
];

/** What /checks sends, and the contract's error: packages/sdk/test/testnet/cheat.testnet.test.ts holds it to these. */
const CHEATED: [string, string, string][] = [
  ["An old price", "A liquidation on signed prices from five minutes ago", "NotFresh, 15"],
  ["One reporter", "A liquidation on prices that only one of them signed", "NoPrice, 19"],
  ["A made-up price", "A made-up crash in the reporters' names, signed by a stranger", "The signature check fails"],
  ["A false split", "A stranger signs one tenth of the price", "The signature check fails"],
  ["A healthy trade", "A liquidation on today's real prices", "NotReached, 20"],
  ["Somebody else's trade", "Close it without the owner's signature", "The owner check fails"],
  ["100×", "SPY at 100×, more than the market allows", "BadLeverage, 4"],
];

/** $100 at 20×, from the contract's own rates. */
const SIZE = 2000;
const FEE_ROWS: [string, string, string][] = [
  ["Open", FEES.trade, usd((SIZE * Number(TRADE.feeBps)) / 10_000)],
  ["Close", FEES.trade, usd((SIZE * Number(TRADE.feeBps)) / 10_000)],
  ["Every hour", FEES.hour, usd((SIZE * Number(TRADE.hourPpm)) / 1_000_000)],
];

/** Fixed, illustrative numbers. */
const EXAMPLE: [string, string, string][] = [
  ["Open", "100 USDC of margin at $140", "Pay 4.20 USDC: up to +10%, 100 USDC, strike $140"],
  ["Drop to $98", "Margin nearly gone, the exchange closes you", "No margin, so nothing happens"],
  ["Back to $145.83", "You are not there for it", "The feed records +4.17%"],
  ["End", "100 USDC lost, plus a fee", "Paid 12.50 USDC, 8.30 after the premium"],
];

const compare = (most: string): string[][] => [
  ["For", "Hours to days, long or short", "Holding a multiple for longer", "One move, by a date"],
  ["Leverage", `2 to ${most}`, "3×, 2× or −2×", "1 to 5×, up to a cap"],
  ["Most you can lose", "The stake", "Most of it: its value moves", "The premium"],
  ["Liquidation", "Yes: at 20× about 4.4% against you", "Not you. The fund can be, by Blend", "Never"],
  ["Costs", "0.05% of the size in and out, 0.005% an hour", "Blend's interest and the daily reset, inside the price", "The premium"],
  ["The other side", POOLS ? "The market's own pool of USDC" : "A pool of USDC", "Lenders on Blend", "The notes vault"],
  ["In a wallet", "A position of yours in the contract", "A token you can pass on", "A note of yours in the contract"],
];

/** docs/YEAR.md, "What the daily reset costs": pnpm year on Dec 23 2026, with the rules of the funds on testnet. */
const YEAR: string[][] = [
  ["3× SPY", "0", "$4.50", "$24", "$2.50"],
  ["3× QQQ", "0", "$8.50", "$38", "$2.70"],
  ["3× NVDA", "45 of 336", "$25.20", "$252", "$4.20"],
  ["−2× QQQ", "0", "$10.90", "$43", "$3.30"],
];

const NOT: [string, string][] = [
  ["An exchange.", "There is no order book of ours: the one beside the chart is an exchange's, under its name. The other side of a trade is a pool, and its price is the middle one of up to three exchanges, signed by our reporters."],
  ["Mainnet money.", "Everything runs on Stellar testnet with test XLM and test USDC. The trading " + (POOLS ? "pools" : "pool") + ", the lenders, the swap desk's inventory and the notes vault are the Mochlos team's money plus anyone's who joins."],
  ["Liquidation-proof.", "A trade is liquidated when its stake is nearly used up. Notes can't be liquidated: the payout is prepaid. A fund can reach Blend's line (5.0× for 3× SPY): when nobody pulls it back in time, or when one price falls so far that nobody could."],
  ["A real share.", "A trade follows a price and holds no share. SPY, QQQ, NVDA, BTC, ETH and GOLD in the funds are test tokens of ours. They have no claim on the real thing: no dividends, no votes, nothing to redeem. Only their prices are real. XLM and USDC are testnet's own."],
  ["Our price opinion.", "Premiums come from the realised volatility of the feed's own history, with a floor per market, plus the writers' margin set on chain."],
];

export default function Docs() {
  const desk = useDesk().data;
  const markets = (useMarkets() ?? []).map((m) => withRules(m, desk));
  const most = markets.length ? `${Math.max(...markets.map((m) => m.max))}×` : "the market's maximum";
  const sized = GROUPS.map((g) => [g, markets.filter((m) => listing(m.id).group === g)] as const).filter(([, l]) => l.length);
  const { hash } = useLocation();
  // this page loads on demand, so a link to a section has to wait for it
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);
  return (
    <div className="page wrap">
      <header className="docs-top">
        <h1 tabIndex={-1}>Docs</h1>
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
          <p className="lede">Trade ETFs, stocks, gold and silver with up to {most}, long or short, on Stellar testnet. Next to it: tokens that hold 3×, −2× or 2×, and capped notes where the most you can lose is the premium.</p>

        <h2 id="trade">How trading works</h2>
        <p>
          You put USDC behind a position that is worth several times as much. The contract holds one maximum per market, by how wildly it moves:
        </p>
        <ul>
          {sized.map(([g, l]) => (
            <li key={g}>
              <strong>{GROUP_NAME[g]}:</strong> {[...l].sort((a, b) => b.max - a.max).map((m) => `${m.id} ${m.max}×`).join(", ")}.
            </li>
          ))}
        </ul>
        <ul>
          <li>
            <strong>The next price, not this one.</strong> Every ten seconds our reporters sign what the exchanges show, two or three for each market. An order and a close both take the first such price after the ledger that took them, so nobody can trade on a price they already know. When only two exchanges have a price, you get the one that is worse for you. If it is more than 0.5% worse than the one on your screen, or doesn't come within 30 seconds, the stake goes back in full.
          </li>
          <li>
            <strong>The most you can lose is the stake,</strong> and nobody ever owes more. The most you can win is five times the stake, or half the position if that is less. That sum is locked in {POOLS ? "the market's pool" : "the pool"} before the position opens. $100 can win $500 at 10× and above, but only $100 at 2×.
          </li>
          <li>
            <strong>Liquidation:</strong> when what is left of the stake is 0.5% of the position's size. That is about 9.4% against you at 10×, 4.4% at 20× and 1.4% at 50×. Two prices 10 to 60 seconds apart must both be past that line, and the better one counts. You get what remains after fees, at 20× $0 to $10 per $100. A price that jumps, as at the opening of the US market, can take all of it.
          </li>
          <li>
            <strong>How often that happens:</strong> opened at midnight on each of the 365 days to Dec 24 2026, a long at 20× would have been liquidated before the next midnight on {daysGone("SPY", true, 20)} of them with SPY and {daysGone("QQQ", true, 20)} with QQQ, at 50× on {daysGone("SPY", true, 50)} and {daysGone("QQQ", true, 50)}. From Gate's hourly highs and lows, <code>pnpm year:trade</code>.
          </li>
          <li>
            <strong>Exits and limits:</strong> a take profit, a stop loss and a limit price that waits up to 7 days. A take profit pays the price you set, or, if the market jumped past it, at most {Number(TRADE.takeBps) / 100}% less than the new one. A stop loss pays the price that reached it, which after a jump can be worse than yours.
          </li>
          <li>
            <strong>Anyone can be the keeper.</strong> Filling an order, an exit or a liquidation is a public call that pays 0.02 USDC. Ours does it at every price. When it is silent, this page does it for your own positions.
          </li>
          <li>
            <strong>Without a price</strong> nothing opens and nothing is liquidated. A close waits and never expires. After ten minutes it also takes exchanges that are up to 1% apart, and if you ask once more after seven days and there still is none, you can have the stake back as it was.
          </li>
        </ul>

        <h2 id="fees">Fees</h2>
        <Table label="Fees" head={["", "Of the size", "$100 at 20×"]} rows={FEE_ROWS} />

        <h2 id="pool">{POOLS ? "The trading pools" : "The trading pool"}</h2>
        <p>
          {POOLS ? "Every market has its own: the other side of that market's trades and of no others, so a loss in one never touches another. A pool keeps" : "The other side of every trade. It keeps"} the fees and what traders lose, and pays what they win, always from money that was locked before. If a price jumps past a liquidation line, the loss beyond the stake is the pool's too. So a share can fall.
        </p>
        <ul>
          <li>
            <strong>Deposit and withdraw</strong> on <Link to="/earn">Earn</Link>. Both are asked for first and settle at the next price, like an order, with the open positions' profit and loss counted in. If you would get less than you accepted, it all comes back. When no price comes in time, a deposit comes back too. For a withdrawal you choose: ask again, or take the lowest value, where every open position counts as if it had won the most it can. Shares stay for an hour after a deposit, and 0.1% stays behind when you leave. Only money that isn't locked can go.
          </li>
          <li>
            <strong>Limits</strong> per market, for one position, for all of them, and for longs against shorts, keep one day from emptying {POOLS ? "its pool" : "it"}. At most 75% of {POOLS ? "a" : "the"} pool can be locked at once.
          </li>
          {POOLS ? (
            <li>
              <strong>Hedge.</strong> Whoever is in a pool is short when its traders are long, by their part of the pool. The Hedge button on a pool's page shows how much that is now and opens the trade that cancels it. It counts what is open at that moment: when traders open or close more, it says again what is missing. The trade has the usual fees, and it can be liquidated.
            </li>
          ) : null}
        </ul>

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
        <p>Trades use the middle one of two or three exchanges for each market, out of Kraken, Gate, Hyperliquid, Aster and Raydium. Kraken and Raydium trade tokens of the share, the others perpetual futures on its price. <a href="https://github.com/nickthelegend/mochlos/blob/main/docs/MARKETS.md">Every market and its exchanges</a> · <Link to="/prices">Compare with Yahoo</Link></p>
        <p>Funds and notes have a feed of their own. {priceSource(assetInfo("SPY"))} QQQ, NVDA, AAPL, TSLA and GLD work the same way there.</p>
        <ul>
          <li>
            <strong>Share counts can change.</strong> Our reporters adjust prices for splits and reinvested dividends. Orders use the continuous price. A mismatch pauses that market.
          </li>
          <li>
            <strong>Tokenized shares trade around the clock,</strong> so there is a price at night and on weekends too. It is what those tokens trade at, and it can differ from the stock exchange's. Nasdaq and NYSE Arca trade on weekday nights too since December 6 2026; on weekends and holidays the tokens are alone, and the trade page says so.
          </li>
          <li>
            <strong>One reporter per exchange,</strong> every ten seconds for trades, every five minutes for the funds and notes. The contract keeps the middle one of those that lie within 0.25% of another one (1% for funds and notes), and nothing when fewer than two do. Then the funds and notes wait: nobody can buy, redeem or level on a price older than ten minutes. We run all of them, so today you trust us for these prices.
          </li>
          <li>
            <strong>New signers.</strong> The trading contract keeps the reporters' keys itself. Other keys have to be announced on chain and count a day later at the earliest. The trade page shows the date next to the price, so you can close before it.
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

        <h2 id="vault">The notes vault</h2>
        <p>
          Put in USDC and you earn the premiums people pay for notes, a little every second until each note ends. If a note pays out, the money comes from the vault. A note only sells if the vault has free USDC for its whole max payout; that USDC is locked until settlement, and only free USDC can be withdrawn.
        </p>

        <h3>A wick, twice</h3>
        <p>The same 3× on NVDA. Fixed numbers for illustration, not live prices.</p>
        <Table label="Worked example" head={["", "A 3× perp", "A note"]} rows={EXAMPLE} />

        <h2 id="contracts">Contracts on testnet</h2>
        <p>Each address links to stellar.expert.</p>
        <SpecSheet groups={deploymentGroups()} />

        <h2 id="checks">How trades are checked</h2>
        <p>
          The Trade contract checks every price and every signature itself. <Link to="/checks">Send it a wrong one</Link>: each press is one real transaction from an account made in your tab.
        </p>
        <Table label="What the contract refuses" head={["", "What is sent", "The contract's answer"]} rows={CHEATED} />
        <p>
          <strong>What it doesn't stop:</strong> us. We run all reporters and hold their keys, so two of them could sign a wrong price and the contract would believe it. It doesn't stop a real price from jumping past your line either. It goes for whichever open trade is furthest from its line.
        </p>

        <h2 id="risks">Risks</h2>
        <ul>
          <li>
            <strong>High leverage:</strong> at 20× a move of 1% is 20% of your stake, at 50× it is half of it. A gap can take all of it before anybody can close it.
          </li>
          <li>
            <strong>The stock prices are ours:</strong> we run the reporters. If they stop, nothing opens. If they lied, trades, funds and notes would believe them.
          </li>
          <li>
            <strong>{POOLS ? "A trading pool" : "The trading pool"} can lose:</strong> winners are paid from it, and so is every loss beyond a stake.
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

        <h2 id="compare">Trade, funds and notes</h2>
        <Table label="Trade, funds and notes" head={["", "Trade", "3× funds", "Notes"]} rows={compare(most)} />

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
          The <Link to="/keeper">Keeper page</Link> runs a keeper in your browser: it reads every fund and open note, sends each call that is due, and reads back what the fund paid. <code>pnpm keeper</code> does the same from a terminal. The agent on that page is Claude Haiku with tools that read the chain; every tool call it makes is shown with its input and output.
        </p>

        <h2 id="credit">Prior art and credit</h2>
        <ul>
          <li>
            <strong>moor.fund</strong> (Solana devnet): leveraged stock and coin tokens with a rebalance band; the layout of our funds pages follows it.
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
