/**
 * What each exchange shows right now for the six tokenized stocks and ETFs (xStocks), as dollars for one share.
 *
 * All three are open to everybody, without a key. One round asks Kraken once, Gate six times, Solana once and Coinbase
 * three times: 11 calls in five minutes.
 *
 * Two things make their numbers comparable:
 * - Kraken quotes dollars, Gate quotes USDT, and Raydium's pools hold USDC. The last two are turned into dollars.
 * - Raydium trades the raw token. An xStock pays its dividends by a growing multiplier that is written into the token
 *   itself, so one raw SPYx is a little more than one share. Its price is divided by that multiplier. Kraken and Gate
 *   already quote one share.
 */
export const TICKERS = ["SPY", "QQQ", "NVDA", "AAPL", "TSLA", "GLD"] as const;
export type Ticker = (typeof TICKERS)[number];
export const EXCHANGES = ["KRAKEN", "GATE", "RAYDIUM"] as const;
export type Exchange = (typeof EXCHANGES)[number];

/** Dollars with 14 decimals, like everything in the contracts. */
export const ONE = 10n ** 14n;

export interface Scale { current: bigint; next: bigint; effective: number }
export const active = (s: Scale, at: number) => at >= s.effective ? s.next : s.current;

export interface Shown {
  /** Read with the pools, from the same Solana snapshot. */
  scales?: Partial<Record<Ticker, Scale>>;
  /** Unix seconds: when the exchange showed this, by its own clock. */
  at: number;
  prices: Partial<Record<Ticker, bigint>>;
  /** Tickers without a good price, and why. */
  left: Partial<Record<Ticker, string>>;
}

const said = (e: unknown) => (e as Error)?.message ?? String(e);

/** One question to a public server: its answer, and the time in its `date` header. The tests replay recorded answers. */
export type Ask = <T>(url: string, body?: unknown) => Promise<{ data: T; date: number }>;

export const ask: Ask = async <T>(url: string, body?: unknown) => {
  const host = new URL(url).host;
  const r = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8_000),
  }).catch((e: unknown) => {
    throw new Error(`${host} didn't answer (${said((e as { cause?: unknown })?.cause ?? e)})`);
  });
  if (!r.ok) throw new Error(`${host} said HTTP ${r.status}`);
  return { data: (await r.json()) as T, date: Math.floor(Date.parse(r.headers.get("date") ?? "") / 1000) };
};

/** "732.05" as 14 decimals, without going through a floating point number. */
export function decimal(text: string): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) throw new Error(`"${text}" is not a price`);
  return BigInt(m[1]!) * ONE + BigInt((m[2] ?? "").slice(0, 14).padEnd(14, "0"));
}

/** Halfway between the best offer to buy and the best offer to sell. A book wider than `widest` hundredths of a percent has no price. */
export function middle(bid: string | undefined, ask: string | undefined, widest = 200): bigint {
  if (!bid || !ask) throw new Error("nobody offers to buy or to sell");
  const b = decimal(bid), a = decimal(ask);
  if (b <= 0n || a < b) throw new Error(`bid ${bid} and ask ${ask} make no sense`);
  if ((a - b) * 10_000n > b * BigInt(widest)) throw new Error(`bid ${bid} and ask ${ask} are more than ${widest / 100}% apart`);
  return (a + b) / 2n;
}

export const times = (a: bigint, b: bigint) => (a * b) / ONE;
const over = (a: bigint, b: bigint) => (a * ONE) / b;

/** One price for each ticker; the ones that fail are left out with the reason. */
async function each(price: (t: Ticker) => Promise<bigint> | bigint, tickers: readonly Ticker[] = TICKERS): Promise<Pick<Shown, "prices" | "left">> {
  const out: Pick<Shown, "prices" | "left"> = { prices: {}, left: {} };
  await Promise.all(
    tickers.map(async (t) => {
      try {
        out.prices[t] = await price(t);
      } catch (e) {
        out.left[t] = said(e);
      }
    }),
  );
  if (!Object.keys(out.prices).length) throw new Error(out.left[tickers[0]!]);
  return out;
}

