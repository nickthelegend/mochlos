/**
 * Every live read the app makes. All of it is Stellar testnet: Soroban RPC
 * simulations through @mochlos/sdk, Horizon for classic balances, and
 * getEvents for the fund / notes event log. Nothing here is mocked.
 */
import {
  assetToken,
  bandState,
  ContractHandle,
  DAY_TAPE,
  Fund,
  funds,
  Notes,
  poolOf,
  Reflector,
  rpcServer,
  StressLens,
  TESTNET,
  tokenBalance,
  type BandState,
  type CrankView,
  type FundConfig,
  type FundInfo,
  type FundSnapshot,
  type Note,
  type PricePoint,
  type StressSetup,
  type VaultState,
} from "@mochlos/sdk";
import { Horizon } from "@stellar/stellar-sdk";
import { useLive } from "./store";

export const NET = TESTNET;
/** Every fund, the current set first. */
export const FUNDS: FundInfo[] = funds(NET);
/** The set the app leads with: cranks pay, drift is re-centred on a schedule. */
export const LIVE_FUNDS = FUNDS.filter((f) => f.version === 2);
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
  symbol: "XLM" | "USDC" | "GOLD" | "BTC" | "ETH";
  cFactor: number;
  lFactor: number;
  util: number;
  borrowApr: number;
  supplied: number;
  borrowed: number;
}

interface RawReserve {
  config: { c_factor: number; l_factor: number; util: number; max_util: number; r_base: number; r_one: number; r_two: number; r_three: number };
  data: { b_rate: bigint; b_supply: bigint; d_rate: bigint; d_supply: bigint; ir_mod: bigint };
}

const S7 = 1e7;
const S12 = 1e12;

/** Blend v2's interest rate model, evaluated on the reserve's live data. */
export function blendBorrowApr(r: RawReserve): { util: number; apr: number; supplied: number; borrowed: number } {
  const supplied = (Number(r.data.b_supply) * Number(r.data.b_rate)) / S12 / S7;
  const borrowed = (Number(r.data.d_supply) * Number(r.data.d_rate)) / S12 / S7;
  const util = supplied > 0 ? borrowed / supplied : 0;
  const c = r.config;
  const target = c.util / S7;
  const rBase = c.r_base / S7;
  const r1 = c.r_one / S7;
  const r2 = c.r_two / S7;
  const r3 = c.r_three / S7;
  const irMod = Number(r.data.ir_mod) / S7;
  let apr: number;
  if (util <= target) apr = ((util / target) * r1 + rBase) * irMod;
  else if (util <= 0.95) apr = (((util - target) / (0.95 - target)) * r2 + r1 + rBase) * irMod;
  else apr = ((util - 0.95) / 0.05) * r3 + irMod * (r2 + r1 + rBase);
  return { util, apr, supplied, borrowed };
}

/** Reserves of both Blend pools, keyed by the fund version that uses them. */
export type Pools = Record<FundInfo["version"], ReserveView[]>;

const RESERVES: Record<FundInfo["version"], ReserveView["symbol"][]> = { 1: ["USDC", "XLM", "GOLD"], 2: ["USDC", "XLM", "BTC", "ETH", "GOLD"] };

async function readPool(version: FundInfo["version"]): Promise<ReserveView[]> {
  const h = await ContractHandle.connect(NET, poolOf(NET, { version }), {});
  return Promise.all(
    RESERVES[version].map(async (symbol) => {
      const asset = assetToken(NET, symbol)!;
      const r = await h.read<RawReserve>("get_reserve", { asset });
      const m = blendBorrowApr(r);
      return { asset, symbol, cFactor: r.config.c_factor / S7, lFactor: r.config.l_factor / S7, util: m.util, borrowApr: m.apr, supplied: m.supplied, borrowed: m.borrowed };
    }),
  );
}

export async function readPools(): Promise<Pools> {
  const [one, two] = await Promise.all([readPool(1), readPool(2)]);
  return { 1: one, 2: two };
}

export function usePools() {
  return useLive("pools", readPools, 60_000);
}

export const collateralSymbol = (info: FundInfo): ReserveView["symbol"] => (info.long ? info.assetId : "USDC");
export const debtSymbol = (info: FundInfo): ReserveView["symbol"] => (info.long ? "USDC" : info.assetId);

/** The reserve a fund borrows from. */
export function borrowReserve(info: FundInfo, pools?: Pools) {
  return pools?.[info.version].find((r) => r.symbol === debtSymbol(info));
}

/** Leverage (magnitude) at which Blend would liquidate this fund's position. */
export function liquidationLeverage(info: FundInfo, pools?: Pools): number | undefined {
  const c = pools?.[info.version].find((r) => r.symbol === collateralSymbol(info));
  const d = borrowReserve(info, pools);
  if (!c || !d) return undefined;
  const r = c.cFactor * d.lFactor; // max debt / collateral value
  return info.long ? 1 / (1 - r) : r / (1 - r);
}

// ---------------------------------------------------------------- stress tape

export interface StressTape {
  setup: StressSetup;
  /** Oldest first: the real Reflector prices the replay runs on. */
  tape: PricePoint[];
}

/** The fund's own rules and the last ~22 hours of its Reflector price, both read from the stress contract. */
export function useStressTape(info?: FundInfo) {
  return useLive<StressTape>(
    info ? `stress:${info.key}` : null,
    async () => {
      const lens = await StressLens.connect(NET);
      const [setup, tape] = await Promise.all([lens.setup(info!.id), lens.tape(info!.id, DAY_TAPE)]);
      return { setup, tape };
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
  const r = await Reflector.of(NET, market);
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
