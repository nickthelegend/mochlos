/** Everything one owner has with the trading contract, for the terminal and for the portfolio. */
import { useRef, useState } from "react";
import { TradeWhy } from "@mochlos/sdk";
import { useHoldings } from "../lib/chain";
import { useActs, useDesk, useHelper, useMarkets, useMine, useOwed, usePast, useReceipts, withRules } from "../lib/desk";
import { n7 } from "../lib/format";
import { now } from "../lib/ticks";
import { blankMarket } from "../lib/trade";
import { useWallet } from "../lib/wallet";

export function useTrading() {
  const { address } = useWallet();
  const came = useRef(now());
  const [seen, setSeen] = useState<bigint>();
  const desk = useDesk();
  const markets = useMarkets();
  const mine = useMine(address).data;
  const past = usePast(address, mine).data;
  const receipts = useReceipts(address, [...(mine ?? []), ...(past ?? [])].map((p) => `${p.id}${p.state}${p.closing_bps}`).join());
  const acts = useActs();
  const owed = useOwed(address);
  const usdc = useHoldings(address).data?.usdc;
  useHelper(mine ?? [], acts);
  const rules = (id: string) => withRules(markets?.find((m) => m.id === id) ?? blankMarket(id), desk.data);
  const last = past?.[0];
  return {
    desk: desk.data,
    deskError: desk.error,
    markets,
    mine,
    past,
    receipts,
    acts,
    owed: { usdc: owed.data, done: owed.reload },
    purse: usdc === undefined ? undefined : n7(usdc),
    rules,
    /** The last one that ended while this page was open, until it has been seen. */
    ended: last && Number(last.ended) > came.current && last.id !== seen && last.why !== TradeWhy.Cancelled ? last : undefined,
    seen: () => setSeen(last?.id),
  };
}
export type Trading = ReturnType<typeof useTrading>;