// ------------------------------------------------------------------ Kraken

interface KrakenTicker { error: string[]; result?: Record<string, { a: string[]; b: string[] }> }

async function kraken(ask: Ask, widest?: number): Promise<Shown> {
  const { data, date } = await ask<KrakenTicker>(`https://api.kraken.com/0/public/Ticker?asset_class=tokenized_asset&pair=${TICKERS.map((t) => `${t}xUSD`).join(",")}`);
  if (data.error.length) throw new Error(`Kraken: ${data.error.join(", ")}`);
  return { at: date, ...(await each((t) => middle(data.result?.[`${t}xUSD`]?.b[0], data.result?.[`${t}xUSD`]?.a[0], widest))) };
}

// ------------------------------------------------------------------ dollars

interface CoinbaseTicker { bid: string; ask: string }

/** What one USDT or USDC costs in dollars: Coinbase's book, or Kraken's while Coinbase doesn't answer. */
export async function dollars(coin: "USDT" | "USDC", ask: Ask): Promise<bigint> {
  const book = async (pair: string) => {
    const { data } = await ask<CoinbaseTicker>(`https://api.exchange.coinbase.com/products/${pair}/ticker`);
    return middle(data.bid, data.ask);
  };
  try {
    if (coin === "USDT") return await book("USDT-USD");
    const [usd, usdc] = await Promise.all([book("USDT-USD"), book("USDT-USDC")]);
    return over(usd, usdc);
  } catch (e) {
    try {
      const { data } = await ask<KrakenTicker>(`https://api.kraken.com/0/public/Ticker?pair=${coin}USD`);
      const t = Object.values(data.result ?? {})[0];
      return middle(t?.b[0], t?.a[0]);
    } catch (f) {
      throw new Error(`nobody says what ${coin} is worth: ${said(e)}; ${said(f)}`);
    }
  }
}

// ------------------------------------------------------------------ Gate

interface GateBook { current: number; bids: string[][]; asks: string[][] }

async function gate(ask: Ask, widest?: number): Promise<Shown> {
  const usdt = await dollars("USDT", ask);
  let at = Infinity;
  const shown = await each(async (t) => {
    const { data } = await ask<GateBook>(`https://api.gateio.ws/api/v4/spot/order_book?limit=1&currency_pair=${t}X_USDT`);
    const price = times(middle(data.bids[0]?.[0], data.asks[0]?.[0], widest), usdt);
    at = Math.min(at, Math.floor(data.current / 1000));
    return price;
  });
  return { at, ...shown };
}

// ------------------------------------------------------------------ Raydium

