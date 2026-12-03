"use client";
// Where the Master Sheet reads from: the door when signed in, made-up rows when not.
import { useState } from "react";
import { door, useDoorMutation, useDoorQuery, useLive } from "@/lib/backend";
import { sampleCard, sampleList, sampleOverview, samplePeople, sampleSaved, sampleSearch } from "./sample";
import type { OneList, Overview, People, Refused, Saved, Search } from "./types";

export function useOverview() {
  const live = useLive();
  const read = useDoorQuery(door.masterOverview, live ? {} : "skip") as Overview | Refused | undefined;
  return live ? read : sampleOverview();
}

export function useSearch(q: string, year: number | undefined, page: number) {
  const live = useLive();
  const read = useDoorQuery(door.masterSearch, live ? { q, year, page } : "skip") as Search | Refused | undefined;
  return live ? read : sampleSearch(q, year, page);
}

export function useList(id: string, q: string, tab: string | undefined, page: number) {
  const live = useLive();
  const read = useDoorQuery(door.masterList, live ? { id, q, tab, page } : "skip") as OneList | Refused | undefined;
  return live ? read : sampleList(id, q, tab, page);
}

export function usePeople(by: "name" | "title" | "company", q: string, page: number) {
  const live = useLive();
  const read = useDoorQuery(door.masterPeople, live ? { by, q, page } : "skip") as People | Refused | undefined;
  return live ? read : samplePeople(by, q, page);
}

export type Keep = { label: string; listId?: string; ask?: string };

/** My saved shortcuts, with keep and remove. Signed out they last as long as the page. */
export function useShelf() {
  const live = useLive();
  const read = useDoorQuery(door.masterSaved, live ? {} : "skip") as Saved | Refused | undefined;
  const save = useDoorMutation(door.masterSave);
  const unsave = useDoorMutation(door.masterUnsave);
  const [local, setLocal] = useState<Saved["saved"]>([]);
  const [said, setSaid] = useState("");
  const shelf: Saved | Refused | undefined = live ? read : sampleSaved(local);
  const rows = shelf?.ok ? shelf.saved : [];
  const find = (k: Keep) => rows.find((r) => r.list?.id === k.listId && r.ask === k.ask);
  const toggle = async (k: Keep) => {
    const old = find(k);
    if (!live) {
      setLocal(old ? local.filter((r) => r.id !== old.id) : [{ id: `${local.length}-${k.listId ?? k.ask}`, label: k.label, ask: k.ask, list: k.listId ? sampleCard(k.listId) : undefined, at: 0 }, ...local]);
      return;
    }
    try {
      const done = (await (old ? unsave({ id: old.id }) : save(k))) as { ok: boolean; message?: string };
      setSaid(done.ok ? "" : (done.message ?? "Could not save that."));
    } catch {
      setSaid("Could not save that. Try again.");
    }
  };
  return { shelf, said, has: (k: Keep) => !!find(k), toggle };
}
export type Shelf = ReturnType<typeof useShelf>;
