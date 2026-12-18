import { SpecSheet, deploymentGroups } from "../ui/SpecSheet";

const SECTIONS: [string, string][] = [
  ["funds", "How funds work"],
  ["notes", "How notes work"],
  ["contracts", "Contracts on testnet"],
  ["risks", "Risks"],
  ["agent", "Agent and keeper"],
  ["credit", "Prior art and credit"],
];

export default function Docs() {
  return (
    <div className="page wrap docs">
      <aside className="docs-side" aria-label="Docs sections">
        <span className="label">Mochlos docs</span>
        <nav>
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
        <img className="docs-spot float" src="/art/more/fund-token.webp" alt="A porcelain fund share token with a lever emblem (3D render)" width={103} height={120} loading="lazy" decoding="async" />
        <p>
          Each fund is a Soroban contract that is also a SEP-41 token. It holds one leveraged position in our own Blend v2 pool: 3× XLM posts XLM as collateral and borrows USDC; −2× XLM posts USDC and borrows XLM; 2× Gold posts a GOLD stand-in token and borrows USDC. NAV is collateral value minus debt value, both priced by Reflector through an adapter contract that has no admin and no price setter.
        </p>
        <ul>
          <li>
            <strong>Mint:</strong> you pay USDC; the fund flash-borrows, swaps on the desk at the Reflector price, and posts collateral at the target leverage. Shares mint at NAV in the same transaction, with a minimum-shares guard.
          </li>
          <li>
            <strong>Redeem:</strong> burns shares and pays your share of NAV in USDC, including in wind-down.
          </li>
          <li>
            <strong>Band:</strong> 3× rebalances outside 2.85–3.15×; −2× and 2× outside 1.9–2.1× (magnitude). Anyone may call rebalance.
          </li>
          <li>
            <strong>Ripcord:</strong> at 3.6× (3× fund) or 2.4× (the others) anyone may pull the ripcord; the fund delevers to target at once and pays the caller 10 bps of NAV.
          </li>
          <li>
            <strong>Wind-down:</strong> an admin switch stops new mints; anyone may unwind the debt; holders redeem at NAV.
          </li>
        </ul>

        <h2 id="notes">How notes work</h2>
        <img className="docs-spot float" src="/art/more/note-capsule.webp" alt="A sealed porcelain note capsule (3D render)" width={120} height={83} loading="lazy" decoding="async" />
        <p>A capped note pays a multiple of the move from the strike, up to a cap, at expiry. You choose direction, multiplier (1–5×), cap (1–100% up, 1–90% down), notional and tenor (10 minutes to 60 days).</p>
        <ul>
          <li>
            <strong>Premium:</strong> the contract reads Reflector's last 20 records, computes realised volatility with a floor per market (XLM 50%, gold 12%), prices the capped option and adds the writers' margin. The quote you see is the contract's own simulation.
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
        <img className="docs-spot float" src="/art/more/chain-link.webp" alt="Three interlocking porcelain, steel and ultramarine chain links (3D render)" width={120} height={101} loading="lazy" decoding="async" />
        <p>From packages/sdk/src/deployment.ts. Each id links to stellar.expert.</p>
        <SpecSheet groups={deploymentGroups()} rev="DEC 2026" />

        <h2 id="risks">Risks</h2>
        <img className="docs-spot float" src="/art/more/risk-gauge.webp" alt="A porcelain pressure gauge with an ultramarine needle (3D render)" width={90} height={120} loading="lazy" decoding="async" />
        <ul>
          <li>
            <strong>Oracle staleness:</strong> funds refuse to act on a Reflector price older than their max age (900 s); notes refuse to sell on a stale spot. The UI shows "Oracle stale" instead of a number.
          </li>
          <li>
            <strong>Blend pool risk:</strong> this is our own Blend v2 instance. Its lenders and backstop are our testnet tokens. A fund could be liquidated by Blend only if its leverage ran past the ripcord to Blend's line with no keeper acting.
          </li>
          <li>
            <strong>Writer-vault solvency:</strong> every max payout is locked at purchase, so the vault cannot owe more than it holds; LPs can only withdraw free USDC.
          </li>
          <li>
            <strong>Stand-ins:</strong> the GOLD token is ours, priced by Reflector XAU. The swap desk's inventory is ours; on mainnet the swap leg would route through a DEX aggregator.
          </li>
        </ul>

        <h2 id="agent">Agent and keeper</h2>
        <img className="docs-spot float" src="/art/more/agent-chat.webp" alt="Two speech-bubble pebbles, porcelain and ultramarine (3D render)" width={120} height={94} loading="lazy" decoding="async" />
        <p>
          The keeper (<code>pnpm keeper</code>) reads every fund and open note and sends rebalance, ripcord, unwind or settle transactions when they are due. The Keeper page runs a Claude Haiku agent through <code>pnpm --filter @mochlos/keeper serve</code>; every tool call it makes (list_funds, get_fund, get_price, quote_note, get_vault, keeper_check…) is shown in the console with its input and output.
        </p>

        <h2 id="credit">Prior art and credit</h2>
        <img className="docs-spot float" src="/art/more/credit-blocks.webp" alt="Porcelain and steel building blocks topped by an ultramarine cube (3D render)" width={114} height={120} loading="lazy" decoding="async" />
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
      <nav className="docs-toc" aria-label="On this page">
        <span className="label">On this page</span>
        {SECTIONS.map(([id, t]) => (
          <a key={id} href={`#${id}`}>
            {t}
          </a>
        ))}
      </nav>
    </div>
  );
}
