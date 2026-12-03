"use client";
// Where the Master Sheet reads from: the door when signed in, made-up rows when not.
import { useState } from "react";
import { door, queryOnce, useDoorMutation, useDoorQuery, useLive, type DoorOpenings } from "@/lib/backend";
import { sendLink } from "../openings/[id]/excelLive";
import { sampleAddIdea, sampleBrowse, sampleCard, sampleHunted, sampleIdeas, sampleList, sampleOpenings, sampleOverview, samplePeople, sampleSaved, sampleSearch, sampleUse } from "./sample";
import type { Ask } from "./ask";
import type { Browse, BrowseKind, Hunted, Ideas, MyOpening, OneList, Outcome, Overview, People, Refused, Saved, Search, Used } from "./types";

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

/** A Master Sheet chat: what was asked, and the opening it was for. */
/** A turn keeps what AURA read it as (ask) and said back (reply), so a chat opens the same tomorrow. */
export type Turn = { id: number; text: string; ask?: Ask; reply?: string; reading?: boolean };
export type Chat = { id: string; title: string; at: number; turns: Turn[]; working?: MyOpening; loaded?: boolean };
type Recent = { ok: true; searches: { chatId?: string | null; title?: string | null; query: string; at: number }[] } | { ok: false; message: string };

/**
 * The person's Master Sheet chats, kept on the server like the Database chats (same table,
 * ids start "m_"), so they follow the person to any computer. Signed out: this page only.
 */
export function useChats() {
  const live = useLive();
  const recent = useDoorQuery(door.searchRecent, live ? {} : "skip") as Recent | undefined;
  const record = useDoorMutation(door.searchRecord);
  const remove = useDoorMutation(door.searchRemove);
  const [held, setHeld] = useState<Record<string, Chat>>({});
  const [gone, setGone] = useState<string[]>([]);
  const fromServer: Chat[] = recent?.ok
    ? recent.searches.filter((r) => r.chatId?.startsWith("m_")).map((r) => ({ id: r.chatId!, title: r.title ?? r.query, at: r.at, turns: [] }))
    : [];
  const seen = new Set<string>();
  const chats = [...Object.values(held), ...fromServer]
    .filter((c) => !gone.includes(c.id) && !seen.has(c.id) && !!seen.add(c.id))
    .sort((a, b) => b.at - a.at);
  const put = (c: Chat) => {
    setHeld((all) => ({ ...all, [c.id]: { ...c, loaded: true } }));
    if (live)
      void record({ query: c.turns.at(-1)?.text ?? c.title, count: 0, chatId: c.id, title: c.title, turnsJson: JSON.stringify({ turns: c.turns, working: c.working }) }).catch(() => undefined);
  };
  /** Read a chat's turns the first time it is opened. */
  const load = async (id: string) => {
    const c = chats.find((x) => x.id === id);
    if (!live || !c || held[id]?.loaded) return;
    const got = (await queryOnce(door.searchTurns, { chatId: id }).catch(() => null)) as { ok: boolean; turnsJson?: string | null } | null;
    let saved: Pick<Chat, "turns" | "working"> = { turns: [] };
    try {
      if (got?.turnsJson) saved = JSON.parse(got.turnsJson) as Pick<Chat, "turns" | "working">;
    } catch {
      // A broken saved chat opens empty rather than breaking the page.
    }
    // A turn saved while AURA was still reading opens with the plain rules' answer.
    setHeld((all) => ({ ...all, [id]: { ...c, ...saved, turns: saved.turns.map((t) => ({ ...t, reading: false })), loaded: true } }));
  };
  const drop = (id: string) => {
    setGone((g) => [...g, id]);
    if (live) void remove({ query: "", chatId: id }).catch(() => undefined);
  };
  return { chats, put, load, drop };
}

/** Everyone hunted for a position before, a page of cards at a time. */
export type Has = "phone" | "link";
export function useHunted(q: string, year: number | undefined, outcome: Outcome | undefined, page: number, has?: Has, where?: string) {
  const live = useLive();
  const read = useDoorQuery(door.masterHunted, live ? { q, year, outcome, has, where, page } : "skip") as Hunted | Refused | undefined;
  return live ? read : sampleHunted(q, outcome, page, false, has, where);
}

/** A number on the warehouse, opened: lists, clients or people, more as asked for. */
export function useBrowse(kind: BrowseKind, take: number, client?: string, check?: boolean) {
  const live = useLive();
  const read = useDoorQuery(door.masterBrowse, live ? { kind, take, client, check } : "skip") as Browse | Refused | undefined;
  return live ? read : sampleBrowse(kind, take, client, check);
}

/** Every person for the export (up to 2,000), read once when Export is pressed. */
export async function allHunted(live: boolean, q: string, year: number | undefined, outcome: Outcome | undefined, has?: Has, where?: string): Promise<Hunted | Refused> {
  if (!live) return sampleHunted(q, outcome, 1, true, has, where);
  return ((await queryOnce(door.masterHunted, { q, year, outcome, has, where, all: true }).catch(() => null)) as Hunted | Refused | null) ?? { ok: false, message: "Could not read the list. Try again." };
}

/** The Idea Hub for a position: read, add, "this helped". */
export function useIdeas(q: string) {
  const live = useLive();
  const read = useDoorQuery(door.masterIdeas, live ? { q } : "skip") as Ideas | Refused | undefined;
  const add = useDoorMutation(door.masterAddIdea);
  const help = useDoorMutation(door.masterHelped);
  const [, redraw] = useState(0);
  return {
    got: live ? read : sampleIdeas(q),
    add: async (position: string, text: string) => {
      if (!live) {
        sampleAddIdea(position, text);
        redraw((n) => n + 1);
        return "";
      }
      const r = (await add({ position, text }).catch(() => null)) as { ok: boolean; message?: string } | null;
      return r?.ok ? "" : (r?.message ?? "Could not save the idea. Try again.");
    },
    help: (id: string) => (live ? void help({ id }).catch(() => undefined) : undefined),
  };
}
