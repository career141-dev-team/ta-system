"use client";

import { useEffect, useRef, useState } from "react";
import { door, useDoorQuery, useLive } from "@/lib/backend";
import { useSwap } from "@/lib/gsap";

// Master Sheet, stage C (2 Dec 2026): type a position, see the old lists for it and for
// similar positions, open one and read who was on it. Links and phone numbers stay in
// the backend until marking is built; a row only says that one is on file.

type PastList = { id: string; position: string; client?: string; year?: number; people: number; similar: boolean; check: boolean };
type Person = { id: string; name?: string; title?: string; company?: string; comment?: string; hasLink: boolean; hasPhone: boolean };
type Search = { ok: true; found: number; people: number; lists: PastList[] } | { ok: false; message: string };
type People = { ok: true; people: Person[] } | { ok: false; message: string };

const SAMPLE: PastList[] = [
  { id: "1", position: "Finance Manager", client: "Sample client", year: 2025, people: 3, similar: false, check: false },
  { id: "2", position: "Financial Controller", client: "Sample client", year: 2023, people: 3, similar: true, check: true },
];
const SAMPLE_PEOPLE: Person[] = [
  { id: "a", name: "Sample Person", title: "Accountant", company: "Sample company", comment: "Interested", hasLink: true, hasPhone: true },
  { id: "b", name: "Another Person", title: "Finance Executive", company: "Sample company", hasLink: true, hasPhone: false },
  { id: "c", name: "Third Person", hasLink: false, hasPhone: true },
];
const PAGE = 50;

const chip = "shrink-0 rounded-full px-2.5 py-0.5 text-caption font-medium ";
const pill = "rounded-full bg-surface-2 px-4 py-2 text-small text-ink hover:bg-surface-3";
const people = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "person" : "people"}`;

export default function MasterSheetView() {
  const live = useLive();
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<PastList>();
  // One read when the typing pauses, not one per letter.
  useEffect(() => {
    const wait = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(wait);
  }, [typed]);

  const search = useDoorQuery(door.masterSearch, live ? { q } : "skip") as Search | undefined;
  const found: Search | undefined = live ? search : { ok: true, found: SAMPLE.length, people: 6, lists: SAMPLE };
  const body = useRef<HTMLDivElement>(null);
  useSwap(body, open?.id ?? "lists");

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[64rem] flex-1 flex-col gap-3 px-[max(2rem,16px)] pb-[max(1.5rem,12px)] pt-[max(1rem,8px)] max-md:pt-12">
      {open ? (
        <header className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => setOpen(undefined)} className={pill}>
            ← Back
          </button>
          <span className="min-w-0 flex-1">
            <h1 className="text-h3 font-medium text-ink">{open.position}</h1>
            <p className="text-small text-ink-3">{[open.client, open.year, people(open.people)].filter(Boolean).join(" · ")}</p>
          </span>
        </header>
      ) : (
        <header className="flex flex-col gap-2">
          <input
            type="search"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            aria-label="Search old lists by position"
            placeholder="Type a position, for example Finance Manager"
            className="w-full rounded-full border border-border bg-surface px-5 py-3 text-body text-ink outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-brand/30"
          />
          <p role="status" className="text-small text-ink-3">
            {!found
              ? "Reading the old lists…"
              : found.ok &&
                `${found.found} old ${found.found === 1 ? "list" : "lists"} · ${people(found.people)}${found.found > found.lists.length ? ` · showing the first ${found.lists.length}` : ""}`}
          </p>
        </header>
      )}
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto">
        {open ? (
          <PeopleList key={open.id} id={open.id} />
        ) : found && !found.ok ? (
          <p role="alert" className="text-small text-warn">{found.message}</p>
        ) : found && !found.lists.length ? (
          <p className="text-small text-ink-3">No old list for that position. Try fewer words.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {found?.lists.map((l) => (
              <li key={l.id}>
                <button type="button" onClick={() => setOpen(l)} className="flex w-full flex-wrap items-center gap-3 rounded-md border border-border bg-surface px-4 py-3 text-left hover:bg-surface-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-medium text-ink">{l.position}</span>
                    <span className="block text-small text-ink-3">{[l.client, l.year].filter(Boolean).join(" · ") || "Client not written"}</span>
                  </span>
                  {l.similar && <span className={chip + "bg-info-soft text-info"}>Similar</span>}
                  {l.check && <span className={chip + "bg-warn-soft text-warn"}>Check</span>}
                  <span className="shrink-0 text-small tabular-nums text-ink-2">{people(l.people)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function PeopleList({ id }: { id: string }) {
  const live = useLive();
  const [shown, setShown] = useState(PAGE);
  const read = useDoorQuery(door.masterList, live ? { id } : "skip") as People | undefined;
  const got: People | undefined = live ? read : { ok: true, people: SAMPLE_PEOPLE };
  if (!got) return <p role="status" className="text-small text-ink-3">Reading the list…</p>;
  if (!got.ok) return <p role="alert" className="text-small text-warn">{got.message}</p>;
  return (
    <>
      <p className="mb-2 text-small text-ink-3">Links and phone numbers are hidden for now.</p>
      <ul className="flex flex-col">
        {got.people.slice(0, shown).map((p) => (
          <li key={p.id} className="flex flex-wrap items-start gap-3 border-b border-border px-1 py-3">
            <span className="min-w-0 flex-1">
              <span className="block text-body font-medium text-ink">{p.name ?? "Name not written"}</span>
              {(p.title || p.company) && <span className="block text-small text-ink-2">{[p.title, p.company].filter(Boolean).join(" · ")}</span>}
              {p.comment && <span className="block break-words text-small text-ink-3">{p.comment}</span>}
            </span>
            {p.hasLink && <span className={chip + "bg-surface-2 text-ink-2"}>LinkedIn</span>}
            {p.hasPhone && <span className={chip + "bg-surface-2 text-ink-2"}>Phone</span>}
          </li>
        ))}
      </ul>
      {got.people.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)} className={pill + " mt-3"}>
          Show {Math.min(PAGE, got.people.length - shown)} more
        </button>
      )}
    </>
  );
}
