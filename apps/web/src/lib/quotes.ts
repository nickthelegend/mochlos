import { ASSETS, Notes, toUnits, type AssetKind, type NoteQuote, type NoteTerms } from "@mochlos/sdk";
import { NET } from "./chain";
import { useLive } from "./store";

/** The terms the board quotes on every market: up, in 1 day, at 3x, on 100 USDC. The cap fits how much each kind moves. */
export const STANDARD = { up: true, lev: 3, tenor: 86_400, notional: 100, cap: { etf: 3, stock: 3, crypto: 10, metal: 5, fx: 2 } as Record<AssetKind, number> };

export function standardTerms(market: string): NoteTerms {
  const kind = ASSETS.find((a) => a.id === market)!.kind;
  return { market, up: true, leverage: toUnits(STANDARD.lev), capBps: STANDARD.cap[kind] * 100, notional: toUnits(STANDARD.notional), tenorSeconds: STANDARD.tenor };
}

export const quoteKey = (t: NoteTerms) => `quote:${t.market}:${t.up}:${t.leverage}:${t.capBps}:${t.notional}:${t.tenorSeconds}`;

export async function readQuote(t: NoteTerms): Promise<NoteQuote> {
  return (await Notes.connect(NET)).quote(t);
}

export function useQuote(t: NoteTerms | null, refreshMs = 60_000) {
  return useLive(t ? quoteKey(t) : null, () => readQuote(t as NoteTerms), refreshMs);
}

export interface BoardRow {
  market: string;
  quote?: NoteQuote;
  error?: string;
}

/** The contract's own quote for the standard terms on every market, read together. */
export function useBoard() {
  return useLive(
    "board",
    () =>
      Promise.all(
        ASSETS.map(async (a): Promise<BoardRow> => {
          try {
            return { market: a.id, quote: await readQuote(standardTerms(a.id)) };
          } catch (e) {
            return { market: a.id, error: (e as Error).message };
          }
        }),
      ),
    60_000,
  );
}
