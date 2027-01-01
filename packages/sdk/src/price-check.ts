import { Address, hash, Keypair, nativeToScVal, StrKey, xdr } from "@stellar/stellar-sdk";
import { exchangeHours } from "./hours.js";
import { TESTNET } from "./network.js";
import { price } from "./format.js";
import { PriceFeed } from "./oracle.js";
import { connectTrade, TRADE, priceIn, type Tick, type TradeKeys } from "./trade.js";

/** The same as `message(at, prices)` of the trade contract. */
export function tickMessage(contract: string, at: number, prices: Record<string, bigint>): Buffer {
  const map = Object.entries(prices)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([t, p]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(t), val: nativeToScVal(p, { type: "i128" }) }));
  return Buffer.from(
    xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("mochlos_tick"), xdr.ScVal.scvBytes(hash(Buffer.from(TESTNET.passphrase))), new Address(contract).toScVal(), nativeToScVal(at, { type: "u64" }), xdr.ScVal.scvMap(map)]).toXDR(),
  );
}

/** Check the complete maps, including markets other than the one being displayed.
 * Never take the keys, contract address or an adjustment factor from the tick server.
 * `contract` is the one the tick is meant for: a tick is signed for one and worth nothing in another. */
export function verifiedTick(tick: Tick, keys: TradeKeys["now"], contract: string = TESTNET.d.trade): boolean {
  try {
    if (!Number.isSafeInteger(tick.at) || tick.at <= 0 || tick.at % TRADE.tick || keys.length < 3 || tick.reports.length !== keys.length) return false;
    if (new Set(keys.map(k => Buffer.from(k.key).toString("hex"))).size !== keys.length) return false;
    if (new Set(tick.reports.map(r => r.by)).size !== keys.length) return false;
    return tick.reports.every(r => {
      const key = keys.find(k => k.name === r.by);
      if (!key || !/^[0-9a-f]{128}$/i.test(r.sig)) return false;
      const signer = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(Buffer.from(key.key)));
      return signer.verify(tickMessage(contract, tick.at, r.prices), Buffer.from(r.sig, "hex"));
    });
  } catch {
    return false;
  }
}

export interface PriceSample { usd: number; at: number }
export const difference = (ours: number, outside: number) => 100 * (ours - outside) / outside;

export function fresh(p: PriceSample | undefined, now: number, maxAge: number): p is PriceSample {
  return !!p && Number.isFinite(p.usd) && p.usd > 0 && Number.isSafeInteger(p.at) && p.at <= now && now - p.at <= maxAge;
}

/** All times in seconds. A quote from before the opening bell cannot be used at the bell. */
export function comparePrices(ours: PriceSample | undefined, outside: PriceSample | undefined, now: number, maxAge: number = TRADE.fresh, outsideAge = 120) {
  if (!fresh(ours, now, maxAge) || !fresh(outside, now, outsideAge)) return;
  if ([now, ours.at, outside.at].some(t => exchangeHours(t * 1000) !== "open")) return;
  return difference(ours.usd, outside.usd);
}

// Largest observed absolute gap rounded up to a tenth of a percentage point (docs/PRICES.md).
export const PRICE_LIMIT = 0.4;
export const FEED_AGE = 600;
export const exceedsLimit = (gap: number | undefined) => gap !== undefined && Math.abs(gap) > PRICE_LIMIT;

export async function tradeSettings(contract?: string) {
  const trade = await connectTrade(TESTNET, undefined, contract);
  const [keys, markets] = await Promise.all([trade.keys(), trade.desk()]);
  return { keys: keys.now, tolerance: Object.fromEntries(markets.map(({ market }) => [market.ticker, market.tolerance_bps])) };
}

export async function feedSample(ticker: string): Promise<PriceSample | undefined> {
  const p = await (await PriceFeed.of(TESTNET, ticker)).last();
  if (p) return { at: Number(p.timestamp), usd: price(p.price) };
}

/** Use the signed continuous price. Unsigned share metadata must never hide a discrepancy. */
export function tickSample(tick: Tick, ticker: string, tolerance: number | undefined): PriceSample | undefined {
  if (tolerance === undefined) return;
  const p = priceIn(tick, ticker, tolerance);
  if (p) return { at: tick.at, usd: price(p.price) };
}
