import { SpecSheet, deploymentGroups } from "../ui/SpecSheet";

const SECTIONS: [string, string][] = [
  ["funds", "How funds work"],
  ["stress", "The stress replay"],
  ["notes", "How notes work"],
  ["contracts", "Contracts on testnet"],
  ["risks", "Risks"],
  ["agent", "Agent and keeper"],
  ["credit", "Prior art and credit"],
];

export default function Docs() {
  return (
    <div className="page wrap docs">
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
        <h1 tabIndex={-1}>How Mochlos works</h1>
        <p className="lede">Two kinds of leverage on Stellar in one app: tokens that hold 3×, −2× or 2×, and capped notes where the most you can lose is the premium. Everything here runs on Stellar testnet.</p>
        <div className="bezel docs-banner">
          <img src="/art/more/docs-bench.webp" alt="The Mochlos instrument set on a porcelain bench: lever, note capsule, vault, keeper crank and dial (3D render)" width={1536} height={440} decoding="async" />
        </div>

        <h2 id="funds">How funds work</h2>
        <p>
          Each fund is a Soroban contract that is also a SEP-41 token. It holds one leveraged position in our own Blend v2 pool. A long fund posts the asset and borrows USDC; a short fund posts USDC and borrows the asset. What the fund is worth is its collateral minus its debt, both priced by Reflector through an adapter contract with no admin and no way to set a price.
        </p>
        <ul>
          <li>
            <strong>Buy:</strong> you pay USDC; the fund flash-borrows, swaps on the desk at the Reflector price, and posts collateral at its target leverage. You get shares at what the fund is worth, in the same transaction, or it fails if you would get too few.
          </li>
          <li>
            <strong>Redeem:</strong> burns shares and pays your part of the fund in USDC. This stays open during a wind-down.
          </li>
          <li>
            <strong>Crank:</strong> anyone may put a fund back on target when it leaves its band (2.85 to 3.15× for a 3× fund, 1.9 to 2.1× for a 2× one), or when ten minutes have passed and it has drifted by half a percent. The caller is paid 0.2% of what the fund trades.
          </li>
          <li>
            <strong>Ripcord:</strong> at 3.6× (3× fund) or 2.4× (the others) anyone may pull the ripcord; the fund delevers to target at once and pays the caller 0.1% of the fund.
          </li>
          <li>
            <strong>Wind-down:</strong> an admin switch stops new mints; anyone may unwind the debt; holders redeem at NAV.
          </li>
        </ul>

        <h2 id="stress">The stress replay</h2>
        <p>
          The stress contract takes a fund's own rules and the last 88 prices Reflector recorded, 15 minutes apart, multiplies every move, and steps a $1,000 position through them with the same rebalance code the fund runs. Next to it, an ordinary loan with the same leverage and the same liquidation line gets no rebalancing.
        </p>
        <ul>
          <li>
            <strong>It assumes</strong> someone cranks at every point, and it leaves out borrow interest and Blend's auction penalty.
          </li>
          <li>
            <strong>It does not promise profit.</strong> In a day that swings hard, a fund sells low and buys high to stay alive. At the far end of the slider it can end with less than the loan had left when it was closed.
          </li>
        </ul>

        <h2 id="notes">How notes work</h2>
        <p>A capped note pays a multiple of the move from the strike, up to a cap, at expiry. You choose the direction, the multiplier (1 to 5×), the cap, the amount and the date, from 10 minutes to 60 days away. There are 21 markets: every crypto, currency and metal price that Reflector's testnet feeds really serve.</p>
        <ul>
          <li>
            <strong>Premium:</strong> the contract reads Reflector's last 20 records, works out how much the price swings, with a floor per market (XLM 50% a year, gold 12%), prices the capped option and adds the writers' margin. The quote you see is the contract's own simulation.
          </li>
          <li>
            <strong>Solvency:</strong> a note only sells if the writer vault has free USDC for its whole max payout; that USDC is locked until settlement.
          </li>
          <li>
            <strong>Settlement:</strong> after expiry anyone calls settle; the contract reads Reflector's recorded price for the expiry slot and pays the owner.
          </li>
          <li>
            <strong>Stocks:</strong> Nasdaq-100, Apple and Nvidia notes need a Pyth Pro key, verified on chain by the Pyth Lazer verifier. They show "Setup required: Pyth Pro key" and are never quoted.
          </li>
        </ul>

        <h2 id="contracts">Contracts on testnet</h2>
        <p>Each address links to stellar.expert.</p>
        <SpecSheet groups={deploymentGroups()} />

        <h2 id="risks">Risks</h2>
        <ul>
          <li>
            <strong>Oracle staleness:</strong> funds refuse to act on a Reflector price older than their max age (900 s); notes refuse to sell on a stale spot. The UI shows "Oracle stale" instead of a number.
          </li>
          <li>
            <strong>Blend pool risk:</strong> these are our own Blend v2 pools. Their lenders and backstop are us, with testnet tokens. A fund could be liquidated by Blend only if its leverage ran past the ripcord to Blend's line with no keeper acting.
          </li>
          <li>
            <strong>Writer-vault solvency:</strong> every max payout is locked at purchase, so the vault cannot owe more than it holds; LPs can only withdraw free USDC.
          </li>
          <li>
            <strong>Stand-ins:</strong> the BTC, ETH and GOLD tokens are ours, priced by Reflector's real feeds. The swap desk's inventory is ours; on mainnet the swap leg would route through a DEX aggregator.
          </li>
        </ul>

        <h2 id="agent">Agent and keeper</h2>
        <p>
          The Keeper page runs a keeper in your browser: it reads every fund and open note, sends each call that is due, and reads back what the fund paid. <code>pnpm keeper</code> does the same from a terminal. The agent on that page is Claude Haiku with tools that read the chain; every tool call it makes is shown with its input and output.
        </p>

        <h2 id="credit">Prior art and credit</h2>
        <ul>
          <li>
            <strong>moor.fund</strong> (Solana): leverage fund tokens with a rebalance band; the layout of our funds pages follows it.
          </li>
          <li>
            <strong>Roster Finance</strong> (Stocklana 1st place): no-liquidation stock leverage with prepaid payouts; our notes follow its model.
          </li>
          <li>
            <strong>Turbolong</strong> (Stellar): Blend leverage loops through a UI.
          </li>
          <li>
            <strong>OrbitSpread</strong>: collateralized option spreads on Stellar.
          </li>
          <li>
            <strong>Blend</strong> does all the lending (pool factory, backstop, isolated pools, flash loans in v2). <strong>Reflector</strong> provides every price.
          </li>
        </ul>
      </article>
    </div>
  );
}
