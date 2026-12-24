"use client";

import { ViewSkeleton } from "@/app/Skeleton";
import { door, jobFromAddress, useDoorMutation, useDoorQuery, useLive, type Answer, type DoorDone, cvUrl, OLD_SERVER, saveLiveFile, candidateCall, chipFacts } from "@/lib/backend";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFilters } from "@/lib/filters";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import { useWorkdayGate } from "@/lib/workday";
import { useSpeech } from "@/lib/useSpeech";
import ListenPulse from "../../ListenPulse";
import { DUR, EASE, gsap, swapIn, useSwap } from "@/lib/gsap";
import { CLAIMED, POOL, fitOf, reasonOf, type Person } from "../../database/aura";
import AuraBarGlow from "@/app/AuraBarGlow";
import Count from "@/app/Count";
import { BackButton } from "./PipelineBoard";
import CvPages, { warmCancel, warmOnHover } from "./CvPages";
import WorkdayBlocked from "./WorkdayBlocked";
import TickBar from "./TickBar";
import Toast from "./Toast";
import { sendToPipeline } from "./pipelineInbox";
import { useJdApproved, getJd } from "./jdState";
import { EducationPicker, IndustriesPicker } from "./FilterPickers";
import {
  ANY,
  FITS,
  GENDERS,
  LISTS,
  NEWEST,
  PENDING,
  SHOW_PENDING,
  SORTS,
  bySort,
  chipCountryMatches,
  chipPlaceMatches,
  chipsOf,
  countOf,
  distinct,
  districtOf,
  educationText,
  factIdOf,
  fitLabel,
  keep,
  readFilters,
  useAllPlaces,
  valuesOf,
  whereOfPerson,
  type ChipFacts,
  type FilterChip,
  type Filters,
  type FitValue,
  type ListKey,
  type SortKey,
} from "./filters";
import { HOME } from "../createRules";
import type { MoreRow } from "../../database/live";
import { SHOW_STEP, everyone, nextBatches } from "./wholeList";
import { usePlaces } from "@/lib/places";
import type { PlaceIndex } from "@/lib/lkPlacesCore";

export { ANY, NEWEST, bySort, chipsOf, countOf, keep, readFilters, type ChipFacts, type Filters };

const YEARS = [2, 3, 5, 8, 10, 12, 15, 20];
const EMPTY_FACTS: ReadonlyMap<string, ChipFacts> = new Map();

/** Fetches chip facts once per newly listed batch of candidate ids (chunks of <=200); filter changes make no request. */
export function useChipFacts(openingId: string | null | undefined, ids: string[]): ReadonlyMap<string, ChipFacts> {
  const live = useLive();
  const scope = openingId ?? "__search__";
  const [held, setHeld] = useState<{ scope: string; map: Map<string, ChipFacts> }>(() => ({ scope, map: new Map() }));
  const trackerRef = useRef<{ scope: string; inFlight: Set<string>; done: Set<string> }>({
    scope,
    inFlight: new Set(),
    done: new Set(),
  });
  if (held.scope !== scope) {
    setHeld({ scope, map: new Map() });
  }
  const idKey = ids.filter(Boolean).join(",");
  useEffect(() => {
    if (!live || !idKey) return;
    if (trackerRef.current.scope !== scope) {
      trackerRef.current = { scope, inFlight: new Set(), done: new Set() };
    }
    const t = trackerRef.current;
    const unseen = [...new Set(idKey.split(",").filter((id) => id && !t.done.has(id) && !t.inFlight.has(id)))];
    if (!unseen.length) return;
    for (const id of unseen) t.inFlight.add(id);
    const chunks: string[][] = [];
    for (let i = 0; i < unseen.length; i += 200) chunks.push(unseen.slice(i, i + 200));
    void Promise.all(chunks.map((chunk) => chipFacts<ChipFacts>(openingId, chunk))).then((parts) => {
      if (trackerRef.current.scope !== scope) return;
      // Mark ids done per successful chunk only (11 Dec 2026), so a failed chunk can retry later.
      let gotAny = false;
      chunks.forEach((chunk, i) => {
        const ok = parts[i] !== null;
        if (ok) gotAny = true;
        for (const id of chunk) {
          t.inFlight.delete(id);
          if (ok) t.done.add(id);
        }
      });
      if (!gotAny) return;
      setHeld((prev) => {
        const base = prev.scope === scope ? prev.map : new Map<string, ChipFacts>();
        let changed = false;
        const next = new Map(base);
        for (const part of parts) {
          if (!part) continue;
          for (const [k, v] of Object.entries(part)) {
            next.set(k, v);
            changed = true;
          }
        }
        return changed ? { scope, map: next } : prev;
      });
    });
  }, [live, scope, openingId, idKey]);
  return live && held.scope === scope ? held.map : EMPTY_FACTS;
}

export function FilterChips({ chips, className = "" }: { chips: FilterChip[]; className?: string }) {
  if (!chips.length) return null;
  return (
    <div className={"flex flex-wrap items-center gap-2 " + className}>
      {chips.map((c) => (
        <span key={c.label} className="flex max-w-[max(16rem,200px)] items-center gap-1 rounded-full bg-surface-2 py-1 pl-3 pr-1.5 text-small text-ink-2">
          <span className="truncate" title={c.label}>
            {c.label}
          </span>
          <button
            type="button"
            onClick={c.clear}
            aria-label={`Remove ${c.label}`}
            title={`Remove ${c.label}`}
            className="flex size-[1.15rem] shrink-0 items-center justify-center rounded-full opacity-50 hover:bg-surface hover:opacity-100"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" className="size-3" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </span>
      ))}
    </div>
  );
}

/** The panel's filters, kept per opening for the visit (src/lib/filters.ts holds flat values, so as one text). */
export function usePanelFilters(scope: string) {
  const { f: kept, set } = useFilters(scope, { panel: "" });
  const f = useMemo(() => readFilters(kept.panel), [kept.panel]);
  const now = useRef(f);
  useEffect(() => {
    now.current = f;
  }, [f]);
  const setF = useCallback(
    (next: Filters | ((x: Filters) => Filters)) => {
      const v = typeof next === "function" ? next(now.current) : next;
      now.current = v; // several chips clearing in one go each see the last one
      set({ panel: JSON.stringify(v) });
    },
    [set],
  );
  return [f, setF] as const;
}

/** The ticks on LinkedIn Job and Scoops rows: what the record says about experience and notice. */
export function factTicks(p: Person) {
  const days = p.noticeDays ?? p.notice * 30;
  const mo = Math.round(days / 30);
  return [
    p.years > 0 ? { ok: true, t: `${p.years} years of experience` } : { ok: false, t: "years not on file" },
    Number.isNaN(days) ? { ok: false, t: "notice not on file" } : { ok: mo <= 1, t: mo === 0 ? "can start now" : `notice ${mo} mo` },
  ];
}

/** Where a row's parts sit (owner's Figma 1654:164): columns start together, the ring and name 6px lower,
 *  the checkbox on the ring's middle, the buttons just under it. */
export const ROW_PAD = "pt-[max(2.375rem,20px)] pb-[max(1.75rem,16px)]";
export const ROW_WHO = "mt-1.5 flex min-w-0 items-start gap-[1.125rem]";
export const ROW_CHECK = "top-[calc(max(2.375rem,20px)+0.375rem+max(1.625rem,20px))]";
export const ROW_ACT = "top-[calc(max(2.375rem,20px)+2.6875rem)]";

/** The row's columns: who, years, roles, why. With the filters open the list is narrow: the "why" column goes, the years stay. */
export const rowGrid = (fOpen: boolean) =>
  "grid items-start gap-x-[max(1rem,10px)] max-md:grid-cols-1 " +
  (fOpen
    ? "grid-cols-[minmax(0,1.2fr)_minmax(0,0.5fr)_minmax(0,1fr)] [&>:nth-child(4)]:hidden "
    : "grid-cols-[minmax(0,1.2fr)_minmax(0,0.3fr)_minmax(0,1fr)_minmax(0,1fr)] max-xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] max-xl:[&>:nth-child(2)]:hidden max-xl:[&>:nth-child(4)]:hidden ");

/** The years, roles and ticks columns of a row (owner's Figma 1515:7533). */
export function CareerColumns({ career, fit, note }: { career: NonNullable<Person["career"]>; fit: { ok: boolean; t: string }[]; note?: string }) {
  return (
    <>
      <span className="flex flex-col gap-3 text-small max-md:hidden">
        {career.map((c, i) => (
          <span key={i} className={"truncate " + (c.company ? "min-h-[2lh] " : "") + (i === 0 ? "font-medium text-brand" : "text-ink-3")}>
            {c.period}
          </span>
        ))}
      </span>
      <span className="flex min-w-0 flex-col gap-3 text-small max-md:mt-2">
        {career.map((c, i) => (
          <span key={i} className="flex min-w-0 flex-col" title={[c.title, c.company].filter(Boolean).join(" · ")}>
            <span className="truncate font-medium text-ink">{c.title}</span>
            {c.company && <span className="truncate text-ink-3">{c.company}</span>}
          </span>
        ))}
      </span>
      <span className="flex min-w-0 flex-col gap-2 text-small max-md:hidden">
        {fit.map((x) => (
          <span key={x.t} className="flex items-center gap-2.5">
            <FitTick ok={x.ok} />
            <span className={"truncate " + (x.ok ? "text-ink" : "text-ink-2")}>{x.t}</span>
          </span>
        ))}
        {note && (
          <span className="truncate text-ink-3" title={note}>
            {note}
          </span>
        )}
      </span>
    </>
  );
}

type DoorMatches = Answer<{
  /** The last run: "running", "done" or "error" (null before the first). */
  status: string | null;
  matchedAt?: string | null;
  results: { cvId: string; overallScore: number; reason?: string; deskFlag?: string; name: string; title: string | null; company: string | null; location: string | null; distanceKm?: number | null; nearPlace?: string | null; years: number | null; noticeDays: number | null; gender?: string | null; qualification?: string | null; education?: string | null; certifications?: string[]; industries?: string[]; school?: string | null; nationality?: string | null; country?: string | null; jobs?: { title: string | null; company: string | null; startDate: string | null; endDate: string | null }[] }[];
}>;

