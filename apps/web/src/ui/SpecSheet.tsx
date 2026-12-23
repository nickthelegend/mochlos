/** Component 5: ruled parameter / contract sheet with copy + explorer links and a drafting title block. */
import type { ReactNode } from "react";
import { contractUrl, oldNotes, REFLECTOR } from "@mochlos/sdk";
import { FIRST_FUNDS, LIVE_FUNDS, NET } from "../lib/chain";
import { fundName } from "./FundPlate";
import { IconExternal } from "./icons";
import { CopyButton, Shimmer } from "./primitives";

export interface SpecRow {
  label: string;
  value?: ReactNode;
  /** Contract or account id: shown short with copy + stellar.expert link. */
  id?: string;
  account?: boolean;
  loading?: boolean;
}
export interface SpecGroup {
  head: string;
  rows: SpecRow[];
}

export function SpecSheet({ groups, title, note }: { groups: SpecGroup[]; title?: string; note?: ReactNode }) {
  return (
    <section className="card spec" aria-label={title ?? "Parameters and contracts"}>
      {title && <h3 className="card-title">{title}</h3>}
      <div className="spec-cols">
        {groups.map((g) => (
          <div className="spec-group" key={g.head}>
            <h4 className="spec-head">{g.head}</h4>
            <dl>
              {g.rows.map((r) => (
                <div className="spec-row" key={r.label}>
                  <dt>{r.label}</dt>
                  <dd>
                    {r.loading ? (
                      <Shimmer w={90} />
                    ) : r.id ? (
                      <span className="spec-id">
                        <span className="mono">{`${r.id.slice(0, 4)}…${r.id.slice(-5)}`}</span>
                        <CopyButton text={r.id} label={`Copy ${r.label}`} />
                        <a className="icon-btn" href={r.account ? `${NET.explorer}/account/${r.id}` : contractUrl(NET, r.id)} target="_blank" rel="noreferrer" aria-label={`${r.label} on stellar.expert`}>
                          <IconExternal size={16} />
                        </a>
                      </span>
                    ) : (
                      <span className="mono">{r.value}</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      {note && <p className="footnote">{note}</p>}
    </section>
  );
}

/** Every deployed contract, from packages/sdk/src/deployment.ts. */
export function deploymentGroups(): SpecGroup[] {
  const d = NET.d;
  return [
    { head: "Funds", rows: LIVE_FUNDS.map((f) => ({ label: `${fundName(f)} (${f.symbol})`, id: f.id })) },
    {
      head: "Notes and helpers",
      rows: [
        { label: "Notes and writer vault", id: d.notes },
        ...(oldNotes(NET) ? [{ label: "First notes and vault (settles, pays out)", id: oldNotes(NET) }] : []),
        { label: "Stress replay (reads only)", id: d.stress },
        { label: "Lens (reads only)", id: d.lens },
        { label: "Swap desk, stocks", id: d.stock_desk },
        { label: "Swap desk, crypto and gold", id: d.v2_desk },
        { label: "Deployer and admin", id: d.admin, account: true },
      ],
    },
    {
      head: "Blend v2, our own instance",
      rows: [
        { label: "Pool: USDC, SPY, QQQ, NVDA", id: d.stock_pool },
        { label: "Pool: USDC, XLM, BTC, ETH, GOLD", id: d.v2_pool },
        { label: "Pool factory", id: d.poolFactory },
        { label: "Backstop", id: d.backstop },
        { label: "Emitter", id: d.emitter },
        { label: "Comet LP (backstop token)", id: d.comet },
      ],
    },
    {
      head: "Prices",
      rows: [
        { label: "Our stock feed", id: d.stockFeed },
        { label: "Reflector crypto feed", id: REFLECTOR.external },
        { label: "Reflector currency and metal feed", id: REFLECTOR.fx },
        { label: "Adapter for the stock pool (no admin)", id: d.stock_adapter },
        { label: "Adapter for the other pool (no admin)", id: d.v2_adapter },
      ],
    },
    {
      head: "Tokens",
      rows: [
        { label: "USDC (Circle testnet)", id: d.token_USDC },
        { label: "XLM (native)", id: d.token_XLM },
        ...(["SPY", "QQQ", "NVDA", "BTC", "ETH", "GOLD"] as const).map((t) => ({ label: `${t}, our test token`, id: d[`token_${t}`] })),
      ],
    },
    {
      head: "First version, still live",
      rows: [...FIRST_FUNDS.map((f) => ({ label: `${fundName(f)} fund`, id: f.id })), { label: "Pool", id: d.pool }, { label: "Swap desk", id: d.desk }, { label: "Adapter", id: d.oracleAdapter }],
    },
  ];
}