const RAYDIUM = "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const CLOCK = "SysvarC1ock11111111111111111111111111111111";
/** Each xStock's own token, and its deepest pool against USDC on Dec 23 2026. */
export const POOLS: Record<Ticker, { pool: string; mint: string }> = {
  SPY: { pool: "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE", mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" },
  QQQ: { pool: "GMjGLWzvK75LPetrgAmdeXnvxc4fUuQPwJxeQqTDU1aG", mint: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ" },
  NVDA: { pool: "49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6", mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh" },
  AAPL: { pool: "ApniVWuZbZoruTAJdyJcLBA4AVw4DKGdV5fHxo6qrAZT", mint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp" },
  TSLA: { pool: "8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF", mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB" },
  GLD: { pool: "78ReVNMLGRWmjtf2HmBoHUe2pRcsctXTTbxJnbhchyze", mint: "Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re" },
};
/** Solana's own public server, and another open one while that doesn't answer. */
const SOLANA = ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"];

export interface Account { owner: string; data: [string, string] }
/** All that is read from Solana: each ticker's pool and token, and the clock at the end. */
export const solanaKeys = (tickers: readonly Ticker[]) => [...tickers.flatMap((t) => [POOLS[t].pool, POOLS[t].mint]), CLOCK];
export const SOLANA_KEYS = solanaKeys(TICKERS);

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** A Solana address as the 32 bytes that stand in an account. */
export function base58(text: string): string {
  let n = 0n;
  for (const c of text) n = n * 58n + BigInt(ALPHABET.indexOf(c));
  return n.toString(16).padStart(64, "0");
}

/** USDC for one raw token, from the pool account: the square root of the price, with 64 binary digits after the point. */
export function poolPrice(pool: Buffer, mint: string): bigint {
  if (pool.length < 269 || pool.subarray(73, 105).toString("hex") !== base58(mint)) throw new Error("this isn't the pool we expect");
  const little = (from: number) => pool.readBigUInt64LE(from) + (pool.readBigUInt64LE(from + 8) << 64n);
  if (little(237) === 0n) throw new Error("the pool is empty");
  const root = little(253);
  const decimals = 14 + pool[233]! - pool[234]!;
  return (root * root * 10n ** BigInt(decimals)) >> 128n;
}

/** How many shares one raw token stands for, from the token itself (Token-2022's scaled amount, extension 25). */
export function scaleOf(mint: Buffer): Scale {
  for (let at = 166; at + 4 <= mint.length; ) {
    const type = mint.readUInt16LE(at), size = mint.readUInt16LE(at + 2);
    if (!type || at + 4 + size > mint.length) break;
    if (type === 25) {
      if (size !== 56) break;
      const current = mint.readDoubleLE(at + 36), next = mint.readDoubleLE(at + 52);
      const effective = Number(mint.readBigInt64LE(at + 44));
      if (![current, next].every(m => m > 0.001 && m < 1000) || !Number.isSafeInteger(effective)) break;
      return { current: BigInt(Math.round(current * 1e14)), next: BigInt(Math.round(next * 1e14)), effective };
    }
    at += 4 + size;
  }
  throw new Error("the token doesn't say how many shares it stands for");
}

export const sharesPerToken = (mint: Buffer, now: number) => active(scaleOf(mint), now);

export async function raydium(ask: Ask, _widest?: number, tickers: readonly Ticker[] = TICKERS): Promise<Shown> {
  const usdc = await dollars("USDC", ask);
  const keys = solanaKeys(tickers);
  const accounts = async (server: string) => {
    const { data } = await ask<{ error?: { message: string }; result?: { value: (Account | null)[] } }>(server, {
      jsonrpc: "2.0", id: 1, method: "getMultipleAccounts", params: [keys, { encoding: "base64", commitment: "confirmed" }],
    });
    if (!data.result) throw new Error(`Solana: ${data.error?.message ?? "no answer"}`);
    return data.result.value;
  };
  const all = await accounts(SOLANA[0]!).catch((e: unknown) => accounts(SOLANA[1]!).catch((f: unknown) => Promise.reject(new Error(`${said(e)}; ${said(f)}`))));
  const read = (key: string, owner: string) => {
    const a = all[keys.indexOf(key)];
    if (a?.owner !== owner) throw new Error(`${key} isn't there`);
    return Buffer.from(a.data[0], "base64");
  };
  const at = Number(read(CLOCK, "Sysvar1111111111111111111111111111111111111").readBigInt64LE(32));
  const scales: Shown["scales"] = {};
  const shown = await each((t) => {
    const scale = scales[t] = scaleOf(read(POOLS[t].mint, TOKEN_2022));
    return times(over(poolPrice(read(POOLS[t].pool, RAYDIUM), POOLS[t].mint), active(scale, at)), usdc);
  }, tickers);
  return { at, scales, ...shown };
}

const SOURCES: Record<Exchange, (ask: Ask, widest?: number) => Promise<Shown>> = { KRAKEN: kraken, GATE: gate, RAYDIUM: raydium };

/** Asks one exchange. Throws when it has no price at all, or when its clock is more than a minute off ours. `widest`: see `middle`. */
export async function look(exchange: Exchange, via: Ask = ask, now = Date.now() / 1000, widest?: number): Promise<Shown> {
  const shown = await SOURCES[exchange](via, widest);
  if (!(Math.abs(now - shown.at) < 60)) throw new Error(`${exchange}'s time is ${shown.at}, ours ${Math.floor(now)}`);
  return { ...shown, at: Math.min(shown.at, Math.floor(now)) };
}