/** "2020 – Now", "2016 – 2020", or one year. The CV's own dates are free text, so only the year is read. */
export function periodOf(start: string | null, end: string | null): string {
  const year = (s: string | null) => s?.match(/(?:19|20)\d{2}/)?.[0] ?? "";
  const from = year(start);
  const to = !end?.trim() || /present|current|now|ongoing|date/i.test(end) ? "Now" : year(end);
  if (from && to) return from === to ? from : `${from} – ${to}`;
  return from || to;
}

/** A database search's "see all": the same page, with the people the search found instead of an opening's matches. */
export type SearchResults = {
  people: Person[];
  /** Total people found across all pages, and how many remain to load via See more (7 Dec 2026). */
  total?: number;
  more?: number;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Everyone found but not loaded, and how to read a batch of them: the filters cover the whole search
   *  (24 Dec 2026), not only the people on screen. `listKey` changes when this becomes another list. */
  rest?: MoreRow[];
  readRest?: (rows: MoreRow[], signal: AbortSignal) => Promise<Person[] | null>;
  listKey?: string;
  /** Where a Shortlist can go; asked for each time, as a search belongs to no job. */
  jobs: { id: string; label: string }[];
  ticked: string[];
  setTicked: (ids: string[]) => void;
  onBack: () => void;
  /** The words typed in the AURA bar go to the search chat as a follow-up (9 Dec 2026: the bar only
   *  matched the words letter for letter in the rows on screen, so "only Colombo" kept nobody). */
  onAsk?: (text: string) => void;
  /** What this list was narrowed by, oldest first; × on one takes it and the later ones off (9 Dec 2026). */
  narrowedBy?: string[];
  narrowing?: boolean;
  onUnnarrow?: (from: number) => void;
  onDownload: (people: Person[]) => void;
  /** A download waiting for the person's own click (the browser blocks a late save). */
  ready: { label: string; save: () => void } | null;
};

/** A search card as this page reads a person: 99 months there means notice not on file. */
const fromSearch = (p: Person): Person => {
  const unknown = !(p.notice < 99);
  const qual = (p as { qualification?: string }).qualification;
  return { ...p, notice: unknown ? Number.NaN : p.notice, noticeDays: p.noticeDays ?? (unknown ? Number.NaN : p.notice * 30), quals: p.quals ?? (qual ? [qual] : []), school: p.school };
};

type WholeRead = { key: string; asked: Set<string>; people: Person[]; facts: Map<string, ChipFacts>; noFacts: number; failed: boolean };
const nothingRead = (key: string): WholeRead => ({ key, asked: new Set(), people: [], facts: new Map(), noFacts: 0, failed: false });

/** Reads the rest of a search's people, two batches at a time, while `on`. A new list starts again; leaving stops it. */
function useWholeRead(search: SearchResults | undefined, on: boolean) {
  const key = search?.listKey ?? "";
  const rest = search?.rest;
  const readRest = search?.readRest;
  const [held, setHeld] = useState<WholeRead>(() => nothingRead(key));
  if (held.key !== key) setHeld(nothingRead(key));
  const read = held.key === key ? held : nothingRead(key);
  const batches = useMemo(() => (held.key === key ? nextBatches(rest, held.asked) : []), [held, key, rest]);
  const failed = held.failed;
  useEffect(() => {
    if (!on || !readRest || failed || !batches.length) return;
    const stop = new AbortController();
    const twice = async <T,>(call: () => Promise<T | null>) => (await call()) ?? (stop.signal.aborted ? null : await call());
    void (async () => {
      // The people and their CV card details are asked for together (24 Dec 2026: 3,000 people took 42 s one after the other).
      const got = await Promise.all(
        batches.map(async (batch) => {
          const [found, facts] = await Promise.all([
            twice(() => readRest(batch, stop.signal)),
            twice(() => chipFacts<ChipFacts>(null, batch.map((r) => r[0]))),
          ]);
          return { batch, found, facts };
        }),
      );
      if (stop.signal.aborted) return;
      // A batch after a failed one is read again later, so people stay in the search's order.
      const bad = got.findIndex((g) => !g.found);
      const good = bad < 0 ? got : got.slice(0, bad);
      setHeld((h) => {
        if (h.key !== key) return h;
        const next: WholeRead = { ...h, asked: new Set(h.asked), people: [...h.people], facts: new Map(h.facts), failed: bad >= 0 };
        for (const { batch, found, facts } of good) {
          for (const r of batch) next.asked.add(r[0]);
          next.people.push(...found!.map(fromSearch));
          for (const [id, f] of Object.entries(facts ?? {})) next.facts.set(id, f);
          if (!facts) next.noFacts += found!.length;
        }
        return next;
      });
    })();
    return () => stop.abort();
  }, [on, readRest, failed, batches, key]);
  const unread = readRest ? (rest ?? []).filter((r) => !read.asked.has(r[0])).length : 0;
  return { ...read, unread, reading: on && unread > 0 && !read.failed, retry: () => setHeld((h) => ({ ...h, failed: false })) };
}

