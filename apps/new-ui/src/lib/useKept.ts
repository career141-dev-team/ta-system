"use client";

// What a person has typed and not yet saved stays through a refresh or a trip to
// another page (11 Dec 2026). sessionStorage: this tab only, gone when it closes,
// so a candidate's notes are not left behind on a shared computer.

import { useCallback, useSyncExternalStore } from "react";

const PRE = "ta-ui:draft:";
const mem = new Map<string, string>(); // typing still works when storage is full or blocked
// By key, so a keystroke redraws its own box and not every box on every card.
const heard = new Map<string, Set<() => void>>();
const listen = (key: string) => (f: () => void) => {
  const set = heard.get(key) ?? new Set();
  heard.set(key, set.add(f));
  return () => void set.delete(f);
};
const read = (key: string) => {
  try {
    return mem.get(key) ?? sessionStorage.getItem(PRE + key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  if (value === null) mem.delete(key);
  else mem.set(key, value);
  try {
    if (value === null) sessionStorage.removeItem(PRE + key);
    else sessionStorage.setItem(PRE + key, value);
  } catch {}
  heard.get(key)?.forEach((f) => f());
};

/** useState for a typing box, remembered under `key`. Setting it back to `initial` forgets it. */
export function useKept(key: string, initial = ""): [string, (value: string | ((now: string) => string)) => void, () => void] {
  const subscribe = useCallback((f: () => void) => listen(key)(f), [key]);
  const value = useSyncExternalStore(subscribe, () => read(key) ?? initial, () => initial);
  const set = useCallback((next: string | ((now: string) => string)) => {
    const v = typeof next === "function" ? next(read(key) ?? initial) : next;
    write(key, v === initial ? null : v);
  }, [key, initial]);
  const forget = useCallback(() => write(key, null), [key]);
  return [value, set, forget];
}

/** Everything kept, thrown away: the next person to sign in on this tab sees none of it. */
export function forgetDrafts() {
  mem.clear();
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PRE)) sessionStorage.removeItem(k);
  } catch {}
  heard.forEach((set) => set.forEach((f) => f()));
}
