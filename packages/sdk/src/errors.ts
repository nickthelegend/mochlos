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
  1: "Reflector price is stale: the fund will not act on it",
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
  2: "Reflector price is stale: no notes are sold on it",
  3: "Terms out of range",
  4: "The writer vault cannot lock this payout",
  5: "The premium went above your maximum",
  6: "The note has not expired",
  7: "Already settled",
  8: "Reflector has no price for the expiry yet",
  9: "Bad amount",
  10: "That USDC is locked behind open notes",
  11: "Unknown note",
  12: "Market is switched off",
};

export const DESK_ERRORS: Record<number, string> = {
  1: "Desk does not trade this token",
  2: "Reflector price is stale: the desk will not trade",
  3: "Nothing sent to swap",
  4: "Slippage",
  5: "Desk inventory too low",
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

/** Why a transaction that simulated fine was refused in its ledger, from the network's own diagnostic events. */
export function whyRefused(events: unknown[] | undefined, errors: Record<number, string>): MochlosError {
  const raw = (events ?? []).map((e) => JSON.stringify(e)).join("\n");
  const last = raw.slice(raw.lastIndexOf('"host_fn_failed"'));
  const code = /"error":\{"contract":(\d+)\}/.exec(last)?.[1];
  if (code) return explain(`Error(Contract, #${code})`, errors);
  // a price published in between lives under a key the simulation could not have declared
  if (/"error":\{"storage":"exceeded_limit"\}/.test(last)) return new MochlosError("The price moved while this was being sent. Nothing changed; try again.", undefined, raw);
  return new MochlosError("Testnet refused this transaction. Nothing changed; try again.", undefined, raw);
}

export function explain(e: unknown, errors: Record<number, string>): MochlosError {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e);
  const m = /Error\(Contract, #(\d+)\)/.exec(raw);
  if (m) {
    const code = Number(m[1]);
    const msg = BLEND_ERRORS[code] ?? errors[code] ?? (code === NO_TRUSTLINE ? "This account has no USDC trustline, so it cannot be paid" : undefined) ?? `contract error #${code}`;
    return new MochlosError(msg, code, raw);
  }
  if (/insufficient|underfunded|balance/i.test(raw) && /trustline|resulting balance/i.test(raw)) {
    return new MochlosError("Not enough balance (or no trustline) for this transfer", undefined, raw);
  }
  return new MochlosError(raw.split("\n")[0].slice(0, 300), undefined, raw);
}