export default function DatabaseCvsView({ search }: { search?: SearchResults }) {
  const gate = useWorkdayGate();
  // Every place of Sri Lanka (same list as New opening) so a district filter knows all its areas.
  const places = usePlaces();
  useAllPlaces(places?.all);
  const jdApproved = useJdApproved();
  const live = useLive();
  const job = live && !search ? jobFromAddress() : null;
  const [rows, setRows] = useState<Person[]>(() => (search ? search.people.map(fromSearch) : live ? [] : [...POOL].sort((a, b) => b.score - a.score)));
  const [leftIds, setLeftIds] = useState<string[]>([]);
  // The search's fuller answer (or next "See more" page) updates the list while keeping shortlisted people off it.
  const [seenFound, setSeenFound] = useState(search?.people);
  if (search?.people !== seenFound) {
    setSeenFound(search?.people);
    if (search) setRows(search.people.filter((p) => !leftIds.includes(p.id)).map(fromSearch));
  }
  // Live: the opening's real matches (ui/opening:matches), best first; anyone taken
  // off with "Not for this job" is already left out by the backend.
  const real = useDoorQuery(door.matches, job ? { openingId: job } : "skip") as DoorMatches | undefined;
  const [seenReal, setSeenReal] = useState<DoorMatches | undefined>(undefined);
  if (real !== seenReal) {
    setSeenReal(real);
    if (real?.ok)
      setRows(
        real.results.map((m) => ({
          id: m.cvId, cv: cvUrl({ candidate: m.cvId }), name: m.name, title: m.title ?? "", company: m.company ?? "", city: m.location ?? "",
          years: m.years ?? 0, // Not on file stays not on file (NaN), never "Immediate" (26 Nov).
          notice: m.noticeDays == null ? Number.NaN : Math.round(m.noticeDays / 30), noticeDays: m.noticeDays ?? Number.NaN,
          gender: m.gender ?? undefined, education: educationText(m) || undefined,
          quals: [m.qualification, ...(m.certifications ?? [])].filter((v): v is string => !!v), industries: m.industries, school: m.school ?? m.education ?? undefined, nationality: m.nationality ?? undefined, country: m.country ?? undefined, tags: [], score: Math.round(m.overallScore),
          away: m.distanceKm != null && m.nearPlace ? `${m.distanceKm} km from ${m.nearPlace}` : undefined,
          // The match's own reason and the desk's warning (chip search, 2 Dec 2026).
          why: m.reason?.trim() || undefined,
          flag: m.deskFlag || undefined,
          // No history on the CV: leave it out and the row shows the current job as "Now".
          career: m.jobs?.length ? m.jobs.map((j) => ({ period: periodOf(j.startDate, j.endDate), title: j.title ?? "", company: j.company ?? "" })) : undefined,
        })),
      );
  }
  const notForJob = useDoorMutation(door.notForJob);
  const rerunLive = useDoorMutation(door.rerunMatching);
  const candidateIds = useMemo(() => rows.map(factIdOf), [rows]);
  const loadedFacts = useChipFacts(job, candidateIds);
  // Real matches start unfiltered: the design's sample filters would hide most of them.
  const [f, setF] = useState<Filters>(live || search ? { ...ANY } : { ...ANY, fit: "strong", where: ["Colombo"] });
  const [fOpen, setFOpen] = useState(false);
  // A search's filters (or another sort) work on everyone it found, drawn 60 at a time.
  const wide = !!search && (countOf(f) > 0 || f.sort !== "fit");
  const read = useWholeRead(search, fOpen || wide);
  const all = useMemo(() => everyone(rows, read.people, leftIds), [rows, read.people, leftIds]);
  const facts = useMemo(() => (read.facts.size ? new Map([...read.facts, ...loadedFacts]) : loadedFacts), [read.facts, loadedFacts]);
  const [visible, setVisible] = useState({ f, n: SHOW_STEP });
  if (visible.f !== f) setVisible({ f, n: SHOW_STEP });
  // Ticked people for Export / Add to opening (PR 3, 30 Nov 2026); ids are candidates.
  const [ownTicked, setOwnTicked] = useState<string[]>([]);
  const ticked = search?.ticked ?? ownTicked;
  const setTicked = search?.setTicked ?? setOwnTicked;
  const flip = (id: string) => setTicked(ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id]);
  // A search's Shortlist asks which job first.
  const [choosing, setChoosing] = useState<Person | null>(null);
  const fBtn = useRef<HTMLButtonElement>(null);
  const [pickedId, setPickedId] = useState(rows[0]?.id ?? "");
  const [matching, setMatching] = useState(false);
  // The CV and details dialog that opens when a row is clicked.
  const [panel, setPanel] = useState(false);
  const panelEl = useRef<HTMLElement>(null);
  // The AURA bar: what is typed, and the words the list is narrowed by.
  const [ask, setAsk] = useState("");
  const mic = useSpeech(ask, setAsk);
  const [asked, setAsked] = useState("");
  const [ranAgo, setRanAgo] = useState("4 min ago");
  // Signed in: when matching really finished (ui/opening:matches matchedAt), not the sample's "4 min ago".
  const agoOf = (at: string | null | undefined) => {
    const t = at ? Date.parse(at) : NaN;
    return Number.isFinite(t) ? new Date(t).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "- time not known";
  };
  const [toast, setToast] = useState<{ bold?: string; rest: string; warn?: boolean; n: number } | null>(null);
  // ponytail: sample set number; the backend gives the real next set.
  const [setNo, setSetNo] = useState(3);
  const [sure, setSure] = useState("");
  const [undo, setUndo] = useState<Person | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 8000);
    return () => clearTimeout(t);
  }, [undo]);
  const root = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Opened from a search it takes the talk's place, by the one switch (an opening turns its own views).
  const fromSearchPage = !!search;
  useEffect(() => {
    if (fromSearchPage && root.current) swapIn(root.current);
  }, [fromSearchPage]);

  // shortcut: the words are looked for in the record's and chip's text; with the backend AURA reads them.
  const matched = useMemo(() => {
    const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
    return (wide ? all : rows)
      .filter(keep(f, HOME, facts))
      .filter((p) => {
        if (!words.length) return true;
        const chip = facts.get(factIdOf(p));
        const text = [
          p.name,
          p.title,
          p.company,
          p.city,
          ...p.tags,
          ...(chip?.skills ?? []),
          ...(chip?.quals ?? []),
          ...(chip?.companyTypes ?? []),
          ...(chip?.places ?? []),
          ...(p.career ?? []).flatMap((x) => [x.title, x.company]),
        ].join(" ").toLowerCase();
        return words.every((w) => text.includes(w));
      })
      .sort(bySort(fromSearchPage && f.sort === "fit" ? "new" : f.sort, facts))
      // The years the filter used: the CV card's when the record holds none (a row said "0 years" under "2-8 years").
      .map((p) => {
        const years = facts.get(factIdOf(p))?.years ?? 0;
        return p.years > 0 || !(years > 0) ? p : { ...p, years };
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the place rules read the list useAllPlaces holds
  }, [asked, wide, all, rows, f, facts, fromSearchPage, places]);
  const shown = wide ? matched.slice(0, visible.n) : matched;
  const picked = shown.find((p) => p.id === pickedId) ?? shown[0];
  const open = rows.filter((p) => !CLAIMED[p.id]).length;
  useSwap(cv, picked?.id ?? "");

  const say = (rest: string, bold?: string, warn?: boolean) =>
    setToast((t) => ({ rest, bold, warn, n: (t?.n ?? 0) + 1 }));
  // The next row once this one leaves the list.
  const leave = (p: Person) => {
    const i = shown.indexOf(p);
    setPickedId((shown[i + 1] ?? shown[i - 1])?.id ?? "");
    setLeftIds((ids) => (ids.includes(p.id) ? ids : [...ids, p.id]));
    setRows((r) => r.filter((x) => x.id !== p.id));
  };
  const shortlistInto = (p: Person, to: { id: string; label: string }) => {
    setChoosing(null);
    if (!live) {
      sendToPipeline({ name: p.name, title: p.title, company: p.company, location: p.city, years: p.years, notice: p.noticeDays ?? p.notice * 30, cv: p.cv, channel: "SCOOP" });
      leave(p);
      return say(` shortlisted for ${to.label} (sample)`, p.name);
    }
    void candidateCall({ do: "shortlistMatch", candidateId: p.id, openingId: to.id }).then((r) => {
      if (!r.ok) return say(r.message, undefined, true);
      leave(p);
      say(` ${r.message}`, p.name);
    });
  };
  const shortlist = (p: Person) => {
    if (gate) return say(gate, undefined, true);
    if (search) return search.jobs.length ? setChoosing(p) : say("You have no open positions to add them to.", undefined, true);
    if (live && job) {
      // The old Database CVs "Shortlist" (addToOpening, D7): claims them on this job,
      // into TA Follow-Up; another TA's claim is refused with their name.
      void candidateCall({ do: "shortlistMatch", candidateId: p.id, openingId: job }).then((r) => {
        if (!r.ok) return say(r.message, undefined, true);
        leave(p);
        say(` ${r.message}`, p.name);
      });
      return;
    }
    if (CLAIMED[p.id]) return say(`${CLAIMED[p.id]} already claimed ${p.name}.`, undefined, true);
    // They show on the Pipeline board, in TA Follow-Up (source: the database).
    sendToPipeline({ name: p.name, title: p.title, company: p.company, location: p.city, years: p.years, notice: p.noticeDays ?? p.notice * 30, cv: p.cv, channel: "SCOOP" });
    leave(p);
    say(` shortlisted as set ${setNo} - moved to TA Follow-Up`, p.name);
    setSetNo((n) => n + 1);
  };
  const notFor = (p: Person) => {
    if (search) return; // no job to take them off
    if (gate) return say(gate, undefined, true);
    // Asks once: the second press takes them off.
    if (sure !== p.id) return setSure(p.id);
    setSure("");
    if (job) {
      // Saved for good in the backend, so there is no Undo here.
      void (notForJob({ openingId: job, candidateId: p.id }) as Promise<DoorDone | undefined>).then((done) => {
        if (done && !done.ok) return say(done.message, undefined, true);
        leave(p);
        say(" taken off this job's matches.", p.name);
      });
      return;
    }
    leave(p);
    setUndo(p);
  };
  const rerun = () => {
    if (matching) return;
    // Live: the real engine run (ui/opening:rerunMatching, 25 Nov); the list follows by itself when it saves.
    if (live) {
      setMatching(true);
      void (rerunLive({ openingId: job! }) as Promise<DoorDone | undefined>).then(
        (r) => {
          say(r?.message ?? "Matching could not start. Try again.", undefined, !r?.ok);
          timer.current = setTimeout(() => setMatching(false), r?.ok ? 90_000 : 0);
        },
        () => {
          setMatching(false);
          say("Matching could not start. Try again.", undefined, true);
        },
      );
      return;
    }
    // Matching reads the approved JD; the TA System refuses it before approval.
    if (!jdApproved) return say("Approve the job description first - matching reads it.", undefined, true);
    setMatching(true);
    // ponytail: a stand-in wait; with the backend this is the reverse match.
    timer.current = setTimeout(() => {
      setMatching(false);
      setRanAgo("just now");
    }, 2500);
  };

  // While this view is on screen: up and down move along the list, S shortlists, X takes
  // them off, Space opens the CV and Esc closes it (the hints under the list).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!root.current?.offsetParent || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [role=menu]") || (t.closest("[role=dialog]") && !t.closest("aside"))) return;
      const k = e.key.toLowerCase();
      if (k === "escape" && panel) {
        e.preventDefault();
        setPanel(false);
      } else if (k === "arrowdown" || k === "arrowup") {
        const i = shown.findIndex((p) => p.id === picked?.id);
        const next = shown[i + (k === "arrowdown" ? 1 : -1)];
        if (!next) return;
        e.preventDefault();
        setPickedId(next.id);
        root.current.querySelector(`[data-row="${next.id}"]`)?.scrollIntoView({ block: "nearest" });
      } else if (picked && k === "s") shortlist(picked);
      else if (picked && k === "x") notFor(picked);
      else if (picked && k === " " && !t.closest("button, a")) {
        e.preventDefault();
        setPanel((v) => !v);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
    // shortlist and notFor are rebuilt every render and read the same state as these two.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, picked, panel, sure, rows, gate, search]);

  useLayoutEffect(() => {
    const el = panelEl.current;
    if (!panel || !el) return;
    // The "lift" of a dialog opening over the page.
    gsap.fromTo(el, { opacity: 0, y: 24, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: DUR.base, ease: EASE.out, clearProps: "opacity,transform" });
  }, [panel]);

  const chips = [
    ...(search?.narrowedBy ?? []).map((w, i) => ({ label: `AURA: ${w}`, clear: () => search?.onUnnarrow?.(i) })),
    ...(asked ? [{ label: `AURA: ${asked}`, clear: () => setAsked("") }] : []),
    ...chipsOf(f, setF),
  ];

  const idx = picked ? shown.indexOf(picked) : -1;
  const step = (d: number) => {
    const n = shown[idx + d];
    if (n) setPickedId(n.id);
  };
  const pill = "flex h-[2.23rem] shrink-0 items-center justify-center rounded-full px-[1.14rem] text-[max(0.8395rem,11.5px)] font-medium";
  const keyHint = "rounded-xs bg-white/15 px-1.5 py-0.5 text-caption font-medium text-white";

  // Still reading this opening: a skeleton of the view, never an empty list that looks final (19 Nov).
  if (job && real === undefined) return <ViewSkeleton />;
  return (
    <div ref={root} data-no-rail={search ? "" : undefined} className="flex min-h-0 flex-1 overflow-hidden max-md:flex-col">
      {/* Two pages in one white board: this one is the list; with Filters open the filters are the second page beside it. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col px-[max(1.5rem,14px)] pb-[max(1.25rem,12px)] pt-[max(1.4rem,14px)] max-md:pt-11 md:max-[1400px]:pt-[max(3.4rem,34px)]">
      <div className="flex flex-wrap items-center gap-x-[max(1.25rem,12px)] gap-y-2">
        {search ? <BackButton onClick={search.onBack} label="Back to the search chat" /> : <BackButton />}
        {search ? (
          <>
            <p className="flex items-baseline gap-2 text-small text-ink-2">
              {wide && (
                <span className="text-ink">
                  {matched.length.toLocaleString()} {matched.length === 1 ? "matches" : "match"}
                  {read.unread > 0 ? " so far" : ""} ·
                </span>
              )}
              <Count n={search.more ? Math.max(search.total ?? 0, rows.length + search.more) : rows.length} className="text-h2 text-ink" /> people found
              {!wide && !!search.more && <span className="text-ink-3">· {rows.length.toLocaleString()} shown</span>}
            </p>
            <label className="flex items-center gap-2 text-small text-ink-2">
              <input
                type="checkbox"
                checked={shown.length > 0 && shown.every((p) => ticked.includes(p.id))}
                onChange={(e) => setTicked(e.target.checked ? shown.map((p) => p.id) : [])}
                className="size-[max(1.15rem,15px)] cursor-pointer accent-brand"
              />
              Tick all {shown.length.toLocaleString()}
            </label>
          </>
        ) : (
          <>
            <p className="flex items-baseline gap-2 text-small text-ink-2">
              <Count n={rows.length} className="text-h2 text-ink" /> matched to this job
              {/* Signed in the list already leaves out people on this opening; who claimed them elsewhere is not read here (was sample). */}
              {!live && <span className="text-ink-3">· {open} nobody has claimed</span>}
            </p>
            <button
              type="button"
              onClick={rerun}
              disabled={matching}
              title="Run matching again - it reads the approved JD"
              className="flex items-center gap-2 rounded-full bg-surface-2 px-3 py-1 text-small text-ink-2 hover:bg-surface-3 hover:text-ink disabled:cursor-default"
            >
              <span className={"size-2 rounded-full " + (matching ? "animate-pulse bg-warn" : "bg-success")} />
              {matching ? "Matching…" : `Matching finished ${live ? agoOf(real?.ok ? real.matchedAt : null) : ranAgo}`}
            </button>
          </>
        )}
        {/* Filters open: the list page is narrow and its buttons would sit under the board's middle tab, so they take the second line. */}
        <div className={"flex flex-wrap items-center gap-2 md:ml-auto " + (fOpen ? "md:basis-full md:justify-end" : "")}>
          {ticked.length > 0 && (
            <TickBar
              candidateIds={ticked}
              from={search ? "database" : "database-cvs"}
              openingId={job}
              sample={() => ({
                title: search ? "Database" : "Database CVs",
                columns: ["Name", "Phone", "Email", "LinkedIn", "Current designation", "Current company"],
                rows: rows.filter((p) => ticked.includes(p.id)).map((p) => [p.name, "", "", "", p.title, p.company]),
              })}
              onClear={() => setTicked([])}
            />
          )}
          {search && ticked.length > 0 && (
            <button
              type="button"
              disabled={!all.some((p) => p.cv && ticked.includes(p.id))}
              onClick={() => search.onDownload(all.filter((p) => ticked.includes(p.id)))}
              className="flex h-[max(2.6rem,34px)] items-center rounded-full bg-brand px-4 text-small font-medium text-white hover:bg-brand-strong disabled:opacity-40"
            >
              Download CVs
            </button>
          )}
          {search?.ready && (
            <button type="button" onClick={search.ready.save} title={`${search.ready.label} ready`} className="flex h-[max(2.6rem,34px)] items-center rounded-full border border-brand bg-brand-tint px-4 text-small font-medium text-brand">
              Save the download
            </button>
          )}
          <button
            ref={fBtn}
            type="button"
            onClick={() => setFOpen((v) => !v)}
            aria-expanded={fOpen}
            className={(fOpen ? "hidden " : "") + "flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-small font-medium text-ink hover:border-border-strong aria-expanded:border-border-strong aria-expanded:bg-surface-2"}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="size-3.5" aria-hidden="true">
              <path d="M4 6h16M7 12h10M10 18h4" />
            </svg>
            Filters
            {countOf(f) > 0 && <span className="rounded-full bg-ink px-2 py-0.5 text-caption font-medium leading-none text-white">{countOf(f)}</span>}
          </button>
          {!search && <Link
            href={`/database?for=${encodeURIComponent(getJd().title)}`}
            className={(fOpen ? "hidden " : "") + "flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-small font-medium text-ink hover:border-border-strong"}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="size-3.5" aria-hidden="true">
              <ellipse cx="12" cy="5.5" rx="8" ry="3" />
              <path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
            </svg>
            Search the whole database
          </Link>}
        </div>
      </div>

      {gate && <WorkdayBlocked what="shortlist candidates" className="mt-3" />}

      <FilterChips chips={chips} className="mt-[max(0.9rem,10px)]" />

      <div className="relative mt-[max(1rem,10px)] flex min-h-0 flex-1 gap-[max(1.25rem,12px)] max-md:flex-col">
        {/* One row per person (owner's Figma 1515:7533): score, who, career, why. */}
        <ul aria-label="Matches" className="flex min-w-0 flex-1 flex-col overflow-y-auto">
          {shown.length === 0 && (
            <li className="flex flex-col items-start gap-2 rounded-md bg-surface-2 p-4 text-small text-ink-2">
              {search?.narrowing
                ? "AURA is narrowing this list…"
                : rows.length
                ? read.reading
                  ? "Nobody so far - still reading everyone the search found…"
                  : read.unread > 0
                    ? "Nobody in the people read so far - some could not be read."
                    : "Nobody here with these filters."
                : search?.narrowedBy?.length
                  ? "Nobody in this list matches that. Take the AURA filter off to see them again."
                  : search
                  ? "Nobody left in this search."
                  : real?.ok && real.status === "running"
                    ? "Matching is running - the list fills in about a minute."
                    : real?.ok && real.status === "error"
                      ? "The last matching run failed. Run matching again."
                      : "No matches waiting. Run matching again for new ones."}
              {chips.length > 0 && (
                <button type="button" onClick={() => chips.forEach((c) => c.clear())} className="font-medium text-brand hover:underline">
                  Clear the filters
                </button>
              )}
            </li>
          )}
          {shown.map((p) => {
            const on = p.id === picked?.id;
            const career = p.career ?? [{ period: "Now", title: p.title, company: p.company }];
            const bits = reasonOf({ ...p, why: undefined }).split(" · ");
            // A search says why in its own words (first), then the same experience and notice ticks;
            // a real match leads with its own reason, the sample keeps its tags.
            const fit = search
              ? [...(p.why ? [{ ok: !p.unsure, t: p.why.split(" · ")[0] }] : []), ...factTicks(p)]
              : [...(p.why ? [{ ok: true, t: p.why }] : bits.slice(0, -2).map((t) => ({ ok: true, t }))), { ok: true, t: `${p.years} years of experience` }, { ok: p.notice <= 1, t: bits[bits.length - 1] }].slice(0, 3);
            return (
              <li key={p.id} className="group relative border-b border-border last:border-0">
                <input
                  type="checkbox"
                  checked={ticked.includes(p.id)}
                  onChange={() => flip(p.id)}
                  aria-label={`Tick ${p.name}`}
                  className={"absolute left-1.5 " + ROW_CHECK + " z-10 size-[max(1.15rem,15px)] -translate-y-1/2 cursor-pointer accent-brand transition-opacity " + (ticked.length ? "" : "opacity-0 group-hover:opacity-100 focus:opacity-100 max-md:opacity-100")}
                />
                <button
                  type="button"
                  data-row={p.id}
                  onClick={() => {
                    setPickedId(p.id);
                    setPanel(true);
                  }}
                  // The CV is read ahead once the pointer rests on the row (120 ms, two at a
                  // time - 2 Dec 2026: every row passed over used to download its whole CV).
                  onPointerEnter={() => p.cv && warmOnHover(p.cv)}
                  onPointerLeave={warmCancel}
                  aria-current={on ? "true" : undefined}
                  className={rowGrid(fOpen) + "w-full rounded-lg " + ROW_PAD + " pl-11 pr-[max(16.5rem,170px)] text-left transition-colors max-md:pr-[max(11rem,120px)] " + (on ? "bg-canvas" : "hover:bg-canvas/60")}
                >
                  <span className={ROW_WHO}>
                    <Ring score={p.score} />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-h3 font-medium text-ink">{p.name}</span>
                        {CLAIMED[p.id] && (
                          <span className="shrink-0 rounded-full bg-surface-3 px-2 py-0.5 text-caption text-ink-2">{CLAIMED[p.id]}&apos;s</span>
                        )}
                      </span>
                      {p.flag && <span className="w-fit max-w-full truncate rounded-full bg-warn-soft px-2 py-0.5 text-caption font-medium text-warn">{p.flag}</span>}
                      <span className="truncate text-small text-ink-3">
                        {p.years > 0 ? `${p.years} years` : "Years not on file"} · {p.city}
                        {p.away && p.away !== `0 km from ${p.city}` ? ` · ${p.away}` : ""}
                      </span>
                    </span>
                  </span>
                  <CareerColumns career={career} fit={fit} />
                </button>
                {/* Shown on the picked row and on hover; a tap picks the row first on a phone. */}
                {!CLAIMED[p.id] && (
                  <div className={"absolute right-14 max-md:right-7 " + ROW_ACT + " flex -translate-y-1/2 items-center gap-2 " + (on ? "" : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100")}>
                    {!search && <button
                      type="button"
                      onClick={() => notFor(p)}
                      onBlur={() => setSure("")}
                      aria-label={sure === p.id ? "Press again to take them off" : "Not for this job"}
                      title={sure === p.id ? "Press again to take them off" : "Not for this job (X)"}
                      className={"flex size-[max(2.6rem,34px)] items-center justify-center rounded-full border " + (sure === p.id ? "border-danger/40 bg-danger-soft text-danger" : "border-border-strong bg-surface text-ink-2 hover:bg-surface-2")}
                    >
                      <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.33" strokeLinecap="round" aria-hidden="true">
                        <path d="M12 4 4 12M4 4l8 8" />
                      </svg>
                    </button>}
                    <button type="button" onClick={() => shortlist(p)} title="Shortlist (S)" className="flex h-[max(2.6rem,34px)] items-center rounded-full bg-brand px-5 text-small font-medium text-white hover:bg-brand-strong">
                      Shortlist
                    </button>
                  </div>
                )}
              </li>
            );
          })}
          {wide && matched.length > shown.length && (
            <li className="flex items-center justify-center py-[max(1.25rem,14px)]">
              <button
                type="button"
                onClick={() => setVisible((v) => ({ ...v, n: v.n + SHOW_STEP }))}
                className="flex h-[max(2.6rem,34px)] items-center gap-2 rounded-full border border-border-strong bg-surface px-5 text-small font-medium text-ink transition-colors hover:border-brand"
              >
                {`See ${Math.min(SHOW_STEP, matched.length - shown.length)} more · ${(matched.length - shown.length).toLocaleString()} remaining`}
              </button>
            </li>
          )}
          {search && !wide && (search.more ?? 0) > 0 && search.onMore && (
            <li className="flex items-center justify-center py-[max(1.25rem,14px)]">
              <button
                type="button"
                disabled={search.loadingMore}
                onClick={search.onMore}
                className="flex h-[max(2.6rem,34px)] items-center gap-2 rounded-full border border-border-strong bg-surface px-5 text-small font-medium text-ink transition-colors hover:border-brand hover:bg-brand-tint hover:text-brand disabled:opacity-50"
              >
                {search.loadingMore
                  ? `Loading ${Math.min(60, search.more!).toLocaleString()} more… · ${search.more!.toLocaleString()} remaining`
                  : `See ${Math.min(60, search.more!).toLocaleString()} more · ${search.more!.toLocaleString()} remaining`}
              </button>
            </li>
          )}
        </ul>

        {/* The CV and details open in the middle over a blurred page (owner, 2 Dec 2026); their parts keep Figma 1515:7813's sizes. */}
        {panel && picked && createPortal(
          <div className="fixed inset-0 z-[80] flex items-center justify-center p-[max(1.5rem,12px)]">
          <div data-veil aria-hidden="true" className="absolute inset-0 bg-surface/20 backdrop-blur-[6px]" onClick={() => setPanel(false)} />
          <aside
            ref={panelEl}
            role="dialog"
            aria-modal="true"
            aria-label={`${picked.name}'s CV`}
            className="relative flex h-full w-[min(54rem,100%)] flex-col gap-[0.725rem] rounded-[1.45rem] border border-border bg-surface p-[1.036rem] shadow-float"
          >
            <div className="flex shrink-0 items-center gap-[0.62rem]">
              <span className="flex size-[2.487rem] shrink-0 items-center justify-center rounded-full bg-info-soft text-[max(0.7875rem,11px)] font-medium text-info">
                {picked.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}
              </span>
              <div className="flex min-w-0 flex-col">
                <p className="truncate text-[max(1.036rem,13px)] font-medium text-ink">{picked.name}</p>
                <p className="truncate text-[max(0.7875rem,11px)] text-ink-2">
                  {picked.title} · {picked.company} · {picked.years > 0 ? `${picked.years} yrs` : "years not on file"}
                </p>
              </div>
              <span className="shrink-0 rounded-[0.52rem] bg-brand-soft px-[0.415rem] py-[0.1rem] text-[max(0.7875rem,11px)] text-brand">{picked.score}</span>
              <span className="ml-auto shrink-0 text-[max(0.7365rem,11px)] text-ink-3">
                {idx + 1} of {shown.length}
              </span>
              {(
                [
                  ["Previous", -1, "m10 3-5 5 5 5"],
                  ["Next", 1, "m6 3 5 5-5 5"],
                ] as const
              ).map(([l, d, path]) => (
                <button
                  key={l}
                  type="button"
                  disabled={!shown[idx + d]}
                  onClick={() => step(d)}
                  aria-label={l}
                  title={`${l} (${d < 0 ? "↑" : "↓"})`}
                  className="flex size-[2.07rem] shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface text-ink-2 hover:bg-surface-2 disabled:opacity-40 disabled:hover:bg-surface"
                >
                  <svg viewBox="0 0 16 16" className="size-[0.83rem]" fill="none" stroke="currentColor" strokeWidth="1.33" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={path} />
                  </svg>
                </button>
              ))}
              <button
                type="button"
                autoFocus
                onClick={() => setPanel(false)}
                aria-label="Close CV"
                title="Close (Esc)"
                className="flex size-[2.07rem] shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface text-ink-2 hover:bg-surface-2"
              >
                <svg viewBox="0 0 16 16" className="size-[0.83rem]" fill="none" stroke="currentColor" strokeWidth="1.33" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 4 4 12M4 4l8 8" />
                </svg>
              </button>
            </div>
            <p className="flex shrink-0 items-center gap-[0.62rem] rounded-[0.93rem] bg-brand-tint px-[0.83rem] py-[0.62rem] text-[max(0.7875rem,11px)] font-medium text-ink">
              <Image src="/aura-mark.png" alt="" width={24} height={24} className="size-[1.45rem] shrink-0 rounded-full bg-black" />
              {fitOf(picked.score)} fit. {reasonOf(picked)}.{picked.flag ? ` Warning: ${picked.flag}.` : ""}
            </p>
            <div ref={cv} className="min-h-0 flex-1 overflow-y-auto rounded-[0.725rem] border border-border bg-surface">
              {picked.cv ? (
                <CvPages key={picked.cv} src={picked.cv} fit="width" />
              ) : (
                <p className="pt-[15vh] text-center text-body text-ink-3">No CV file on record for {picked.name.split(" ")[0]}.</p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-[0.52rem]">
              {picked.cv && (
                <a href={picked.cv} download onClick={(e) => { if (picked.cv?.startsWith(OLD_SERVER)) { e.preventDefault(); void saveLiveFile(picked.cv, `${picked.name} - CV.pdf`); } }} className={pill + " gap-[0.415rem] border border-border-strong bg-surface text-ink hover:bg-surface-2"}>
                  <svg viewBox="0 0 12 12" className="size-[0.725rem] text-ink-2" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6 1.5v6M3.4 5.4 6 8l2.6-2.6M1.8 10h8.4" />
                  </svg>
                  Download
                </a>
              )}
              {CLAIMED[picked.id] ? (
                <p className="ml-auto text-small text-ink-2">
                  {CLAIMED[picked.id]} already claimed {picked.name.split(" ")[0]}
                </p>
              ) : (
                <>
                  {!search && <button
                    type="button"
                    onClick={() => notFor(picked)}
                    onBlur={() => setSure("")}
                    className={pill + " ml-auto border " + (sure === picked.id ? "border-danger/40 bg-danger-soft text-danger" : "border-border-strong bg-surface text-ink hover:bg-surface-2")}
                  >
                    {sure === picked.id ? "Press again to take them off" : "Not for this job"}
                  </button>}
                  <button type="button" onClick={() => shortlist(picked)} className={pill + (search ? " ml-auto" : "") + " bg-brand text-white hover:bg-brand-strong"}>
                    Shortlist
                  </button>
                </>
              )}
            </div>
          </aside>
          </div>,
          document.body,
        )}
      </div>

      {/* The AURA bar and the key hints (Figma 1515:7783 / 1515:7533): ask AURA in words to
          narrow the list; Enter keeps the people whose record has all the words. */}
      <div className="relative isolate mt-3 flex shrink-0 flex-wrap items-center justify-center gap-5">
        <AuraBarGlow className="-bottom-8" />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const t = ask.trim();
            if (!t) return;
            if (search?.onAsk) {
              setAsk("");
              return search.onAsk(t);
            }
            setAsked(t);
            setAsk("");
          }}
          className="flex h-[3.75rem] w-[min(40rem,100%)] items-center gap-3 rounded-full border-[1.5px] border-transparent bg-[linear-gradient(white,white),linear-gradient(90deg,var(--color-aura-1),var(--color-aura-2),var(--color-aura-3),var(--color-aura-4))] [background-clip:padding-box,border-box] [background-origin:border-box] py-2 pl-2.5 pr-2 shadow-float"
        >
          <Image src="/aura-mark.png" alt="" width={40} height={40} className="size-10 shrink-0 rounded-full bg-black" />
          <input
            value={ask}
            onChange={(e) => setAsk(e.target.value)}
            placeholder={search?.narrowing ? "AURA is narrowing this list…" : "Type or speak — ask AURA to narrow the list"}
            aria-label="Ask AURA to narrow the list"
            className="min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-ink-3"
          />
          <button type="button" disabled title="Chat with AURA opens here once it is wired to the backend" aria-label="Open chat" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-2 opacity-60">
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.33" strokeLinejoin="round" aria-hidden="true">
              <path d="M2.5 3.5h11v7.5H7l-3 2.5V11H2.5z" />
            </svg>
          </button>
          <button type="button" disabled={!mic.ok} onClick={mic.toggle} aria-pressed={mic.on} title={mic.ok ? (mic.on ? "Stop listening" : "Speak") : "Speaking is not available in this browser"} aria-label={mic.on ? "Stop listening" : "Speak"} className={"relative flex size-5 shrink-0 items-center justify-center disabled:opacity-40 " + (mic.on ? "text-danger" : "text-ink-2 hover:text-ink")}>
            {mic.on && <ListenPulse />}
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <rect x="7.5" y="2.5" width="5" height="10" rx="2.5" />
              <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" />
            </svg>
          </button>
          <button disabled={!ask.trim() || !!search?.narrowing} aria-label="Send" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-ink text-white hover:bg-ink/85 disabled:opacity-40">
            <svg viewBox="0 0 18 18" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 15V3M3.8 8.2 9 3l5.2 5.2" />
            </svg>
          </button>
        </form>
        {/* The keys only do something with people in the list (owner, 20 Nov 2026: the box showed on an empty one). */}
        {shown.length > 0 && !fOpen && <p className="flex items-center gap-4 rounded-full bg-ink px-5 py-3 text-small text-white max-md:hidden">
          <span className="flex items-center gap-2"><kbd className={keyHint}>↑ ↓</kbd> move</span>
          <span className="flex items-center gap-2"><kbd className={keyHint}>S</kbd> shortlist</span>
          {!search && <span className="flex items-center gap-2"><kbd className={keyHint}>X</kbd> not for this job</span>}
          <span className="flex items-center gap-2"><kbd className={keyHint}>Space</kbd> open the CV</span>
        </p>}
      </div>
      </div>
        {/* The filters slide in from the right edge (owner's Figma 1515:3487); the list shrinks to make room. */}
        {fOpen && (
          <FiltersPanel
            applied={f}
            rows={all}
            facts={facts}
            places={places}
            status={search && <ReadStatus read={read} listed={all.length + leftIds.length} found={Math.max(search.total ?? 0, rows.length + leftIds.length + (search.more ?? 0))} />}
            onLive={setF}
            onAsk={(t) => (search?.onAsk ? search.onAsk(t) : setAsked(t))}
            onClear={() => {
              setF({ ...ANY });
              setAsked("");
            }}
            onClose={() => {
              setFOpen(false);
              requestAnimationFrame(() => fBtn.current?.focus());
            }}
            onApply={(d) => {
              setF(d);
              setFOpen(false);
              requestAnimationFrame(() => fBtn.current?.focus());
            }}
          />
        )}

      {undo && (
        <div role="status" className="fixed bottom-[max(4rem,48px)] left-1/2 z-[90] flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3 rounded-full bg-ink px-[max(1.3rem,14px)] py-[max(0.7rem,8px)] text-[max(0.9125rem,13.5px)] text-white shadow-float">
          <span>
            <b className="font-semibold">{undo.name}</b> will not be matched to this job again
          </span>
          <button
            type="button"
            onClick={() => {
              setRows((r) => [...r, undo].sort((a, b) => b.score - a.score));
              setPickedId(undo.id);
              setUndo(null);
            }}
            className="font-medium text-brand-leaf hover:underline"
          >
            Undo
          </button>
        </div>
      )}
      {choosing && search && createPortal(
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-[max(1.5rem,12px)]"
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            setChoosing(null);
          }}
        >
          <div aria-hidden="true" className="absolute inset-0 bg-surface/20 backdrop-blur-[6px]" onClick={() => setChoosing(null)} />
          <div role="dialog" aria-modal="true" aria-label={`Shortlist ${choosing.name}`} className="relative flex max-h-full w-[min(30rem,100%)] flex-col gap-1 overflow-y-auto rounded-lg border border-border bg-surface p-4 shadow-float">
            <p className="px-3 text-h3 font-medium text-ink">Shortlist {choosing.name}</p>
            <p className="px-3 pb-2 text-small text-ink-3">Which job? This claims them for you on it.</p>
            {search.jobs.map((j, i) => (
              <button key={j.id} type="button" autoFocus={i === 0} onClick={() => shortlistInto(choosing, j)} className="rounded-sm px-3 py-2.5 text-left text-small text-ink hover:bg-surface-2">
                {j.label}
              </button>
            ))}
            <button type="button" onClick={() => setChoosing(null)} className="self-end rounded-full px-4 py-2 text-small text-ink-2 hover:bg-surface-2">
              Cancel
            </button>
          </div>
        </div>,
        document.body,
      )}
      {toast && <Toast key={toast.n} bold={toast.bold} rest={toast.rest} warn={toast.warn} />}
    </div>
  );
}

