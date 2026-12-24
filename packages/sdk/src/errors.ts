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

export const TRADE_ERRORS: Record<number, string> = {
  1: "This ticker isn't traded here",
  2: "New positions are stopped for now. Closing always works.",
  3: "The stake has to be between 1 and 100,000 USDC",
  4: "That leverage isn't offered for this ticker",
  5: "These prices don't fit together: check the limit, the take profit and the stop loss",
  6: "Ten orders and positions are the most one account can have",
  7: "The pool has no room for this size right now. Try a smaller one.",
  8: "There is no position with this number",
  9: "This can't be done in the state it is in",
  10: "It is closing already",
  11: "That share can't be closed. At least 0.50 USDC of stake has to stay, or close all of it.",
  12: "Its price can still come",
  13: "Its price didn't come in time",
  14: "That isn't the first price after the order",
  15: "That price is too old, or its time is still to come",
  16: "A price from somebody who isn't one of the three reporters",
  17: "The same reporter twice",
  18: "The third reporter may still answer",
  19: "The exchanges don't agree on a price right now",
  20: "The price isn't there yet",
  21: "The two prices of a liquidation have to be 10 to 60 seconds apart",
  22: "Bad amount",
  23: "Your last request to the pool is still waiting for its price",
  24: "Nothing was asked of the pool",
  25: "Shares can leave an hour after the last deposit",
  26: "Nothing is owed to this account",
  27: "This account can't receive USDC yet. It needs an open USDC trustline with room in it.",
  28: "Bad market settings",
  29: "No new price keys are announced, or the stock feed names others by now",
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
  // or the call has more to do by now than in the simulation
  if (/"error":\{"(storage|budget)":"exceeded_limit"\}/.test(last) || /resources? exceeds amount specified|instructions exceeds amount specified/.test(raw)) return new MovedError(raw);
  return new MochlosError("Testnet refused this transaction. Nothing changed; try again.", undefined, raw);
}

/** Testnet has no room for a question or a transaction right now. Nothing was sent. */
export class BusyError extends MochlosError {
  constructor(raw: string) {
    super("Testnet is busy. Try again in a moment.", undefined, raw);
  }
}

const CODES: unknown[] = [-32000, -32004], HTTP: unknown[] = [429, 502, 503, 504];

/**
 * The server turned a question away: its code says so, its HTTP status, or its words ("preflight queue full; retry later", "surpassed queue
 * limit"). Or a transaction: `sendOnce` says TRY_AGAIN_LATER only when nothing can land. A number in a text never does, and what a contract
 * answered is an answer: "Error(Contract, #503)".
 */
export function isBusy(e: unknown): boolean {
  if (e instanceof BusyError) return true;
  const { code, message, response } = (typeof e === "string" ? { message: e } : (e ?? {})) as { code?: unknown; message?: unknown; response?: { status?: unknown } };
  const text = String(message ?? "");
  if (/Error\(\w+, /.test(text)) return false;
  return CODES.includes(code) || HTTP.includes(response?.status) || /queue full|queue limit|retry later|TRY_AGAIN_LATER/i.test(text);
}

export function explain(e: unknown, errors: Table, tableOf?: TableOf): MochlosError {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e);
  if (isBusy(e)) return e instanceof BusyError ? e : new BusyError(raw);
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
