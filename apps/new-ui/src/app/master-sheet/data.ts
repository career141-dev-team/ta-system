"use client";
// Where the Master Sheet reads from: the door when signed in, made-up rows when not.
import { useState } from "react";
import { door, useDoorMutation, useDoorQuery, useLive, type DoorOpenings } from "@/lib/backend";
import { sendLink } from "../openings/[id]/excelLive";
import { sampleCard, sampleList, sampleOpenings, sampleOverview, samplePeople, sampleSaved, sampleSearch, sampleUse } from "./sample";
import type { MyOpening, OneList, Outcome, Overview, People, Refused, Saved, Search, Used } from "./types";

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

export function useList(id: string, q: string, tab: string | undefined, outcome: Outcome | undefined, page: number) {
  const live = useLive();
  const read = useDoorQuery(door.masterList, live ? { id, q, tab, outcome, page } : "skip") as OneList | Refused | undefined;
  return live ? read : sampleList(id, q, tab, outcome, page);
}

/** The open openings I work on, to take old prospects for. */
export function useMyOpenings(): MyOpening[] | undefined {
  const live = useLive();
  const read = useDoorQuery(door.openings, live ? {} : "skip") as DoorOpenings | undefined;
  if (!live) return sampleOpenings;
  if (!read) return undefined;
  return read.ok ? read.openings.filter((o) => o.status === "active").map((o) => ({ id: o.id, title: o.title, client: o.client })) : [];
}

/**
 * Take a person for my opening: the backend records it and gives the link and number,
 * then the link goes into the opening's Excel Table through the old rules (duplicates,
 * L sheet, today's workday). A refusal there keeps the take and says why.
 */
export function useTake() {
  const live = useLive();
  const takeOne = useDoorMutation(door.masterUse);
  return async (personId: string, opening: MyOpening, name?: string): Promise<Used> => {
    if (!live) return sampleUse(personId, opening);
    let got: Used;
    try {
      got = (await takeOne({ profileId: personId, openingId: opening.id })) as Used;
    } catch {
      return { ok: false, message: "Could not reach the TA System. Try again." };
    }
    if (!got.ok) return got;
    if (!got.url) return { ...got, added: "No LinkedIn link to add to the Excel Table." };
    const sent = await sendLink({ do: "add", openingId: opening.id, url: got.url, name: name ?? got.name, note: "From the Master Sheet" });
    return { ...got, added: sent.ok ? `Added to ${opening.title}'s Excel Table.` : sent.message };
  };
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
