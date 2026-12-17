/** Component 6: landing hero. Claim left, the lever right over a ghost 3×, real-data fragments, column guides, scanline horizon. */
import type { ReactNode } from "react";
import type { FundView } from "../lib/chain";
import type { VaultState } from "@mochlos/sdk";
import { lev, n7, usd } from "../lib/format";
import { Btn } from "./primitives";
import { BandGauge } from "./BandGauge";

function Fragment({ k, v, sub, delay, className = "" }: { k: string; v: ReactNode; sub?: ReactNode; delay: number; className?: string }) {
  return (
    <div className={`frag float ${className}`} style={{ animationDelay: `${delay}s` }}>
      <span className="frag-k">{k}</span>
      <span className="frag-v">{v}</span>
      {sub && <span className="frag-sub">{sub}</span>}
    </div>
  );
}

export function HorizonHero({ fund, vault, rpcError }: { fund?: FundView; vault?: VaultState; rpcError?: boolean }) {
  const s = fund?.snap;
  const c = fund?.cfg;
  const unreachable = rpcError || !!fund?.error;
  const wait = unreachable ? "Testnet RPC unreachable" : "Loading…";
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-guides" aria-hidden="true" />
      <div className="hero-in">
        <div className="hero-copy">
          <span className="eyebrow-pill">
            <span className="dot pulse" aria-hidden="true" />
            Live on Stellar testnet · Blend + Reflector
          </span>
          <h1 id="hero-title" tabIndex={-1}>
            Leverage
            <span className="h1-chip" aria-hidden="true">
              <img src="/art/mark-128.webp" alt="" width={40} height={40} />
            </span>
            without the liquidation.
          </h1>
          <p className="hero-lede">
            Hold a token that stays 3× long, 2× short or 2× gold, rebalanced on chain inside a Blend pool. Or buy a capped note where the most you can lose is the premium you paid. Stellar testnet, real contracts, real oracle prices.
          </p>
          <div className="hero-ctas">
            <Btn to="/funds" size="lg">
              Open the funds
            </Btn>
            <Btn to="/notes" variant="ghost" size="lg">
              How notes cap loss
            </Btn>
          </div>
        </div>
        <div className="hero-art">
          <span className="ghost-3x" aria-hidden="true">
            3×
          </span>
          <span className="hero-glow" aria-hidden="true" />
          <img className="hero-img" src="/art/hero.webp" alt="A machined aluminium lever on a fulcrum, lifting a teal coin" width={1536} height={1024} fetchPriority="high" />
          <div className="frags">
            <Fragment k="NAV / share · 3× XLM" v={s ? usd(n7(s.nav_per_share), 4) : wait} sub={s ? "from the fund contract" : undefined} delay={0} className="f1" />
            <Fragment
              k="Live leverage"
              v={s ? lev(n7(s.leverage)) : wait}
              sub={c && s ? <BandGauge size="mini" value={Math.abs(n7(s.leverage))} target={3} lo={n7(c.band_lo)} hi={n7(c.band_hi)} ripcord={n7(c.ripcord)} state={fund?.state} /> : undefined}
              delay={1.5}
              className="f2"
            />
            <Fragment k="Writer vault locked" v={vault ? `${n7(vault.locked).toFixed(2)} USDC` : rpcError ? "Testnet RPC unreachable" : "Loading…"} sub={vault ? `of ${n7(vault.assets).toLocaleString("en-US", { maximumFractionDigits: 0 })} USDC held` : undefined} delay={3} className="f3" />
          </div>
        </div>
      </div>
      <div className="horizon" aria-hidden="true">
        {Array.from({ length: 28 }, (_, i) => (
          <span key={i} style={{ top: `${(i * (i + 3)) / 9.4}px`, opacity: 0.08 + (i / 27) * 0.37 }} />
        ))}
      </div>
    </section>
  );
}
