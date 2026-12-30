import type { ReactNode } from "react";

/** The column a table is about. */
const HOME = "Trade";

export function Table({ head, rows, label, compact }: { head: string[]; rows: [string, ...ReactNode[]][] | string[][]; label: string; compact?: boolean }) {
  return (
    <div className="card compare">
      <div className="compare-scroll" tabIndex={compact ? undefined : 0} role="region" aria-label={compact ? label : `${label}, scrolls sideways on small screens`}>
        <table>
          <thead>
            <tr>
              {head.map((h, i) => (
                <th scope="col" key={h || i} className={h === HOME ? "hl" : ""}>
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
                  <td key={i} className={head[i + 1] === HOME ? "hl" : ""}>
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
