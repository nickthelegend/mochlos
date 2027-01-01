/** What a pool holds, what of it is behind trades, what it earned and what of it is theirs. */
import type { ReactNode } from "react";
import { signedPct, signedUsd, usd } from "../lib/format";
import { compact, fixed, tone, Wait } from "../ui/kit";
import { Big, PANEL, Stat } from "../ui/Page";
import type { usePool } from "./pool";

export const day = (at: number) => new Date(at * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Short: the numbers alone, and theirs only once they have any. */
export function PoolNumbers({ p, name, short = false, children }: { p: ReturnType<typeof usePool>; name: ReactNode; short?: boolean; children?: ReactNode }) {
  const { earned } = p, traded = !short && earned?.count ? earned : undefined;
  const share = p.worth && p.locked !== undefined ? Math.min(1, p.locked / p.worth) : undefined;
  const won = typeof p.put === "number" && p.mine !== undefined ? Math.round((p.mine - p.put) * 100) / 100 : undefined;
  return (
    <section aria-label="Liquidity pool" className={`${PANEL} flex min-w-0 flex-col justify-between gap-6 p-7 max-lg:gap-5 max-lg:p-5`}>
      <div>
        <div className="text-[16px] text-t2">{name}</div>
        <Big>{p.worth !== undefined ? `$${fixed(p.worth, 0)}` : p.error ? "--" : <Wait w={320} />}</Big>
      </div>
      <div>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-hover" role="meter" aria-label="Locked behind trades" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share === undefined ? undefined : Math.round(share * 100)}>
          {share ? <i className="rounded-full bg-accent" style={{ width: `max(10px, ${share * 100}%)` }} /> : null}
        </div>
        <div className="num mt-2 flex justify-between text-[14px] text-t3">
          <span>
            <span className="text-t1">{p.locked === undefined ? "--" : `$${fixed(p.locked, 0)}`}</span> locked behind trades
          </span>
          <span>
            <span className="text-t1">{p.worth === undefined || p.locked === undefined ? "--" : `$${fixed(p.worth - p.locked, 0)}`}</span> free
          </span>
        </div>
      </div>
      {children}
      <dl className="grid grid-cols-3 gap-6 max-lg:gap-3">
        <Stat k="Share price" v={p.price === undefined ? "--" : usd(p.price, 4)} sub={short || p.price === undefined ? undefined : `${signedPct(p.price - 1)} so far`} />
        <Stat k="Fees earned" v={p.fees === undefined || !earned ? "--" : usd(p.fees)} sub={traded && `since ${day(traded.since)}`} />
        <Stat k="Trades" v={earned ? fixed(earned.count, 0) : "--"} sub={traded && `$${compact(traded.size, 1)} in size`} />
      </dl>
      {short && !p.shares ? null : (
        <dl className="grid grid-cols-3 gap-6 border-t border-line pt-6 max-lg:gap-3 max-lg:pt-5" data-mine>
          <Stat k="Your deposit" v={p.shares === 0 ? usd(0) : typeof p.put === "number" ? usd(p.put) : "--"} />
          <Stat k="Worth now" v={p.mine === undefined ? "--" : usd(p.mine)} />
          <Stat k="You earned" v={won === undefined ? "--" : <span className={won ? tone(won) : ""}>{signedUsd(won)}</span>} />
        </dl>
      )}
    </section>
  );
}
