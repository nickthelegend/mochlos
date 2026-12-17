/** Component 5: ruled parameter / contract sheet with copy + explorer links and a drafting title block. */
import type { ReactNode } from "react";
import { contractUrl, REFLECTOR } from "@mochlos/sdk";
import { NET } from "../lib/chain";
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

export function SpecSheet({ groups, title, rev = "TESTNET", note }: { groups: SpecGroup[]; title?: string; rev?: string; note?: ReactNode }) {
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
      <div className="spec-foot">
        {note && <p className="footnote">{note}</p>}
        <div className="title-block" aria-hidden="true">
          <span>MOCHLOS</span>
          <span>{NET.name.toUpperCase()}</span>
          <span>{rev}</span>
        </div>
      </div>
    </section>
  );
}

/** Every deployed contract, from packages/sdk/src/deployment.ts. */
export function deploymentGroups(): SpecGroup[] {
  const d = NET.d;
  return [
    {
      head: "Leverage funds",
      rows: [
        { label: "3× XLM fund (XLM3L)", id: d.fund_XLM3L },
        { label: "−2× XLM fund (XLM2S)", id: d.fund_XLM2S },
        { label: "2× Gold fund (GOLD2L)", id: d.fund_GOLD2L },
        { label: "Swap desk", id: d.desk },
      ],
    },
    {
      head: "Capped notes",
      rows: [
        { label: "Notes + writer vault", id: d.notes },
        { label: "USDC (Circle testnet SAC)", id: d.token_USDC },
        { label: "XLM (native SAC)", id: d.token_XLM },
        { label: "GOLD stand-in token", id: d.token_GOLD },
      ],
    },
    {
      head: "Blend v2 (our instance)",
      rows: [
        { label: "Lending pool", id: d.pool },
        { label: "Pool factory", id: d.poolFactory },
        { label: "Backstop", id: d.backstop },
        { label: "Emitter", id: d.emitter },
        { label: "Comet LP (backstop token)", id: d.comet },
      ],
    },
    {
      head: "Oracle",
      rows: [
        { label: "Reflector adapter (no admin)", id: d.oracleAdapter },
        { label: "Reflector external feed (XLM, USDC)", id: REFLECTOR.external },
        { label: "Reflector FX feed (XAU)", id: REFLECTOR.fx },
        { label: "Deployer / admin", id: d.admin, account: true },
      ],
    },
  ];
}