/** The match score ring (Figma 713:1660, from shane123-tech's branch): a 4px arc from
 *  the top, as far round as the score - dark green from 85, leaf green below. */
export function FitTick({ ok }: { ok: boolean }) {
  return (
    <span aria-hidden="true" className={"flex size-[1.05rem] shrink-0 items-center justify-center rounded-full " + (ok ? "bg-success-soft text-success" : "bg-warn-soft text-warn")}>
      <svg viewBox="0 0 12 12" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d={ok ? "m2.5 6.2 2.3 2.3 4.7-4.9" : "M3 6h6"} />
      </svg>
    </span>
  );
}

export function Ring({ score }: { score: number }) {
  const r = 24;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative flex size-[max(3.25rem,40px)] shrink-0 items-center justify-center text-small font-medium text-ink" title={`${score} match`}>
      <svg viewBox="0 0 52 52" fill="none" strokeWidth="4" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
        <circle cx="26" cy="26" r={r} className="stroke-surface-2" />
        <circle cx="26" cy="26" r={r} strokeDasharray={`${(c * score) / 100} ${c}`} className={score >= 85 ? "stroke-brand" : "stroke-brand-leaf"} />
      </svg>
      {score}
    </span>
  );
}

const BOX = "rounded-lg border border-border bg-surface hover:border-border-strong";
const FOCUS = "focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/30";

