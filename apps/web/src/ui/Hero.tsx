/** Landing hero: the claim, and the live 3× XLM fund as a lever. On load it replays the biggest real crank a 3× XLM fund has had. */
import { useEffect, useState } from "react";
import type { VaultState } from "@mochlos/sdk";
import type { FundView } from "../lib/chain";
import { biggestCrank, type LogRow } from "../lib/events";
import { ago, n7, priceStr, px, usd } from "../lib/format";
import { useNow } from "../lib/motion";
import { fundState } from "./BandGauge";
import { FundGlyph, fundName, fundPath, leverLabel } from "./FundPlate";
import { IconArrow } from "./icons";
import { Lever } from "./Lever";
import { Btn, Num, Shimmer, TxLink } from "./primitives";
import { TapButton } from "../motion/kit";
import { Link } from "react-router-dom";

/** Shows the crank's "before", then its "after", then follows the live number. */
function useReplay(live: number | undefined, crank?: LogRow) {
  const [at, setAt] = useState<"before" | "after" | "live">("before");
  const [n, setN] = useState(0);
  const tx = crank?.tx;
  useEffect(() => {
    if (!tx) return;
    setAt("before");
    const a = window.setTimeout(() => setAt("after"), 900);
    const b = window.setTimeout(() => setAt("live"), 3400);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, [tx, n]);
  const value = !crank || at === "live" ? live : Math.abs(at === "before" ? crank.levBefore! : crank.levAfter!);
  return { value, at: crank ? at : ("live" as const), again: () => setN((x) => x + 1) };
}

export function Hero({ fund, vault, events, rpcError }: { fund?: FundView; vault?: VaultState; events?: LogRow[]; rpcError?: boolean }) {
  const s = fund?.snap;
  const c = fund?.cfg;
  const now = useNow(30_000);
  const crank = biggestCrank(events);
  const live = s ? Math.abs(n7(s.leverage)) : undefined;
  const { value, at, again } = useReplay(live, crank);
  const down = rpcError || !!fund?.error;
  const wait = down ? <span className="err-text">Testnet is not answering</span> : <Shimmer w={90} h={24} />;
  const st = fund ? fundState(fund) : undefined;
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-in wrap">
        <div className="hero-copy">
          <h1 id="hero-title" tabIndex={-1}>
            Leverage on Stellar. <span>Without the liquidation.</span>
          </h1>
          <p className="hero-lede">Tokens that hold 3× long or 2× short for you and put themselves back when the price moves. Notes where the premium is all you can lose.</p>
          <div className="hero-ctas">
            <Btn to="/try" size="lg">
              Try it, no wallet needed
              <IconArrow size={18} />
            </Btn>
            <Btn to="/funds" variant="ghost" size="lg">
              See the funds
            </Btn>
          </div>
        </div>
        <div className="hero-stage">
          <div className={`hero-lever ${at === "before" ? "is-tipped" : ""}`}>
          <Lever value={value} target={3} long label={fund ? leverLabel(fund) : "3× XLM fund, reading"} marks={c ? { lo: n7(c.band_lo), hi: n7(c.band_hi), ripcord: n7(c.ripcord) } : undefined} />
          <p className="pin pin-equity">
            <span>Holders put in</span>
            <strong>{s ? usd(n7(s.nav), 0) : "…"}</strong>
          </p>
          <p className="pin pin-exposure">
            <span>The fund holds</span>
            <strong>{s ? usd(n7(s.collateral_value), 0) : "…"}</strong>
          </p>
          </div>
          <p className="hero-crank">
            {crank ? (
              <>
                <span className="hero-crank-t">
                  {at === "live" ? `Live. Biggest crank so far, ${ago(crank.at, now)}: ${Math.abs(crank.levBefore!).toFixed(2)}× to ${Math.abs(crank.levAfter!).toFixed(2)}×.` : at === "before" ? `Biggest crank so far, before: ${Math.abs(crank.levBefore!).toFixed(2)}×` : `And after: ${Math.abs(crank.levAfter!).toFixed(2)}×`}
                </span>
                <TxLink hash={crank.tx}>receipt</TxLink>
                <TapButton type="button" className="link-btn" onClick={again}>
                  Replay
                </TapButton>
              </>
            ) : (
              <span className="hero-crank-t">Live from the fund contract</span>
            )}
          </p>
        </div>
      </div>
      <div className="wrap">
        <Link to={fund ? fundPath(fund.info.key) : "/funds"} className="hero-strip" aria-label="Open the 3× XLM fund">
          <span className="hs-name">
            {fund && <FundGlyph info={fund.info} size={48} />}
            <span>
              <strong>{fund ? fundName(fund.info) : "3× XLM"}</strong>
              <span>{down ? "Testnet is not answering" : (st?.text ?? "Reading…")}</span>
            </span>
          </span>
          <span className="hs-cell">
            <span>Price per share</span>
            <strong>{s ? <Num value={n7(s.nav_per_share)} digits={4} prefix="$" /> : wait}</strong>
          </span>
          <span className="hs-cell">
            <span>Leverage now</span>
            <strong>{live !== undefined ? <Num value={live} digits={2} suffix="×" /> : wait}</strong>
          </span>
          <span className="hs-cell">
            <span>XLM on Reflector</span>
            <strong>{s ? priceStr(px(s.collateral_price)) : wait}</strong>
          </span>
          <span className="hs-cell">
            <span>Band, then ripcord</span>
            <strong>{c ? `${n7(c.band_lo).toFixed(2)} to ${n7(c.band_hi).toFixed(2)}, ${n7(c.ripcord).toFixed(1)}×` : wait}</strong>
          </span>
          <span className="hs-cell">
            <span>Locked for open notes</span>
            <strong>{vault ? `${usd(n7(vault.locked), 0)} of ${usd(n7(vault.assets), 0)}` : wait}</strong>
          </span>
        </Link>
      </div>
    </section>
  );
}
