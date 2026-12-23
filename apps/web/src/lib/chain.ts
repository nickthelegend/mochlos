/**
 * Every live read the app makes. All of it is Stellar testnet: Soroban RPC
 * simulations through @mochlos/sdk, Horizon for classic balances, and
 * getEvents for the fund / notes event log. Nothing here is mocked.
 */
import {
  assetToken,
  bandState,
  borrowApr,
  borrowed,
  ContractHandle,
  DAY_TAPE,
  fromUnits,
  Fund,
  funds,
  isShare,
  loanCosts,
  Notes,
  poolOf,
  PriceFeed,
  rpcServer,
  StressLens,
  supplied,
  TESTNET,
  tokenBalance,
  tradeRoom,
  utilization,
  type BandState,
  type CrankView,
  type FundConfig,
  type FundInfo,
  type FundSnapshot,
  type LoanCosts,
  type Note,
  type PricePoint,
  type Reserve,
  type StressSetup,
  type VaultState,
} from "@mochlos/sdk";
import { Horizon } from "@stellar/stellar-sdk";
import { useLive } from "./store";

export const NET = TESTNET;
/** Every fund: stocks and ETFs, then crypto and gold, then the first version. */
export const FUNDS: FundInfo[] = funds(NET);
/** The set the app leads with: cranks pay, drift is re-centred on a schedule. */
export const LIVE_FUNDS = FUNDS.filter((f) => f.version === 2);
/** What Mochlos is for: leveraged stocks and ETFs. */
export const STOCK_FUNDS = LIVE_FUNDS.filter((f) => isShare(f.assetId));
export const COIN_FUNDS = LIVE_FUNDS.filter((f) => !isShare(f.assetId));
/** The first set of contracts, still live and redeemable. */
export const FIRST_FUNDS = FUNDS.filter((f) => f.version === 1);
export const fundByKey = (key?: string) => FUNDS.find((f) => f.key === key?.toUpperCase());

export interface FundView {
  info: FundInfo;
  snap?: FundSnapshot;
  cfg?: FundConfig;
  /** What a crank would do and pay right now. */
  crank?: CrankView;
  state?: BandState | "wind-down";
  error?: string;
}

export async function readFund(info: FundInfo): Promise<FundView> {
  try {
    const f = await Fund.connect(NET, info);
    const [snap, cfg, crank] = await Promise.all([f.snapshot(), f.config(), f.crank()]);
    const state = snap.wind_down ? "wind-down" : bandState(snap, cfg);
    return { info, snap, cfg, crank, state };
  } catch (e) {
    return { info, error: (e as Error).message };
  }
}

export const readFunds = () => Promise.all(FUNDS.map(readFund));

export function useFunds() {
  return useLive("funds", readFunds, 30_000);
}

// ---------------------------------------------------------------- Blend pool

export interface ReserveView {
  asset: string;
  symbol: FundInfo["assetId"] | "USDC";
  cFactor: number;
  lFactor: number;
  util: number;
  borrowApr: number;
  supplied: number;
  borrowed: number;
}

type PoolName = "stocks" | "coins" | "first";
/** The reserves of our three Blend pools. */
export type Pools = Record<PoolName, ReserveView[]>;
const poolName = (info: FundInfo): PoolName => (info.version === 1 ? "first" : isShare(info.assetId) ? "stocks" : "coins");

const RESERVES: Record<PoolName, { of: Pick<FundInfo, "version" | "assetId">; holds: ReserveView["symbol"][] }> = {
  stocks: { of: { version: 2, assetId: "SPY" }, holds: ["USDC", "SPY", "QQQ", "NVDA"] },
  coins: { of: { version: 2, assetId: "XLM" }, holds: ["USDC", "XLM", "BTC", "ETH", "GOLD"] },
  first: { of: { version: 1, assetId: "XLM" }, holds: ["USDC", "XLM", "GOLD"] },
};

async function readPool(name: PoolName): Promise<ReserveView[]> {
  const h = await ContractHandle.connect(NET, poolOf(NET, RESERVES[name].of), {});
  return Promise.all(
    RESERVES[name].holds.map(async (symbol) => {
      const asset = assetToken(NET, symbol)!;
      const r = await h.read<Reserve>("get_reserve", { asset });
      return { asset, symbol, cFactor: r.config.c_factor / 1e7, lFactor: r.config.l_factor / 1e7, util: fromUnits(utilization(r)), borrowApr: fromUnits(borrowApr(r)), supplied: fromUnits(supplied(r)), borrowed: fromUnits(borrowed(r)) };
    }),
  );
}

export async function readPools(): Promise<Pools> {
  const [stocks, coins, first] = await Promise.all([readPool("stocks"), readPool("coins"), readPool("first")]);
  return { stocks, coins, first };
}

export function usePools() {
  return useLive("pools", readPools, 60_000);
}

export const collateralSymbol = (info: FundInfo): ReserveView["symbol"] => (info.long ? info.assetId : "USDC");
export const debtSymbol = (info: FundInfo): ReserveView["symbol"] => (info.long ? "USDC" : info.assetId);

/** The reserve a fund borrows from. */
export function borrowReserve(info: FundInfo, pools?: Pools) {
  return pools?.[poolName(info)].find((r) => r.symbol === debtSymbol(info));
}

/** The largest buy and redeem the swap desk and Blend can take right now; nobody is offered more. */
export function useRoom(info?: FundInfo) {
  return useLive(info ? `room:${info.key}` : null, () => tradeRoom(NET, info!), 30_000);
}