/** How many of the people found the counts cover: still reading, stopped, or done with some who cannot be listed. */
function ReadStatus({ read, listed, found }: { read: ReturnType<typeof useWholeRead>; listed: number; found: number }) {
  const n = (x: number) => x.toLocaleString();
  if (read.reading) return <>Reading {n(Math.max(0, found - read.unread))} of {n(found)}…</>;
  if (read.unread > 0)
    return (
      <>
        Counts cover {n(Math.max(0, found - read.unread))} of {n(found)}.{" "}
        <button type="button" onClick={read.retry} className="font-medium text-brand hover:underline">Try again</button>
      </>
    );
  return (
    <>
      {listed < found && <>{n(found - listed)} of {n(found)} not listed: repeats, no contact details, or past the list&apos;s limit. </>}
      {read.noFacts > 0 && <>CV details could not be read for {n(read.noFacts)} people, so some filters may miss them.</>}
    </>
  );
}

export function FiltersPanel(props: {
  applied: Filters;
  /** What "Clear all" goes back to; a view in arrival order passes NEWEST. */
  base?: Filters;
  rows: Person[];
  facts?: ReadonlyMap<string, ChipFacts>;
  onClose: () => void;
  onApply: (f: Filters) => void;
  onAsk: (words: string) => void;
  onClear: () => void;
  /** Every change is applied to the list at once (no waiting for the Show button). */
  onLive: (d: Filters) => void;
  places: PlaceIndex | null;
  /** The job's country: "Local" and "Expat" mean for this job. */
  homeCountry?: string;
  /** How much of the list the counts cover, when it is still being read. */
  status?: ReactNode;
}) {
  const home = props.homeCountry ?? HOME;
  const base = props.base ?? ANY;
  const panelRef = useRef<HTMLDivElement>(null);
  const askRef = useRef<HTMLInputElement>(null);
  const [d, setD] = useState(props.applied);
  const [ask, setAsk] = useState("");
  // One row open at a time, like the owner's sheet.
  const [openRow, setOpenRow] = useState("");
  const { onLive } = props;
  useEffect(() => onLive(d), [d, onLive]);
  // A filter chip removed on the list side (or Clear the filters) shows here too.
  const { applied } = props;
  const [seenApplied, setSeenApplied] = useState(applied);
  if (applied !== seenApplied) {
    setSeenApplied(applied);
    if (JSON.stringify(d) !== JSON.stringify(applied)) setD(applied);
  }
  // `places` is in the memos because the place rules read its list once it has loaded (useAllPlaces).
  const { rows, facts, places } = props;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the place rules read the list useAllPlaces holds
  const n = useMemo(() => rows.filter(keep(d, home, facts)).length, [rows, facts, d, home, places]);
  // Structured Country -> District/City -> Town for every listed person (chip card first, record fallback).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the place rules read the list useAllPlaces holds
  const rowWheres = useMemo(() => rows.map((p) => whereOfPerson(p, facts?.get(factIdOf(p)))), [rows, facts, places]);
  const countryTallies = useMemo(() => tally(rowWheres, (w) => w.country), [rowWheres]);
  const countryOptions = distinct([...countryTallies.map(([c]) => c), ...(d.countries ?? [])]).map((c) => {
    const cnt = countryTallies.find(([x]) => x.toLowerCase() === c.toLowerCase())?.[1] ?? 0;
    return { value: c, label: `${c} (${cnt})` };
  });
  const scoped = rows
    .map((p, i) => ({ p, w: rowWheres[i] }))
    .filter(({ p }) => !d.countries?.length || d.countries.some((c) => chipCountryMatches(p, facts?.get(factIdOf(p)), c)));
  const toggleCountry = (c: string) => {
    const cur = d.countries ?? [];
    const next = cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c];
    if (!next.length) {
      setD((x) => ({ ...x, countries: [] }));
      return;
    }
    const nextSet = new Set(next.map((x) => x.toLowerCase()));
    const allowed = new Set(
      rowWheres
        .filter((w) => !!w.country && nextSet.has(w.country.toLowerCase()))
        .flatMap((w) => [w.district, w.town].filter(Boolean).map((s) => s!.toLowerCase())),
    );
    // Drop any picked District/City that does not belong to the newly chosen country set.
    setD((x) => ({ ...x, countries: next, where: x.where.filter((w) => allowed.has(w.toLowerCase())) }));
  };
  const clean = JSON.stringify(d) === JSON.stringify(base);
  const sorts = SORTS.filter((s) => s.value !== "new" || base.sort === "new");
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setD((x) => ({ ...x, [k]: v }));
  const num = (v: string) => (v === "" ? null : Number(v));
  const listSet = (k: ListKey) => (v: string[]) => setD((x) => ({ ...x, lists: { ...x.lists, [k]: v } }));
  const active = countOf(d);
  const yearsText =
    d.minYears !== null && d.maxYears !== null ? `${d.minYears} – ${d.maxYears} years` : d.minYears !== null ? `${d.minYears}+ years` : d.maxYears !== null ? `Up to ${d.maxYears} years` : "";
  const row = (id: string, label: string, summary: string, body: ReactNode | (() => ReactNode)) => (
    <FRow key={id} label={label} summary={summary} open={openRow === id} onToggle={() => setOpenRow((o) => (o === id ? "" : id))}>
      {/* Built only while open: a closed row over thousands of people cost time on every key. */}
      {openRow === id && (typeof body === "function" ? body() : body)}
    </FRow>
  );
  const pend = (g: 1 | 2 | 3) =>
    PENDING.filter((p) => p.group === g && SHOW_PENDING.has(p.key)).map((p) => {
      const v = d.pending[p.key] ?? [];
      const put = (x: string[]) => setD((o) => ({ ...o, pending: { ...o.pending, [p.key]: x } }));
      const multi = p.key === "level" || p.key === "age";
      return row(
        "p-" + p.key,
        p.label,
        v.join(", "),
        p.options ? (
          <Pick
            options={p.options.map((o) => ({ value: o, label: o }))}
            value={v[0] ?? ""}
            many={multi ? v : undefined}
            onChange={(x) => put(multi ? (v.includes(x) ? v.filter((y) => y !== x) : [...v, x]) : x ? [x] : [])}
          />
        ) : (
          <Words label={p.label} values={v} onChange={put} hideLabel />
        ),
      );
    });
  const words = (k: ListKey) => {
    const label = LISTS.find(([key]) => key === k)![1];
    const v = d.lists[k] ?? [];
    return row(k, label, v.join(", "), () => listBody(k, label, v));
  };
  const listBody = (k: ListKey, label: string, v: string[]): ReactNode => {
    // Tags come from what the listed candidates' chip cards (or fallback records) actually hold.
    const rowValues = props.rows.flatMap((p) => valuesOf(k, p, props.facts?.get(factIdOf(p))));
    const values = [...rowValues, ...v];
    let body: ReactNode;
    if (k === "nationality") {
      // Local, Expat, then the nationalities on this list, each with how many it would keep (9 Dec 2026).
      const kept = (x: string) => props.rows.filter(keep({ ...ANY, lists: { ...ANY.lists, nationality: [x] } }, home, props.facts)).length;
      body = (
        <Pick
          options={distinct(["Local", "Expat", ...values]).map((x) => ({ value: x, label: `${x} (${kept(x)})` }))}
          value=""
          many={v}
          onChange={(x) => listSet(k)(v.includes(x) ? v.filter((y) => y !== x) : [...v, x])}
          note="With no nationality on file, where they live decides. With neither on file, they count as Local and as Expat."
        />
      );
    } else if (k === "titles") {
      body = <Words label={label} values={v} onChange={listSet(k)} hideLabel />;
    } else if (k === "skills") {
      // Top skill chips present across the listed candidates, plus free-text typing underneath.
      const freq = new Map<string, { display: string; count: number }>();
      for (const s of rowValues) {
        const key = s.toLowerCase();
        const prev = freq.get(key);
        if (prev) prev.count++;
        else freq.set(key, { display: s, count: 1 });
      }
      const topSkills = [...freq.values()]
        .sort((a, b) => b.count - a.count || a.display.localeCompare(b.display))
        .slice(0, 20)
        .map((x) => x.display);
      body = (
        <div className="flex flex-col gap-1 pb-2">
          {topSkills.length > 0 && (
            <Pick
              options={topSkills.map((x) => ({ value: x, label: x }))}
              value=""
              many={v}
              onChange={(x) => listSet(k)(v.some((y) => y.toLowerCase() === x.toLowerCase()) ? v.filter((y) => y.toLowerCase() !== x.toLowerCase()) : [...v, x])}
            />
          )}
          <Words label={label} values={v} onChange={listSet(k)} hideLabel />
        </div>
      );
    } else {
      body = (
        <Pick
          options={distinct(values).map((x) => ({ value: x, label: x }))}
          value=""
          many={v}
          onChange={(x) => listSet(k)(v.includes(x) ? v.filter((y) => y !== x) : [...v, x])}
        />
      );
    }
    return body;
  };

  // Slides in from the right while the list shrinks; the content keeps its width (min-w on the inner box) so nothing re-wraps.
  useLayoutEffect(() => {
    if (panelRef.current) gsap.from(panelRef.current, { width: 0, opacity: 0, duration: DUR.base, ease: EASE.out, clearProps: "width,opacity" });
    askRef.current?.focus();
  }, []);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Filters"
      onKeyDown={(e) => e.key === "Escape" && props.onClose()}
      className="@container flex w-[min(46rem,48%)] shrink-0 flex-col overflow-hidden border-l border-border bg-surface max-md:max-h-[70%] max-md:w-auto max-md:border-l-0 max-md:border-t"
    >
      <div className="flex min-h-0 min-w-[min(38rem,100%)] flex-1 flex-col gap-[max(1rem,12px)] px-[max(1.6rem,16px)] pb-[max(1.1rem,12px)] pt-[max(1.3rem,14px)]">
        <div className="flex items-center gap-3">
          <p className="text-[max(1.5rem,18px)] text-ink">Filters</p>
          {active > 0 && <span className="rounded-full bg-ink px-2.5 py-0.5 text-caption font-medium text-white">{active}</span>}
          <button
            type="button"
            onClick={() => {
              setD(base);
              props.onClear(); // the list shows everyone at once, no "Show" press needed
              setOpenRow("");
            }}
            disabled={clean}
            className="ml-auto text-[max(0.875rem,12px)] font-medium text-brand hover:underline disabled:text-ink-3 disabled:no-underline"
          >
            Clear all
          </button>
          <button
            type="button"
            onClick={props.onClose}
            aria-label="Close filters"
            title="Close (Esc)"
            className="flex size-[max(2.5rem,32px)] items-center justify-center rounded-full bg-canvas text-ink-2 hover:bg-surface-3 hover:text-ink"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" className="size-4" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        {/* Ask AURA in words to narrow the list (same as the bar under the list). */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const t = ask.trim();
            if (!t) return;
            props.onAsk(t);
            setAsk("");
          }}
          className="flex h-[max(3.75rem,44px)] shrink-0 items-center gap-3 rounded-full border-[1.5px] border-transparent bg-[linear-gradient(white,white),linear-gradient(90deg,var(--color-aura-1),var(--color-aura-2),var(--color-aura-3),var(--color-aura-4))] [background-clip:padding-box,border-box] [background-origin:border-box] py-1.5 pl-2 pr-1.5"
        >
          <Image src="/aura-mark.png" alt="" width={40} height={40} className="size-10 shrink-0 rounded-full bg-black" />
          <input
            ref={askRef}
            value={ask}
            onChange={(e) => setAsk(e.target.value)}
            placeholder="Type or speak — “8+ years, in Colombo, not from Virtusa”"
            aria-label="Ask AURA to narrow the list"
            className="min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-ink-3"
          />
          <button disabled={!ask.trim()} aria-label="Send" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-ink text-white hover:bg-ink/85 disabled:opacity-40">
            <svg viewBox="0 0 18 18" className="size-[1.125rem]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 15V3M3.8 8.2 9 3l5.2 5.2" />
            </svg>
          </button>
        </form>

        {active > 0 && <FilterChips chips={chipsOf(d, setD)} />}

        <div className="grid min-h-0 flex-1 grid-cols-1 content-start gap-x-[max(2.4rem,24px)] overflow-y-auto @min-[30rem]:grid-cols-2">
          <div className="flex min-w-0 flex-col">
            <FGroup>Experience and role</FGroup>
            {row(
              "years",
              "Experience",
              yearsText,
              <div className="grid grid-cols-2 gap-x-[max(1rem,10px)] pb-3.5">
                <Choice label="From" value={d.minYears ?? ""} onChange={(v) => set("minYears", num(v))}>
                  <option value="">Any</option>
                  {YEARS.map((y) => (
                    <option key={y} value={y} disabled={d.maxYears !== null && y > d.maxYears}>
                      {y} years
                    </option>
                  ))}
                </Choice>
                <Choice label="To" value={d.maxYears ?? ""} onChange={(v) => set("maxYears", num(v))}>
                  <option value="">Any</option>
                  {YEARS.map((y) => (
                    <option key={y} value={y} disabled={d.minYears !== null && y < d.minYears}>
                      {y} years
                    </option>
                  ))}
                </Choice>
              </div>,
            )}
            {pend(1)}
            {words("titles")}
            {words("skills")}
            {row(
              "industries",
              "Industries",
              (d.lists.industries ?? []).join(" · "),
              <IndustriesPicker rows={props.rows} values={d.lists.industries ?? []} onChange={listSet("industries")} />,
            )}
            {row(
              "education",
              "Education",
              [...(d.lists.qualifications ?? []), ...(d.lists.schools ?? [])].join(" · "),
              <EducationPicker
                rows={props.rows}
                facts={props.facts}
                degrees={d.lists.qualifications ?? []}
                colleges={d.lists.schools ?? []}
                onDegrees={listSet("qualifications")}
                onColleges={listSet("schools")}
              />,
            )}
            <FGroup>Company</FGroup>
            {words("company")}
            {words("past")}
            {words("companyTypes")}
          </div>
          <div className="flex min-w-0 flex-col">
            <FGroup>Person</FGroup>
            {row(
              "country",
              "Country",
              (d.countries ?? []).join(" · "),
              countryOptions.length ? (
                <Pick options={countryOptions} value="" many={d.countries ?? []} onChange={toggleCountry} />
              ) : (
                <p className="pb-3 text-small text-ink-3">No countries on file for this list.</p>
              ),
            )}
            {row(
              "city",
              "District / City",
              d.where.map((w) => { const x = districtOf(w); return x && x !== w ? `${w}, ${x}` : w; }).join(" · "),
              () => (
                <LocationSearch
                  values={d.where}
                  onChange={(v) => set("where", v)}
                  wheres={scoped.map((x) => x.w)}
                  countOf={(place) => scoped.filter(({ p }) => chipPlaceMatches(p, facts?.get(factIdOf(p)), place)).length}
                  selectedCountries={d.countries ?? []}
                />
              ),
            )}
            {words("nationality")}
            {words("workedIn")}
            {words("languages")}
            {pend(2)}
            {row(
              "gender",
              "Gender",
              d.gender,
              <Pick options={GENDERS.filter((o) => o.value).map((o) => ({ value: o.value, label: o.label }))} value={d.gender} onChange={(v) => set("gender", v)} note="Includes anyone with no gender on file." />,
            )}
            <FGroup>This list</FGroup>
            {pend(3)}
            {row("fit", "Fit", d.fit === "any" ? "" : fitLabel(d.fit), <Pick options={FITS.map((x) => ({ value: x.value, label: x.label }))} value={d.fit} onChange={(v) => set("fit", (v || "any") as FitValue)} />)}
            {row(
              "sort",
              "Sort by",
              d.sort === base.sort ? "" : (sorts.find((s) => s.value === d.sort)?.label ?? ""),
              <Pick options={sorts} value={d.sort} onChange={(v) => set("sort", (v || base.sort) as SortKey)} />,
              )}
          </div>
        </div>

        {props.status && <p role="status" className="shrink-0 text-caption text-ink-3">{props.status}</p>}
        <div className="flex shrink-0 items-center gap-4 pt-1">
          <span className="ml-auto shrink-0 text-[max(0.875rem,12px)] text-ink-2">{n === 1 ? "1 person matches" : `${n} people match`}</span>
          <button
            type="button"
            onClick={() => props.onApply(d)}
            className="flex h-[max(3rem,40px)] items-center rounded-full bg-ink px-6 text-small font-medium text-white hover:bg-ink/85"
          >
            {n === 0 ? "Show no one" : n === 1 ? "Show 1 person" : `Show ${n} people`}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Dynamic District / City picker scoped strictly to the matched candidates (and selected countries).
 *  Zero hardcoded cities: shows only districts, cities, and towns actually present in `props.wheres`. */
