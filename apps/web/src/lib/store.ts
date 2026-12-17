/**
 * Tiny shared cache for live chain reads: one in-flight request per key,
 * every subscriber re-renders when it lands, optional polling.
 */
import { useCallback, useEffect, useReducer } from "react";

interface Entry {
  data?: unknown;
  error?: Error;
  at?: number;
  inflight?: Promise<unknown>;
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
  const p = fn()
    .then((d) => {
      e.data = d;
      e.error = undefined;
      e.at = Date.now();
      return d;
    })
    .catch((err: unknown) => {
      e.error = err instanceof Error ? err : new Error(String(err));
      throw e.error;
    })
    .finally(() => {
      e.inflight = undefined;
      e.subs.forEach((s) => s());
    });
  e.inflight = p;
  e.subs.forEach((s) => s());
  return p;
}

export function invalidate(prefix: string) {
  for (const [k, e] of cache) if (k.startsWith(prefix)) e.at = 0;
}

export interface Live<T> {
  data?: T;
  error?: Error;
  loading: boolean;
  at?: number;
  reload: () => void;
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
  const reload = useCallback(() => {
    if (key) load(key, fn, true).catch(() => undefined);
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
