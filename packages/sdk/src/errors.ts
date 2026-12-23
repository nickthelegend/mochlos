/** Readable errors for every Mochlos and Blend contract error code. */
export class MochlosError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly raw?: string,
  ) {
    super(message);
    this.name = "MochlosError";
  }
}

export const FUND_ERRORS: Record<number, string> = {
  1: "There is no fresh price: the fund does nothing on an old one",
  2: "The fund is winding down: no new shares",
  3: "Bad amount",
  4: "Slippage: the result is below your minimum",
  5: "Leverage is inside the band: nothing to rebalance",
  6: "Leverage is below the ripcord",
  7: "The fund is not winding down",
  8: "The position cannot cover this (insolvent at the current price)",
  9: "Not enough shares",
  10: "Allowance too low",
  11: "No position",
  12: "Bad fund config",
};

export const NOTES_ERRORS: Record<number, string> = {
  1: "Unknown market",
  2: "There is no fresh price: no notes are sold on an old one",
  3: "Terms out of range",
  4: "The writer vault cannot lock this payout",
  5: "The premium went above your maximum",
  6: "The note has not expired",
  7: "Already settled",
  8: "There is no price for the expiry yet",
  9: "Bad amount",
  10: "That USDC is locked behind open notes",
  11: "Unknown note",
  12: "Market is switched off",
  13: "Nothing is owed to this account",
  14: "This account can't receive USDC yet. It needs an open USDC trustline with room in it.",
  15: "That is too little for a single share of the vault",
  16: "A note can be refunded 7 days after its end, not sooner",
  17: "There is a price for this note: it can be settled",
};

export const DESK_ERRORS: Record<number, string> = {
  1: "Desk does not trade this token",
  2: "There is no fresh price: the desk does not trade on an old one",
  3: "Nothing sent to swap",
  4: "Slippage",
  5: "The swap desk ran short. Try a smaller amount.",
  6: "No flash-loan route primed",
  7: "Bad amount",
  8: "Same token",
};

/** Blend v2 pool errors a fund call can surface. */
const BLEND_ERRORS: Record<number, string> = {
  1205: "Blend: the position would be unhealthy",
  1206: "Blend: pool status does not allow this",
  1207: "Blend: not enough liquidity in the pool (utilisation)",
  1210: "Blend: invalid oracle price",
};

/** The USDC token contract's own refusal; no Mochlos error has this number. */
const NO_TRUSTLINE = 13;

type Table = Record<number, string>;
/** The error table of a contract by its id, when it is not the one that was called. */
export type TableOf = (contractId: string) => Table | undefined;

/** A failed simulation, with the network's events: they say which contract refused. */
export class Refused extends Error {
  constructor(
    message: string,
    readonly events?: unknown[],
  ) {
    super(message);
  }
}

/** The contract where error `code` started: every contract above it repeats the code, so the first to report it. */
function startedIn(events: unknown[] | undefined, code: number): string | undefined {
  for (const e of events ?? []) {
    const { event } = JSON.parse(JSON.stringify(e)) as { event?: { contract_id?: string; body?: { v0?: { topics?: { symbol?: string; error?: { contract?: number } }[] } } } };
    const [kind, what] = event?.body?.v0?.topics ?? [];
    if (kind?.symbol === "error" && what?.error?.contract === code) return event?.contract_id;
  }
  return undefined;
}

/**
 * The ledger moved on between the simulation and the transaction: a new price came in, or somebody else bought the note whose
 * number this one was to get. The transaction could only touch what the simulation had touched, so it failed. Nothing changed.
 */
export class MovedError extends MochlosError {
  constructor(raw: string) {
    super("Somebody else was faster, or the price moved. Nothing changed; try again.", undefined, raw);
  }
}

/** Why a transaction that simulated fine was refused in its ledger, from the network's own diagnostic events. */
export function whyRefused(events: unknown[] | undefined, errors: Table, tableOf?: TableOf): MochlosError {
  const raw = (events ?? []).map((e) => JSON.stringify(e)).join("\n");
  const last = raw.slice(raw.lastIndexOf('"host_fn_failed"'));
  const code = /"error":\{"contract":(\d+)\}/.exec(last)?.[1];
  if (code) return explain(new Refused(`Error(Contract, #${code})`, events), errors, tableOf);
  // a price published in between, or the next note's number, lives under a key the simulation could not have declared
  if (/"error":\{"storage":"exceeded_limit"\}/.test(last)) return new MovedError(raw);
  return new MochlosError("Testnet refused this transaction. Nothing changed; try again.", undefined, raw);
}

export function explain(e: unknown, errors: Table, tableOf?: TableOf): MochlosError {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e);
  const m = /Error\(Contract, #(\d+)\)/.exec(raw);
  if (m) {
    const code = Number(m[1]);
    const from = e instanceof Refused ? startedIn(e.events, code) : undefined;
    const table = (from && tableOf?.(from)) || errors;
    const msg = BLEND_ERRORS[code] ?? table[code] ?? (code === NO_TRUSTLINE ? "This account has no USDC trustline, so it cannot be paid" : undefined) ?? `contract error #${code}`;
    return new MochlosError(msg, code, raw);
  }
  if (/insufficient|underfunded|balance/i.test(raw) && /trustline|resulting balance/i.test(raw)) {
    return new MochlosError("Not enough balance (or no trustline) for this transfer", undefined, raw);
  }
  return new MochlosError(raw.split("\n")[0].slice(0, 300), undefined, raw);
}