type Where = NonNullable<ChipFacts["where"]>;
/** How many of the listed people are at each value, most first. */
const tally = (ws: Where[], pick: (w: Where) => string | null) => {
  const m = new Map<string, number>();
  for (const w of ws) { const v = pick(w); if (v) m.set(v, (m.get(v) ?? 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

function LocationSearch(props: { values: string[]; onChange: (v: string[]) => void; wheres: Where[]; countOf: (place: string) => number; selectedCountries: string[] }) {
  const [q, setQ] = useState("");
  const low = (x: string) => x.toLowerCase();
  const t = low(q.trim());
  const ws = props.wheres.filter((w) => !!(w.district || w.town));
  const picked = new Set(props.values.map(low));

  // Primary bucket per person: Sri Lanka uses District; other countries use District/Emirate or City (e.g. Dubai, Doha, London).
  const isLk = (w: Where) => low(w.country ?? "") === "sri lanka";
  const primaryOf = (w: Where) => (isLk(w) ? w.district : (w.district ?? w.town));
  const primaryKind = (v: string) => (ws.some((w) => isLk(w) && low(w.district ?? "") === low(v)) ? "District" : "City");

  const primaryList = tally(ws, primaryOf).map(([v, n]) => ({
    value: v,
    hint: primaryKind(v),
    n,
    parentDistrict: null as string | null,
  }));

  // Track each town's parent district so picking a town inside an already-picked district replaces the broader parent.
  const townParent = new Map<string, string>();
  for (const w of ws) {
    if (w.town && w.district && low(w.town) !== low(w.district) && !townParent.has(low(w.town))) {
      townParent.set(low(w.town), w.district);
    }
  }
  const townsIn = (subset: Where[]) =>
    tally(subset, (w) => (w.town && (!w.district || low(w.town) !== low(w.district)) ? w.town : null)).map(([v, n]) => {
      const parent = townParent.get(low(v)) ?? null;
      return { value: v, hint: parent ?? "Town", n, parentDistrict: parent };
    });

  let list: { value: string; hint: string; n: number; parentDistrict: string | null }[];
  if (!t) {
    const inPickedDistrict = ws.filter((w) => !!w.district && picked.has(low(w.district)));
    const seen = new Set<string>();
    list = [...townsIn(inPickedDistrict), ...primaryList].filter((o) => {
      const k = low(o.value);
      return !seen.has(k) && seen.add(k);
    });
  } else {
    const seen = new Set<string>();
    list = [...primaryList, ...townsIn(ws)].filter((o) => {
      const k = low(o.value);
      return !seen.has(k) && seen.add(k) && k.includes(t);
    });
  }
  // The number beside a place is what picking it gives, by the filter's own rule (24 Dec 2026).
  list = list.filter((o) => !picked.has(low(o.value))).slice(0, t ? 10 : 12).map((o) => ({ ...o, n: props.countOf(o.value) }));

  const add = (o: { value: string; parentDistrict: string | null }) => {
    // Drilling from District -> Town replaces the parent District so the filter narrows instead of staying wide.
    const next = o.parentDistrict
      ? props.values.filter((x) => low(x) !== low(o.parentDistrict!))
      : props.values;
    props.onChange([...next, o.value]);
    setQ("");
  };
  return (
    <div className="pb-3.5">
      {props.values.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {props.values.map((v) => (
            <span key={v} className="inline-flex items-center gap-1 rounded-full bg-brand/10 py-1 pl-3 pr-1.5 text-small font-medium text-brand">
              {v}
              <button type="button" onClick={() => props.onChange(props.values.filter((x) => x !== v))} aria-label={"Remove " + v} className="flex size-[1.15rem] items-center justify-center rounded-full hover:bg-surface">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" className="size-3" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && list[0]) {
            e.preventDefault();
            add(list[0]);
          }
        }}
        placeholder={props.selectedCountries.length ? `Search cities in ${props.selectedCountries.join(", ")}` : "Search districts or cities in this list"}
        aria-label="Search districts or cities"
        className={"h-[max(2.4rem,32px)] w-full px-3.5 text-small text-ink outline-none placeholder:text-ink-3 " + BOX + " " + FOCUS}
      />
      <ul className="mt-1.5 flex flex-col">
        {list.map((o) => (
          <li key={o.value}>
            <button
              type="button"
              onClick={() => add(o)}
              className="flex w-full items-center gap-2 rounded-sm px-3 py-1.5 text-left text-small text-ink hover:bg-surface-2"
            >
              {o.value}
              <span className="text-ink-3">{o.hint} · {o.n.toLocaleString()}</span>
            </button>
          </li>
        ))}
        {list.length === 0 && (
          <li className="px-3 py-1.5 text-small text-ink-3">
            {t ? "No city or district called that in this list." : "No districts or cities on file for the selected country."}
          </li>
        )}
      </ul>
    </div>
  );
}

/** A section label in the sheet: small, capitals, grey. */
function FGroup({ children }: { children: ReactNode }) {
  return <p className="pb-1.5 pt-[max(1.1rem,12px)] text-[max(0.69rem,10px)] font-medium uppercase tracking-[0.06em] text-ink-3">{children}</p>;
}

/** One filter row: its name, what it is set to (green) or "Any" (grey), an arrow; the editor opens under it. */
function FRow(props: { label: string; summary: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  const set = !!props.summary;
  return (
    <div className="border-b border-border">
      <button type="button" onClick={props.onToggle} aria-expanded={props.open} className="flex w-full items-center gap-2.5 py-[max(0.8rem,10px)] text-left">
        <span className="shrink-0 text-small text-ink">{props.label}</span>
        <span className={"ml-auto min-w-0 truncate text-[max(0.875rem,12px)] " + (set ? "font-medium text-brand" : "text-ink-3")} title={props.summary}>
          {set ? props.summary : "Any"}
        </span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={"size-3.5 shrink-0 text-ink-3 transition-transform " + (props.open ? "rotate-90" : "")} aria-hidden="true">
          <path d="m9 6 6 6-6 6" />
        </svg>
      </button>
      {props.open && <div className="pb-1">{props.children}</div>}
    </div>
  );
}

/** Pick one: round chips, the chosen one green with a tick; press it again to clear. */
function Pick(props: { options: { value: string; label: string }[]; value: string; onChange: (v: string) => void; note?: string; many?: string[] }) {
  return (
    <div className="pb-3.5">
      <div className="flex flex-wrap gap-2">
        {props.options.map((o) => {
          const on = props.many ? props.many.includes(o.value) : o.value === props.value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => props.onChange(props.many ? o.value : on ? "" : o.value)}
              title={o.label}
              className={"flex max-w-[min(16rem,100%)] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[max(0.8125rem,12px)] " + (on ? "bg-brand/10 font-medium text-brand" : "border border-border text-ink-2 hover:border-border-strong")}
            >
              {on && (
                <svg viewBox="0 0 12 12" className="size-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m2.5 6.2 2.3 2.3 4.7-4.9" />
                </svg>
              )}
              <span className="truncate">{o.label}</span>
            </button>
          );
        })}
        {props.options.length === 0 && <p className="text-small text-ink-3">Nothing to pick from in this list.</p>}
      </div>
      {props.note && <p className="mt-2 text-caption text-ink-3">{props.note}</p>}
    </div>
  );
}

/** A labelled choice, drawn as a quiet pill with its own arrow. */
function Choice(props: { label: string; value: string | number; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-small font-medium text-ink">{props.label}</span>
      <span className={"relative flex " + BOX + " " + FOCUS}>
        <select
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          className="w-full min-w-0 cursor-pointer appearance-none truncate bg-transparent py-[max(0.5rem,6px)] pl-3.5 pr-8 text-small text-ink outline-none"
        >
          {props.children}
        </select>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute right-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </span>
    </label>
  );
}

/** A list filter: type a word and press Enter (or a comma) to add it as a chip;
 *  the cross, or Backspace in an empty box, takes one off. */
function Words(props: { label: string; values: string[]; onChange: (v: string[]) => void; hideLabel?: boolean }) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const add = () => {
    const t = text.trim().replace(/\s+/g, " ");
    setText("");
    if (t && !props.values.some((v) => v.toLowerCase() === t.toLowerCase())) props.onChange([...props.values, t]);
  };
  return (
    <div className="flex min-w-0 flex-col gap-1.5 pb-2">
      {!props.hideLabel && (
        <label htmlFor={id} className="text-small text-ink-2">
          {props.label}
        </label>
      )}
      {/* A press anywhere in the box puts the caret in it (the input is the keyboard way in). */}
      <div onClick={() => input.current?.focus()} className={"flex min-h-[max(2.4rem,32px)] cursor-text flex-wrap items-center gap-1 px-2 py-1 " + BOX + " " + FOCUS}>
        {props.values.map((v) => (
          <span key={v} className="flex min-w-0 max-w-full items-center gap-0.5 rounded-full bg-surface-2 py-0.5 pl-2.5 pr-0.5 text-caption text-ink-2">
            <span className="truncate" title={v}>
              {v}
            </span>
            <button
              type="button"
              onClick={() => props.onChange(props.values.filter((x) => x !== v))}
              aria-label={`Remove ${v}`}
              className="flex size-[max(1.1rem,16px)] shrink-0 items-center justify-center rounded-full opacity-60 hover:bg-surface hover:opacity-100"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" className="size-2.5" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </span>
        ))}
        <input
          ref={input}
          id={id}
          aria-label={props.hideLabel ? props.label : undefined}
          value={text}
          maxLength={60}
          onChange={(e) => setText(e.target.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            } else if (e.key === "Backspace" && !text && props.values.length) {
              props.onChange(props.values.slice(0, -1));
            }
          }}
          placeholder={props.values.length ? "" : "Any"}
          className="h-[max(1.6rem,22px)] min-w-[max(4rem,48px)] flex-1 bg-transparent px-1.5 text-small text-ink outline-none placeholder:text-ink-3"
        />
      </div>
    </div>
  );
}
