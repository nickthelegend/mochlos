/** Component 6: landing hero. Two-tone claim left; right, the lever render with the live 3× XLM fund card set over it. */
import type { FundView } from "../lib/chain";
import type { VaultState } from "@mochlos/sdk";
import { lev, n7, priceStr, px } from "../lib/format";
import { BandGauge, stateLabel } from "./BandGauge";
import { FundGlyph } from "./FundPlate";
import { IconArrow } from "./icons";
import { Btn, Num, Shimmer } from "./primitives";

function Row({ k, sub, children }: { k: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="hc-row">
      <span className="hc-k">
        {k}
        {sub && <span className="hc-sub">{sub}</span>}
      </span>
      <span className="hc-v">{children}</span>
    </div>
  );
}

export function HeroCard({ fund, vault, rpcError }: { fund?: FundView; vault?: VaultState; rpcError?: boolean }) {
  const s = fund?.snap;
  const c = fund?.cfg;
  const down = rpcError || !!fund?.error;
  const wait = down ? <span className="err-text">Testnet RPC unreachable</span> : <Shimmer w={84} h={16} />;
  return (
    <div className="bezel hero-card-shell">
      <article className="hero-card" aria-label="3× XLM fund, live">
        <header className="hc-head">
          {fund && <FundGlyph info={fund.info} size={40} />}
          <div>
            <strong>3× XLM</strong>
            <span>Leverage fund on Blend v2</span>
          </div>
          <span className={`live-tag ${down ? "off" : ""}`}>{down ? "Offline" : "Live"}</span>
        </header>
        <div className="hc-nav">
          <span className="hc-k">NAV per share</span>
          {s ? <Num value={n7(s.nav_per_share)} digits={4} prefix="$" className="hc-big" /> : down ? <span className="err-text">Testnet RPC unreachable</span> : <Shimmer w={200} h={52} />}
        </div>
        <div className="hc-gauge">
          <div className="hc-gauge-top">
            <span className="hc-k">Leverage now</span>
            <span className="num">{s ? `${lev(n7(s.leverage))}, ${stateLabel(fund?.state)}` : "…"}</span>
          </div>
          {c && s ? <BandGauge size="mini" value={Math.abs(n7(s.leverage))} target={3} lo={n7(c.band_lo)} hi={n7(c.band_hi)} ripcord={n7(c.ripcord)} state={fund?.state} /> : <Shimmer w="100%" h={10} />}
        </div>
        <div className="hc-rows">
          <Row k="Band" sub="rebalance outside it">
            {c ? <span className="num">{`${n7(c.band_lo).toFixed(2)} to ${n7(c.band_hi).toFixed(2)}×`}</span> : wait}
          </Row>
          <Row k="Ripcord" sub="anyone pulls, earns a bounty">
            {c ? <span className="num">{`${n7(c.ripcord).toFixed(2)}×, ${c.bounty_bps} bps`}</span> : wait}
          </Row>
          <Row k="Reflector XLM" sub="the price NAV uses">
            {s ? <span className="num">{priceStr(px(s.collateral_price))}</span> : wait}
          </Row>
          <Row k="Writer vault locked" sub="pays every open note">
            {vault ? <span className="num">{`${n7(vault.locked).toFixed(2)} of ${n7(vault.assets).toLocaleString("en-US", { maximumFractionDigits: 0 })} USDC`}</span> : wait}
          </Row>
        </div>
      </article>
      <p className="hc-fine">Stellar testnet. Read from the fund and vault contracts in your browser.</p>
    </div>
  );
}

export function HorizonHero({ fund, vault, rpcError }: { fund?: FundView; vault?: VaultState; rpcError?: boolean }) {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-in">
        <div className="hero-copy">
          <h1 id="hero-title" tabIndex={-1}>
            Leverage on Stellar. <span>Without the liquidation.</span>
          </h1>
          <p className="hero-lede">Funds that hold 3× long, 2× short or 2× gold. Notes where the premium is all you can lose.</p>
          <div className="hero-ctas">
            <Btn to="/funds" size="lg">
              Open the funds
              <span className="btn-disc" aria-hidden="true">
                <IconArrow size={16} />
              </span>
            </Btn>
            <Btn to="/notes/XLM" variant="ghost" size="lg">
              Price a note
            </Btn>
          </div>
        </div>
        <div className="hero-stage">
          <img className="hero-img" src="/art/hero.webp" alt="A porcelain lever on a steel fulcrum with an ultramarine pivot, lifting a steel disc (3D render)" width={976} height={874} fetchPriority="high" />
          <HeroCard fund={fund} vault={vault} rpcError={rpcError} />
        </div>
      </div>
    </section>
  );
}
