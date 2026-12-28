/**
 * Every live read the app makes. All of it is Stellar testnet: Soroban RPC
 * simulations through @mochlos/sdk, Horizon for classic balances, and
 * getEvents for the fund / notes event log. Nothing here is mocked.
 */
import {
  assetToken,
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
  notesContracts,
  oldNotes,
  poolOf,
  PriceFeed,
  rpcServer,
  SECOND_NOTES_FROM,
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
import { reading } from "./bench";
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
  /** The feed has no price at all right now, so there is no reading. */
  unpriced?: boolean;
  error?: string;
}

export async function readFund(info: FundInfo): Promise<FundView> {
  try {
    const f = await Fund.connect(NET, info);
    const [snap, cfg, crank] = await Promise.all([f.snapshot(), f.config(), f.crank()]);
    return reading(info, snap, cfg, crank);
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
  /** The vault of the contract before this one. */
  old?: VaultState;
  config: NotesConfig;
  open: Note[];
  all: Note[];
}

/** A settled note never changes again, so it is read once. */
const done = new Map<bigint, Note>();
const readNote = (n: Notes) => async (id: bigint) => {
  const known = done.get(id);
  if (known) return known;
  const note = await n.note(id).catch(() => null);
  if (note?.settled) done.set(id, note);
  return note;
};

export async function readNotesBook(): Promise<NotesBook> {
  const read = async (contract: string) => {
    const n = await Notes.connect(NET, undefined, contract);
    const [vault, config, nextId, openIds] = await Promise.all([n.vault(), n.h.read<NotesConfig>("config"), n.nextId(), n.openNotes()]);
    const from = contract === NET.d.notes && oldNotes(NET) ? SECOND_NOTES_FROM : 1n;
    const ids = new Set(openIds.map((x) => BigInt(x)));
    for (let i = nextId - 60n > from ? nextId - 60n : from; i < nextId; i++) ids.add(i);
    const all = (await Promise.all([...ids].map(readNote(n)))).filter((x): x is Note => x !== null);
    return { vault, config, all, openIds };
  };
  const books = await Promise.all(notesContracts(NET).map(read));
  const all = books.flatMap((b) => b.all).sort((a, b) => Number(b.id - a.id));
  const open = new Set(books.flatMap((b) => b.openIds).map(String));
  return { vault: books[0].vault, old: books[1]?.vault, config: books[0].config, open: all.filter((x) => open.has(String(x.id))), all };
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
  /** Shares of the first vault. */
  oldShares: bigint;
  /** USDC of settled notes that this account couldn't receive. */
  owed: bigint;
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
  const mine = await Promise.all(
    notesContracts(NET).map(async (c) => {
      const n = await Notes.connect(NET, undefined, c);
      const [lp, ids, owed] = funded ? await Promise.all([n.lpShares(address).catch(() => 0n), n.notesOf(address).catch(() => []), n.owed(address).catch(() => 0n)]) : [0n, [], 0n];
      return { lp: BigInt(lp), ids: ids.map((x) => BigInt(x)), owed: BigInt(owed) };
    }),
  );
  return { address, funded, xlm, usdcTrust, usdc: BigInt(usdc), shares, lpShares: mine[0].lp, oldShares: mine[1]?.lp ?? 0n, owed: mine[0].owed, noteIds: mine.flatMap((m) => m.ids) };
}

export function useHoldings(address?: string) {
  return useLive(address ? `holdings:${address}` : null, () => readHoldings(address as string), 30_000);
}
