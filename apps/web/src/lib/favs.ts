/** Starred markets, kept in this browser and the same in every list on the page. */
import { useCallback, useSyncExternalStore } from "react";

const KEY = "mochlos:favs";
const heard = new Set<() => void>();
let last = "";
let list: string[] = [];
function read(): string[] {
  let raw = "[]";
  try {
    raw = localStorage.getItem(KEY) ?? "[]";
    if (raw !== last) {
      const v: unknown = JSON.parse(raw);
      list = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    }
  } catch {
    list = [];
  }
  last = raw;
  return list;
}
function listen(f: () => void) {
  heard.add(f);
  window.addEventListener("storage", f);
  return () => {
    heard.delete(f);
    window.removeEventListener("storage", f);
  };
}
export function useFavs() {
  const favs = useSyncExternalStore(listen, read);
  const toggle = useCallback((id: string) => {
    const was = read();
    try {
      localStorage.setItem(KEY, JSON.stringify(was.includes(id) ? was.filter((x) => x !== id) : [...was, id]));
    } catch {
      /* no storage, no favourites */
    }
    heard.forEach((f) => f());
  }, []);
  return { favs, isFav: (id: string) => favs.includes(id), toggle };
}
