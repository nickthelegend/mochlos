/** Component 2: the rebalance band meter (full on detail/landing, mini in rows and plates). */
import type { BandState } from "@mochlos/sdk";

export interface GaugeProps {
  /** Live leverage magnitude (undefined = still reading). */
  value?: number;
  target: number;
  lo: number;
  hi: number;
  ripcord: number;
  /** Blend liquidation leverage (magnitude), from the pool's live factors. */
  liq?: number;
  inverse?: boolean;
  state?: BandState | "wind-down";
  staleFor?: string;
  size?: "full" | "mini";
  error?: boolean;
}

const sign = (inv?: boolean) => (inv ? "−" : "");

export function BandGauge({ value, target, lo, hi, ripcord, liq, inverse, state, staleFor, size = "full", error }: GaugeProps) {
  const min = Math.max(0, Math.floor(lo) - (size === "mini" ? 0.5 : 1));
  const max = size === "mini" ? Math.max(ripcord, hi) + 0.2 : Math.max(liq ?? ripcord + 0.8, ripcord + 0.4) + 0.5;
  const at = (v: number) => `${Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100))}%`;
  const w = (a: number, b: number) => `${(Math.max(0, Math.min(b, max) - Math.max(a, min)) / (max - min)) * 100}%`;
  const stale = state === "stale";
  const wind = state === "wind-down";
  const label = value === undefined ? (error ? "Leverage unavailable" : "Reading leverage…") : `Now ${sign(inverse)}${value.toFixed(2)}×`;
  const desc =
    value === undefined
      ? label
      : `Live leverage ${sign(inverse)}${value.toFixed(2)}×, band ${lo.toFixed(2)} to ${hi.toFixed(2)}, ripcord ${ripcord.toFixed(2)}${liq ? `, Blend liquidation ${liq.toFixed(2)}` : ""}`;

  if (size === "mini") {
    return (
      <span className={`gauge-mini ${stale ? "is-stale" : ""} ${wind ? "is-wind" : ""}`} role="img" aria-label={desc}>
        <span className="gm-band" style={{ left: at(lo), width: w(lo, hi) }} />
        <span className="gm-rip" style={{ left: at(ripcord), width: w(ripcord, max) }} />
        {value !== undefined && <span className="gm-needle" style={{ left: at(value) }} />}
      </span>
    );
  }

  return (
    <div className={`gauge ${stale ? "is-stale" : ""} ${wind ? "is-wind" : ""}`} role="img" aria-label={desc}>
      <div className="g-head">
        {stale && <span className="chip chip-warn">Oracle stale{staleFor ? ` ${staleFor}` : ""}</span>}
        {wind && <span className="chip chip-sand">Winding down · no new mints</span>}
      </div>
      <div className="g-track-wrap">
        {value !== undefined && (
          <span className="g-tag" style={{ left: at(value) }}>
            {label}
          </span>
        )}
        <div className="g-track">
          <span className="g-zone z-relever" style={{ left: at(min), width: w(min, lo) }} />
          <span className="g-zone z-band" style={{ left: at(lo), width: w(lo, hi) }} />
          <span className="g-zone z-delever" style={{ left: at(hi), width: w(hi, ripcord) }} />
          <span className="g-zone z-ripcord" style={{ left: at(ripcord), width: w(ripcord, max) }} />
          {liq !== undefined && <span className="g-liq" style={{ left: at(liq) }} />}
          {value !== undefined && <span className="g-needle" style={{ left: at(value) }} />}
        </div>
        <div className="g-ticks" aria-hidden="true">
          <span className="t-lo" style={{ left: at(lo) }}>{lo.toFixed(2)}</span>
          <span className="t-target" style={{ left: at(target) }}>
            {sign(inverse)}
            {target.toFixed(2)}× target
          </span>
          <span className="t-hi" style={{ left: at(hi) }}>{hi.toFixed(2)}</span>
          <span className="t-rip" style={{ left: at(ripcord) }}>
            ripcord {ripcord.toFixed(2)}
          </span>
          {liq !== undefined && (
            <span className="t-liq" style={{ left: at(liq) }}>
              Blend liq. {liq.toFixed(2)}
            </span>
          )}
        </div>
      </div>
      {value === undefined && <p className="g-wait">{label}</p>}
      <ul className="g-legend" aria-hidden="true">
        <li>
          <i className="z-relever" />
          adds below {lo.toFixed(2)}×
        </li>
        <li>
          <i className="z-band" />
          in its band
        </li>
        <li>
          <i className="z-delever" />
          sheds above {hi.toFixed(2)}×
        </li>
        <li>
          <i className="z-ripcord" />
          emergency
        </li>
      </ul>
    </div>
  );
}

export function stateLabel(s?: BandState | "wind-down") {
  switch (s) {
    case "in-band":
      return "In its band";
    case "relever":
      return "Below its band";
    case "delever":
      return "Above its band";
    case "ripcord":
      return "Emergency";
    case "stale":
      return "No fresh price: it waits";
    case "empty":
      return "Empty";
    case "wind-down":
      return "Winding down";
    default:
      return "Reading…";
  }
}

export function stateTone(s?: BandState | "wind-down"): "teal" | "warn" | "down" | "sand" | "plain" {
  if (s === "in-band") return "teal";
  if (s === "relever" || s === "delever" || s === "stale") return "warn";
  if (s === "ripcord") return "down";
  if (s === "wind-down" || s === "empty") return "sand";
  return "plain";
}

/** One line on a fund's state, counting a crank that is open and paid while the fund is still in its band. */
export function fundState(v: { state?: BandState | "wind-down"; crank?: { due: string } }): { text: string; tone: ReturnType<typeof stateTone> } {
  if (v.state === "in-band" && v.crank && v.crank.due !== "none") return { text: "Needs levelling", tone: "warn" };
  return { text: stateLabel(v.state), tone: stateTone(v.state) };
}
