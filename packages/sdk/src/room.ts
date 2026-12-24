/**
 * How big a trade a fund can take right now. A buy moves its whole exposure through the swap desk and borrows part of it
 * from Blend, so whichever has less left sets the largest size. Nothing here is a rule of ours: both are read from chain.
 */
import { assetToken } from "./assets.js";
import { borrowed, supplied, type Reserve } from "./blend.js";
import { ContractHandle } from "./chain.js";
import { DESK_ERRORS } from "./errors.js";
import { deskOf, poolOf, type FundInfo } from "./fund.js";
import type { MochlosNetwork } from "./network.js";

const ONE = 10_000_000n;
/** `pnpm verify` warns when the largest buy of a fund is under this many dollars: twice the app's largest one-tap size. */
export const RESTOCK_BELOW = 1_000;

export interface TradeRoom {
  /** The most USDC one buy can put in, 7 decimals. */
  buy: bigint;
  /** The most USDC worth of shares one redeem can take out, 7 decimals. */
  sell: bigint;
  /** What sets the largest buy. */
  limit: "desk" | "pool";
}

/** What the desk and the pool hold, in the tokens' own units. */
export interface Stock {
  /** The fund's asset on the desk. */
  asset: bigint;
  /** USDC on the desk. */
  usdc: bigint;
  /** How much of the asset the desk gives for 1 USDC. */
  perDollar: bigint;
  /** What Blend can still lend of the token this fund borrows. */
  lendable: bigint;
}

/** Room for one trade, one percent under the edge, because the price moves before it lands. */
export function roomFor(info: Pick<FundInfo, "long" | "target">, s: Stock): TradeRoom {
  const times = BigInt(Math.abs(info.target));
  const dollars = (amount: bigint) => (s.perDollar > 0n ? (amount * ONE) / s.perDollar : 0n);
  const edge = (x: bigint) => (x > 0n ? (x * 99n) / 100n : 0n);
  // a long takes the asset off the desk and borrows USDC for all but the buyer's own part; an inverse the other way round
  const desk = (info.long ? dollars(s.asset) : s.usdc) / times;
  const pool = info.long ? s.lendable / (times - 1n) : dollars(s.lendable) / times;
  return { buy: edge(desk < pool ? desk : pool), sell: edge((info.long ? s.usdc : dollars(s.asset)) / times), limit: desk <= pool ? "desk" : "pool" };
}

/** What the pool can still lend before it reaches the utilization Blend stops at. */
export function lendable(r: Reserve): bigint {
  const left = (supplied(r) * BigInt(r.config.max_util)) / ONE - borrowed(r);
  return left > 0n ? left : 0n;
}

/** What somebody has to supply so that the pool can lend `want`. 0: it can already. */
export function supplyFor(r: Reserve, want: bigint): bigint {
  const most = BigInt(r.config.max_util);
  return lendable(r) >= want ? 0n : ((borrowed(r) + want) * ONE + most - 1n) / most - supplied(r);
}

/** The largest buy and redeem `info` can take right now. */
export async function tradeRoom(net: MochlosNetwork, info: FundInfo): Promise<TradeRoom> {
  const token = assetToken(net, info.assetId)!;
  const dollar = assetToken(net, "USDC")!;
  const [desk, pool] = await Promise.all([ContractHandle.connect(net, deskOf(net, info), DESK_ERRORS), ContractHandle.connect(net, poolOf(net, info), {})]);
  const [asset, usdc, perDollar, debt] = await Promise.all([
    desk.read<bigint>("reserve", { token }),
    desk.read<bigint>("reserve", { token: dollar }),
    desk.read<bigint>("quote", { token_in: dollar, token_out: token, amount_in: ONE }),
    pool.read<Reserve>("get_reserve", { asset: info.long ? dollar : token }),
  ]);
  return roomFor(info, { asset: BigInt(asset), usdc: BigInt(usdc), perDollar: BigInt(perDollar), lendable: lendable(debt) });
}
