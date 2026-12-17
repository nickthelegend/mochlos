import { Notes, toUnits, type NoteQuote, type NoteTerms } from "@mochlos/sdk";
import { NET } from "./chain";
import { useLive } from "./store";

/** The board's standard terms: up to +10% in 1 day at 3x on 100 USDC notional. */
export const STANDARD = { up: true, lev: 3, cap: 10, tenor: 86_400, notional: 100 };

export function standardTerms(market: "XLM" | "GOLD"): NoteTerms {
  return { market, up: true, leverage: toUnits(STANDARD.lev), capBps: STANDARD.cap * 100, notional: toUnits(STANDARD.notional), tenorSeconds: STANDARD.tenor };
}

export const quoteKey = (t: NoteTerms) => `quote:${t.market}:${t.up}:${t.leverage}:${t.capBps}:${t.notional}:${t.tenorSeconds}`;

export async function readQuote(t: NoteTerms): Promise<NoteQuote> {
  return (await Notes.connect(NET)).quote(t);
}

export function useQuote(t: NoteTerms | null, refreshMs = 60_000) {
  return useLive(t ? quoteKey(t) : null, () => readQuote(t as NoteTerms), refreshMs);
}
