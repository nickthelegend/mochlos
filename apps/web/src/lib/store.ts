/**
 * Tiny shared cache for live chain reads: one in-flight request per key,
 * every subscriber re-renders when it lands, optional polling.
 */
import { useCallback, useEffect, useReducer } from "react";
import { DOWN, plain, reachable } from "./net";

/** A first read that takes longer than this checks whether testnet is there. */
const SLOW = 1200;

interface Entry {
  data?: unknown;
  error?: Error;
  at?: number;
  inflight?: Promise<unknown>;
  fn?: () => Promise<unknown>;
  /** Invalidated while a read was in flight: that answer may be from before the change. */
  again?: boolean;
  subs: Set<() => void>;
}

const cache = new Map<string, Entry>();

function entry(key: string): Entry {
  let e = cache.get(key);
  if (!e) {
    e = { subs: new Set() };
    cache.set(key, e);
  }
  return e;
}

export function load<T>(key: string, fn: () => Promise<T>, force = false): Promise<T> {
  const e = entry(key);
  if (e.inflight) return e.inflight as Promise<T>;
  if (!force && e.data !== undefined && e.at && Date.now() - e.at < 4000) return Promise.resolve(e.data as T);
  e.fn = fn;
  // the SDK keeps retrying for a while; the page says what is wrong now, and the answer replaces it if one comes
  const slow = window.setTimeout(async () => {
    if (e.data !== undefined || (await reachable()) || e.inflight !== p || e.data !== undefined) return;
    e.error = new Error(DOWN);
    e.subs.forEach((s) => s());
  }, SLOW);
  const p = fn()
    .then((d) => {
      e.data = d;
      e.error = undefined;
      e.at = Date.now();
      return d;
    })
    .catch((err: unknown) => {
      e.error = plain(err instanceof Error ? err : new Error(String(err)));
      throw e.error;
    })
    .finally(() => {
      window.clearTimeout(slow);
      e.inflight = undefined;
      e.subs.forEach((s) => s());
      if (e.again) {
        e.again = false;
        load(key, fn, true).catch(() => undefined);
      }
    });
  e.inflight = p;
  e.subs.forEach((s) => s());
  return p;
}

/** Marks every key with this prefix out of date and re-reads the ones on screen now. */
export function invalidate(prefix: string) {
  for (const [k, e] of cache) {
    if (!k.startsWith(prefix)) continue;
    e.at = 0;
    if (e.inflight) e.again = true;
    else if (e.subs.size && e.fn) load(k, e.fn, true).catch(() => undefined);
  }
}

export interface Live<T> {
  data?: T;
  error?: Error;
  loading: boolean;
  at?: number;
  /** Resolves when the new answer is in, also when the read failed. */
  reload: () => Promise<void>;
}

/** Reads `fn` under `key` (null = skip), re-reads every `refreshMs`. */
export function useLive<T>(key: string | null, fn: () => Promise<T>, refreshMs = 30_000): Live<T> {
  const [, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!key) return;
    const e = entry(key);
    e.subs.add(bump);
    load(key, fn).catch(() => undefined);
    const t = refreshMs > 0 ? window.setInterval(() => load(key, fn, true).catch(() => undefined), refreshMs) : 0;
    return () => {
      e.subs.delete(bump);
      if (t) window.clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, refreshMs]);
  const reload = useCallback(async () => {
    if (key) await load(key, fn, true).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const e = key ? cache.get(key) : undefined;
  return {
    data: e?.data as T | undefined,
    error: e?.data === undefined ? e?.error : undefined,
    loading: !!key && (e?.data === undefined && !e?.error),
    at: e?.at,
    reload,
  };
}