/** Leverage (magnitude) at which Blend would liquidate this fund's position. */
export function liquidationLeverage(info: FundInfo, pools?: Pools): number | undefined {
  const c = pools?.[poolName(info)].find((r) => r.symbol === collateralSymbol(info));
  const d = borrowReserve(info, pools);
  if (!c || !d) return undefined;
  const r = c.cFactor * d.lFactor; // max debt / collateral value
  return info.long ? 1 / (1 - r) : r / (1 - r);
}

// ---------------------------------------------------------------- stress tape

export interface StressTape {
  setup: StressSetup;
  /** Oldest first: the real prices the replay runs on. A new feed starts with few. */
  tape: PricePoint[];
  /** What a loan pays on this pool today: interest, and Blend's auction when it breaks. */
  costs: LoanCosts;
}

/** The fund's own rules and the last hours of its price (up to 22) from the stress contract, and its Blend pool's costs. */
export function useStressTape(info?: FundInfo) {
  return useLive<StressTape>(
    info ? `stress:${info.key}` : null,
    async () => {
      const lens = await StressLens.connect(NET);
      const [setup, tape, costs] = await Promise.all([lens.setup(info!.id), lens.tape(info!.id, DAY_TAPE), loanCosts(NET, info!)]);
      return { setup, tape, costs };
    },
    900_000,
  );
}

// ---------------------------------------------------------------- oracle

export interface OracleView {
  market: string;
  last: PricePoint | null;
  history: PricePoint[];
}

export async function readOracle(market: string): Promise<OracleView> {
  const r = await PriceFeed.of(NET, market);
  const [last, history] = await Promise.all([r.last(), r.history(20)]);
  return { market, last, history };
}

export function useOracle(market: string | null) {
  return useLive(market ? `oracle:${market}` : null, () => readOracle(market!), 60_000);
}

// ---------------------------------------------------------------- notes + vault

export interface NotesConfig {
  margin_bps: number;
  max_age: bigint;
  min_tenor: bigint;
  max_tenor: bigint;
  max_leverage: bigint;
}

export interface NotesBook {
  vault: VaultState;
  config: NotesConfig;
  open: Note[];
  all: Note[];
  nextId: bigint;
}

export async function readNotesBook(): Promise<NotesBook> {
  const n = await Notes.connect(NET);
  const [vault, config, nextId, openIds] = await Promise.all([n.vault(), n.h.read<NotesConfig>("config"), n.nextId(), n.openNotes()]);
  const ids: bigint[] = [];
  const first = nextId > 60n ? nextId - 60n : 1n;
  for (let i = first; i < nextId; i++) ids.push(i);
  const all = (
    await Promise.all(
      ids.map((id) =>
        n.note(id).then(
          (x) => x,
          () => null,
        ),
      ),
    )
  ).filter((x): x is Note => x !== null);
  const openSet = new Set(openIds.map((x) => String(x)));
  const open = all.filter((x) => openSet.has(String(x.id)));
  return { vault, config, open, all: all.sort((a, b) => Number(b.id - a.id)), nextId };
}

export function useNotesBook() {
  return useLive("notes", readNotesBook, 30_000);
}

// ---------------------------------------------------------------- account

export interface Holdings {
  address: string;
  funded: boolean;
  xlm: number;
  usdcTrust: boolean;
  usdc: bigint;
  shares: Record<string, bigint>;
  lpShares: bigint;
  noteIds: bigint[];
}

/** Soroban RPC answers a missing account inside a 200 JSON-RPC reply, so an unfunded check doesn't log a 404. */
export async function accountExists(address: string) {
  try {
    await rpcServer(NET).getAccount(address);
    return true;
  } catch (e) {
    if (/not found/i.test((e as Error).message)) return false;
    throw e;
  }
}

export async function readHoldings(address: string): Promise<Holdings> {
  const horizon = new Horizon.Server(NET.horizonUrl);
  let funded = true;
  let xlm = 0;
  let usdcTrust = false;
  try {
    if (!(await accountExists(address))) throw Object.assign(new Error("not found"), { response: { status: 404 } });
    const acc = await horizon.loadAccount(address);
    for (const b of acc.balances) {
      if (b.asset_type === "native") xlm = Number(b.balance);
      if ("asset_code" in b && b.asset_code === "USDC") usdcTrust = true;
    }
  } catch (e) {
    if ((e as { response?: { status?: number } }).response?.status === 404 || /not ?found/i.test((e as Error).message)) funded = false;
    else throw e;
  }
  const usdc = funded && usdcTrust ? await tokenBalance(NET, NET.d.token_USDC, address).catch(() => 0n) : 0n;
  const shares: Record<string, bigint> = {};
  await Promise.all(
    FUNDS.map(async (info) => {
      shares[info.key] = funded ? await (await Fund.connect(NET, info)).balance(address).catch(() => 0n) : 0n;
    }),
  );
  const notes = await Notes.connect(NET);
  const [lpShares, noteIds] = funded ? await Promise.all([notes.lpShares(address).catch(() => 0n), notes.notesOf(address).catch(() => [])]) : [0n, []];
  return { address, funded, xlm, usdcTrust, usdc: BigInt(usdc), shares, lpShares: BigInt(lpShares), noteIds: noteIds.map((x) => BigInt(x)) };
}

export function useHoldings(address?: string) {
  return useLive(address ? `holdings:${address}` : null, () => readHoldings(address as string), 30_000);
}
