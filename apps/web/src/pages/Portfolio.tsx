/** Everything one wallet has here: money, trades, the pool, tokens and notes. */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useStake } from "../desk/AccountPanel";
import { PoolForm } from "../desk/PoolForm";
import { useLiquidity, usePool } from "../desk/pool";
import { Records } from "../desk/Records";
import { outcome } from "../desk/position";
import { useTrading } from "../desk/useTrading";
import { useBoard } from "../lib/board";
import { FUNDS, useFunds, useHoldings, useNotesBook } from "../lib/chain";
import { n7, num, signedUsd, usd } from "../lib/format";
import { useMedia } from "../lib/motion";
import { POOLS } from "../lib/ticks";
import { tradePath } from "../lib/trade";
import { useWallet } from "../lib/wallet";
import { Dialog } from "../ui/Dialog";
import { fundTitle } from "../ui/FundPlate";
import { MarketMark, Row, tone, Wait } from "../ui/kit";
import { Markets } from "../ui/Markets";
import { Big, Head, Page, PANEL, WRAP } from "../ui/Page";

interface Thing {
  key: string;
  to: string;
  mark: string;
  name: string;
  amount: string;
  worth?: number;
}

export default function Portfolio() {
  const w = useWallet();
  const nav = useNavigate();
  const phone = useMedia("(max-width: 1023px)");
  const t = useTrading();
  const pool = useLiquidity();
  // what is still in the pool that was behind all markets, before each got its own
  const first = usePool().mine;
  const inPools = pool.mine === undefined || (POOLS && first === undefined) ? undefined : pool.mine + (POOLS ? first! : 0);
  const holdings = useHoldings(w.address).data;
  const funds = useFunds().data;
  const book = useNotesBook().data;
  const stake = useStake(t.mine, t.rules);
  const [form, setForm] = useState(false);
  const board = useBoard();
  const idle = !w.address || (t.mine?.length === 0 && t.past?.length === 0);

  const things: Thing[] = [];
  for (const f of FUNDS) {
    const held = n7(holdings?.shares[f.key] ?? 0n);
    if (!held) continue;
    const snap = funds?.find((v) => v.info.key === f.key)?.snap;
    things.push({ key: f.key, to: `/funds/${f.key}`, mark: f.assetId, name: fundTitle(f), amount: `${num(held, 4)} tokens`, worth: snap && held * n7(snap.nav_per_share) });
  }
  const vault = holdings ? n7(holdings.lpShares) : 0;
  if (vault) things.push({ key: "vault", to: "/vault/notes", mark: "USDC", name: "Notes vault", amount: `${num(vault, 2)} shares`, worth: book && vault * n7(book.vault.share_price) });
  const notes = book && holdings ? book.all.filter((n) => holdings.noteIds.some((id) => id === n.id)) : [];
  const held = things.every((x) => x.worth !== undefined) ? things.reduce((a, x) => a + x.worth!, 0) : undefined;

  const usdc = holdings && n7(holdings.usdc);
  const total = usdc === undefined || stake.left === undefined || inPools === undefined || held === undefined ? undefined : usdc + stake.left + inPools + held;
  const made = t.past?.reduce((a, p) => a + outcome(p), 0);

  return (
    <>
      <Page title="Portfolio">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
          <section aria-label="Total" className={`${PANEL} flex min-h-[236px] flex-col justify-between gap-6 p-7 max-lg:min-h-0 max-lg:p-5`}>
            <div className="text-[16px] text-t2">Total</div>
            <div className="flex flex-wrap items-end justify-between gap-5">
              <div>
                <Big>{!w.address ? "$0.00" : total === undefined ? <Wait w={300} /> : usd(total)}</Big>
                {w.address && made !== undefined ? (
                  <div className="num mt-2 text-[15px] text-t3">
                    Closed trades <span className={made ? tone(made) : "text-t1"}>{signedUsd(made)}</span>
                  </div>
                ) : null}
              </div>
              {w.address ? (
                <Link to="/trade" className="btn-cta inline-flex h-[52px] items-center justify-center px-8 text-[16px] max-lg:w-full">
                  Trade
                </Link>
              ) : (
                <div className="flex gap-2 max-lg:w-full">
                  <button type="button" className="btn-cta h-[52px] px-7 text-[16px] max-lg:flex-1 max-lg:px-3" disabled={w.connecting} onClick={() => void w.startBurner()}>
                    {w.connecting ? "Getting it…" : "Start with test money"}
                  </button>
                  <button type="button" className="btn-soft h-[52px] px-6 text-[16px]" onClick={() => w.openPanel(true)}>
                    Connect
                  </button>
                </div>
              )}
            </div>
          </section>
          <section aria-label="Wallet" className={`${PANEL} flex flex-col justify-between gap-5 p-7 max-lg:p-5`}>
            <div className="flex flex-col gap-2 [&>div]:text-[16px]">
              <Row k="Wallet" v={!w.address ? "--" : usdc === undefined ? "…" : usd(usdc)} />
              <Row k="In trades" v={!w.address ? "--" : stake.left === undefined ? "No price" : usd(stake.left)} />
              <Row k="Open PnL" v={w.address && t.mine?.length ? <span className={tone(stake.result)}>{stake.result === undefined ? "No price" : signedUsd(stake.result)}</span> : "--"} />
              <Row k={POOLS ? "Pools" : "Pool"} v={!w.address ? "--" : inPools === undefined ? "…" : usd(inPools)} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn-soft h-12 text-[15px]" disabled={w.connecting || w.wrongNetwork} onClick={() => void (w.address ? w.getUsdc() : w.startBurner())}>
                {w.connecting ? "Getting it…" : "Get test USDC"}
              </button>
              <button type="button" className="btn-soft h-12 text-[15px]" onClick={() => (POOLS ? nav("/earn") : setForm(true))}>
                {POOLS ? (inPools ? "Manage pools" : "Deposit to a pool") : pool.shares ? "Manage pool" : "Deposit to pool"}
              </button>
            </div>
          </section>
        </div>
      </Page>

      <div className={`ui ${WRAP} mt-4`}>
        {idle ? <Markets rows={board} most={6} /> : <Records
          only={["positions", "orders", "history"]}
          mine={t.mine}
          past={t.past}
          receipts={t.receipts}
          pick={(p) => nav(tradePath(p.ticker), { state: { position: String(p.id) } })}
          acts={t.acts}
          rules={t.rules}
          owed={t.owed}
          ended={t.ended}
          seen={t.seen}
          phone={phone}
          className="!rounded-[20px] max-h-[520px] min-h-[240px]"
        />}
        {things.length || notes.length ? (
          <section aria-label="Tokens and notes" className={`${PANEL} mt-4 overflow-hidden`}>
            <Head>Tokens and notes</Head>
            {things.map((x) => (
              <Link key={x.key} to={x.to} className="num flex min-h-16 items-center gap-3 border-t border-line/60 px-6 text-[15px] first-of-type:border-0 hover:bg-raised max-lg:px-4">
                <MarketMark id={x.mark} size={28} />
                <span className="font-medium">{x.name}</span>
                <span className="text-t3 max-sm:hidden">{x.amount}</span>
                <span className="ml-auto">{x.worth === undefined ? "…" : usd(x.worth)}</span>
              </Link>
            ))}
            {notes.map((n) => (
              <Link key={String(n.id)} to={`/notes/${n.market}?note=${n.id}`} className="num flex min-h-16 items-center gap-3 border-t border-line/60 px-6 text-[15px] hover:bg-raised max-lg:px-4">
                <MarketMark id={n.market} size={28} />
                <span className="font-medium">
                  {n.market} {n.up ? "up" : "down"}
                </span>
                <span className="text-t3">Note {String(n.id)}</span>
                <span className="ml-auto text-t2">{n.settled ? "Settled" : "Open"}</span>
              </Link>
            ))}
          </section>
        ) : null}
      </div>
      <Dialog open={form} onClose={() => setForm(false)} label="Liquidity pool">
        <div className="px-5 pb-5 pt-1">
          <PoolForm desk={pool.desk} holdings={holdings} onDone={pool.reload} start={pool.shares ? "withdraw" : "deposit"} />
        </div>
      </Dialog>
    </>
  );
}
