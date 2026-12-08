"use client";

import { ViewSkeleton } from "@/app/Skeleton";
import { door, jobFromAddress, useDoorMutation, useDoorQuery, useLive, type Answer, type DoorDone, cvUrl, OLD_SERVER, saveLiveFile, candidateCall } from "@/lib/backend";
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
import { DISTRICTS, GENDERS, NOTICES, TOWNS, countryChoices, countryIn, distinct, districtOf, educationChoices, educationText, factsMatch, inBand, localOf, placeMatches, useAllPlaces } from "./filters";
import { HOME } from "../createRules";
import { usePlaces } from "@/lib/places";
import type { PlaceIndex } from "@/lib/lkPlacesCore";

// ATS · Database CVs - matches from the whole database (owner's design, 14 Nov 2026).
// The old tab's rules (database-search skill §10, §13): matching reads the approved
// JD and keeps a standing list; a match is only a suggestion until a TA shortlists
// it, which claims them (another TA's claim locks the row); "Not for this job" keeps
// them out of later rounds; "Search the whole database" opens the Database chat on
// this job. Sample people from the Database screen - nothing reads the backend yet.
// Merged 14 Nov with shane123-tech's feat/database-cvs-screen: his Figma score ring
// (713:1660), the big count, the CV read ahead on hover, "Open this CV big" and the
// workday line came from there.

/** The Filters panel (owner's Figma "Filter popup", 17 Nov 2026): fit, location,
 *  notice and experience, plus the list filters under "More filters". A list filter
 *  keeps a person when any of its words matches. */
const LISTS = [
  ["company", "Company"],
  ["past", "Past companies"],
  ["skills", "Skills"],
  ["schools", "Schools"],
  ["industries", "Industries"],
  ["titles", "Job titles"],
  ["nationality", "Nationality"],
] as const;
type ListKey = (typeof LISTS)[number][0];
export type Filters = {
  fit: FitValue;
  /** A NOTICES band ("0-30" = a month at most); "" = any; not on file passes. */
  notice: string;
  gender: string;
  education: string;
  /** Places picked in Location (a district = everyone in it, an area = only there); any one matches. */
  where: string[];
  minYears: number | null;
  maxYears: number | null;
  lists: Record<ListKey, string[]>;
  sort: SortKey;
  /** Figma fields with no data behind them yet (see PENDING); kept, never applied by keep(). */
  pending: Record<string, string[]>;
};
type SortKey = "new" | "fit" | "years" | "notice";
/** The fit bands, as the old results show them (fitOf in database/aura). */
const FITS = [
  { value: "any", label: "Any fit" },
  { value: "strong", label: "Strong fit (75+)" },
  { value: "worth", label: "Worth a look (60 – 74)" },
  { value: "loose", label: "Loose fit (under 60)" },
  { value: "unscored", label: "Not scored yet" },
] as const;
type FitValue = (typeof FITS)[number]["value"];
const fitBand = (score: number): Exclude<FitValue, "any"> => score >= 75 ? "strong" : score >= 60 ? "worth" : score > 0 ? "loose" : "unscored";
const fitLabel = (v: FitValue) => FITS.find((x) => x.value === v)?.label ?? v;
const SORTS: { value: SortKey; label: string }[] = [
  { value: "new", label: "Newest first" },
  { value: "fit", label: "Best fit first" },
  { value: "years", label: "Most experience first" },
  { value: "notice", label: "Shortest notice first" },
];
const NO_LISTS = Object.fromEntries(LISTS.map(([k]) => [k, []])) as unknown as Record<ListKey, string[]>;
export const ANY: Filters = { fit: "any", notice: "", gender: "", education: "", where: [], minYears: null, maxYears: null, lists: NO_LISTS, sort: "fit", pending: {} };
/** LinkedIn Job and Scoops start in arrival order, which their lists already have. */
export const NEWEST: Filters = { ...ANY, sort: "new" };
/** Figma 1515:3487 fields the people list has no data for yet. Built, but hidden until the owner approves
 *  (owner, 2 Dec 2026: "have them but hide it from the view for now"). Flip SHOW_PENDING to show them;
 *  they only record a choice - wire each into keep() when its data exists. */
const SHOW_PENDING = new Set<string>(["level"]); // Level approved to show 2 Dec 2026; add a key to show another.
/** shortcut: the level is guessed from the job title (no level field on the CV yet); first match wins, most senior first. "Mid-level" cannot be told apart, so it reads as not known. */
const LEVEL_WORDS: [string, RegExp][] = [
  ["GM / VP", /\b(general manager|vp|vice president|gm)\b/],
  ["AGM / DGM", /\b(agm|dgm|assistant general manager|deputy general manager)\b/],
  ["Director / C-suite", /\b(director|chief|ceo|cfo|coo|cto|cio|president|founder|owner)\b/],
  ["Senior Manager / Head", /\b(senior manager|sr\.? manager|head)\b/],
  ["Lead / Assistant Manager", /\b(lead|assistant manager|supervisor)\b/],
  ["Manager", /\bmanager\b/],
  ["Senior", /\b(senior|sr\.?)\b/],
  ["Intern / Trainee", /\b(intern|trainee)\b/],
  ["Junior / Associate", /\b(junior|jr\.?|associate|executive|assistant)\b/],
];
const levelOf = (title: string) => LEVEL_WORDS.find(([, re]) => re.test(title.toLowerCase()))?.[0] ?? "Level not known";
const PENDING: { key: string; label: string; options?: string[]; group: 1 | 2 | 3 }[] = [
  { key: "level", label: "Level", group: 1, options: ["Intern / Trainee", "Junior / Associate", "Mid-level", "Senior", "Lead / Assistant Manager", "Manager", "Senior Manager / Head", "AGM / DGM", "GM / VP", "Director / C-suite", "Level not known"] },
  { key: "languages", label: "Languages", group: 2 },
  { key: "english", label: "English level", group: 2, options: ["Basic", "Good", "Fluent", "Native"] },
  { key: "age", label: "Age", group: 2, options: ["Under 25", "25 – 35", "35 – 45", "Over 45"] },
  { key: "addons", label: "Add-ons and backups", group: 3, options: ["Add-ons only", "Backups only"] },
];
const YEARS = [2, 3, 5, 8, 10, 12, 15, 20];
const noticeLabel = (band: string) => NOTICES.find((o) => o.value === band)?.label ?? band;

/** How many filters are on (a list filter or Level counts once however many words); shown on the Filters button and the sheet. */
export const countOf = (d: Filters) =>
  (d.fit !== "any" ? 1 : 0) + (d.notice ? 1 : 0) + (d.gender ? 1 : 0) + (d.education ? 1 : 0) + (d.where.length ? 1 : 0) +
  (d.minYears !== null || d.maxYears !== null ? 1 : 0) + LISTS.filter(([k]) => d.lists[k].length).length + (d.pending.level?.length ? 1 : 0);

/** The values one person has for a pick-by-tag filter: the tags offered come from these, so they always follow the results.
 *  Industries, school (the most recent), nationality and the country on file come from the candidate's record (ui/opening:matches);
 *  a country read from their location is the last fallback, so this list is never empty when the list has people. */
const valuesOf = (k: ListKey, p: Person): string[] =>
  k === "company" ? [p.company]
  : k === "past" ? (p.career ?? []).map((c) => c.company).filter((c) => c !== p.company)
  : k === "schools" ? (p.school ? [p.school] : [])
  : k === "industries" ? (p.industries ?? [])
  : k === "nationality" ? distinct([p.nationality, p.country, countryIn(p.city)])
  : [];

/** Local / Expat is against the opening's country (Sri Lanka by default), as on the opening form.
 *  Someone with no country on file stays in either choice, never silently dropped. */
export const keep = (f: Filters, home: string = HOME) => (p: Person) => {
  // Each list reads its own field (valuesOf); job titles and skills are typed and matched in the text.
  const text: Record<ListKey, string> = {
    company: p.company.toLowerCase(),
    past: valuesOf("past", p).join(" ").toLowerCase(),
    skills: [p.title, ...p.tags].join(" ").toLowerCase(),
    schools: valuesOf("schools", p).join(" ").toLowerCase(),
    industries: valuesOf("industries", p).join(" ").toLowerCase(),
    titles: p.title.toLowerCase(),
    nationality: "",
  };
  const local = localOf(p, home);
  const nationalityOk = !f.lists.nationality.length || local === null || f.lists.nationality.some((w) => (w === "Local" ? local : w === "Expat" ? !local : true));
  return (
    (f.fit === "any" || fitBand(p.score) === f.fit) &&
    inBand(p.noticeDays ?? p.notice * 30, f.notice) &&
    factsMatch(p, { gender: f.gender, education: f.education }) &&
    (!f.where.length || f.where.some((w) => placeMatches(p.city, w, p.country))) &&
    (f.minYears === null || p.years >= f.minYears) &&
    (f.maxYears === null || p.years <= f.maxYears) &&
    (!f.pending.level?.length || f.pending.level.includes(levelOf(p.title))) &&
    nationalityOk &&
    LISTS.every(([k]) => k === "nationality" || !f.lists[k].length || f.lists[k].some((w) => text[k].includes(w.toLowerCase())))
  );
};

/** The chosen sort. Not on file (NaN) goes last for both numeric sorts; "new" keeps the list's own order. */
export const bySort = (sort: Filters["sort"]) => (a: Person, b: Person) => {
  if (sort === "new") return 0;
  if (sort === "years") return (b.years || 0) - (a.years || 0);
  if (sort === "notice") {
    const days = (p: Person) => { const d = p.noticeDays ?? p.notice * 30; return Number.isNaN(d) ? 1e9 : d; };
    return days(a) - days(b);
  }
  return b.score - a.score;
};

type Chip = { label: string; clear: () => void };
/** One chip per filter that is on. Each clears with a functional update, so "Clear the filters" can run them all. */
export function chipsOf(f: Filters, setF: (u: (x: Filters) => Filters) => void): Chip[] {
  const years =
    f.minYears !== null && f.maxYears !== null
      ? `${f.minYears}–${f.maxYears} years`
      : f.minYears !== null
        ? `${f.minYears}+ years`
        : `Up to ${f.maxYears} years`;
  return [
    f.fit !== "any" && { label: `Fit: ${fitLabel(f.fit)}`, clear: () => setF((x) => ({ ...x, fit: "any" })) },
    !!f.notice && { label: `Notice: ${noticeLabel(f.notice)}`, clear: () => setF((x) => ({ ...x, notice: "" })) },
    !!f.gender && { label: f.gender, clear: () => setF((x) => ({ ...x, gender: "" })) },
    !!f.education && { label: `Education: ${f.education}`, clear: () => setF((x) => ({ ...x, education: "" })) },
    ...f.where.map((w) => ({ label: w, clear: () => setF((x) => ({ ...x, where: x.where.filter((v) => v !== w) })) })),
    (f.minYears !== null || f.maxYears !== null) && { label: years, clear: () => setF((x) => ({ ...x, minYears: null, maxYears: null })) },
    ...(f.pending.level ?? []).map((w) => ({
      label: `Level: ${w}`,
      clear: () => setF((x) => ({ ...x, pending: { ...x.pending, level: (x.pending.level ?? []).filter((v) => v !== w) } })),
    })),
    ...LISTS.flatMap(([k, name]) =>
      f.lists[k].map((w) => ({
        label: `${name}: ${w}`,
        clear: () => setF((x) => ({ ...x, lists: { ...x.lists, [k]: x.lists[k].filter((v) => v !== w) } })),
      })),
    ),
  ].filter(Boolean) as Chip[];
}

export function FilterChips({ chips, className = "" }: { chips: Chip[]; className?: string }) {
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
function readFilters(text: string): Filters {
  try {
    const saved = (text ? JSON.parse(text) : {}) as Partial<Filters>;
    const lists = { ...NEWEST.lists, ...saved.lists };
    // A nationality saved before this became Local / Expat read as "Any nationality".
    lists.nationality = lists.nationality.filter((w) => w === "Local" || w === "Expat").slice(0, 1);
    return { ...NEWEST, ...saved, lists };
  } catch {
    return NEWEST;
  }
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
  /** Where a Shortlist can go; asked for each time, as a search belongs to no job. */
  jobs: { id: string; label: string }[];
  ticked: string[];
  setTicked: (ids: string[]) => void;
  onBack: () => void;
  onDownload: (people: Person[]) => void;
  /** A download waiting for the person's own click (the browser blocks a late save). */
  ready: { label: string; save: () => void } | null;
};

/** A search card as this page reads a person: 99 months there means notice not on file. */
const fromSearch = (p: Person): Person => {
  const unknown = !(p.notice < 99);
  return { ...p, notice: unknown ? Number.NaN : p.notice, noticeDays: p.noticeDays ?? (unknown ? Number.NaN : p.notice * 30), quals: p.quals ?? (p.education ? [p.education] : []) };
};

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
          quals: [m.qualification, ...(m.certifications ?? [])].filter((v): v is string => !!v), industries: m.industries, school: m.school ?? undefined, nationality: m.nationality ?? undefined, country: m.country ?? undefined, tags: [], score: Math.round(m.overallScore),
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
  // Real matches start unfiltered: the design's sample filters would hide most of them.
  const [f, setF] = useState<Filters>(live || search ? { ...ANY } : { ...ANY, fit: "strong", where: ["Colombo"] });
  const [fOpen, setFOpen] = useState(false);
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

  // shortcut: the words are looked for in the record's text, not understood; with the backend AURA reads them.
  const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows
    .filter(keep(f))
    .filter((p) => {
      const all = [p.name, p.title, p.company, p.city, ...p.tags, ...(p.career ?? []).flatMap((x) => [x.title, x.company])].join(" ").toLowerCase();
      return words.every((w) => all.includes(w));
    })
    .sort(bySort(search && f.sort === "fit" ? "new" : f.sort));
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

  const chips = [...(asked ? [{ label: `AURA: ${asked}`, clear: () => setAsked("") }] : []), ...chipsOf(f, setF)];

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
    <div ref={root} data-no-rail={search ? "" : undefined} className="flex min-h-0 flex-1 max-md:flex-col">
      {/* Two pages in one white board: this one is the list; with Filters open the filters are the second page beside it. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col px-[max(1.5rem,14px)] pb-[max(1.25rem,12px)] pt-[max(1.4rem,14px)] max-md:pt-11 md:max-[1400px]:pt-[max(3.4rem,34px)]">
      <div className="flex flex-wrap items-center gap-x-[max(1.25rem,12px)] gap-y-2">
        {search ? <BackButton onClick={search.onBack} label="Back to the search chat" /> : <BackButton />}
        {search ? (
          <>
            <p className="flex items-baseline gap-2 text-small text-ink-2">
              <Count n={search.more ? Math.max(search.total ?? 0, rows.length + search.more) : rows.length} className="text-h2 text-ink" /> people found
              {!!search.more && <span className="text-ink-3">· {rows.length.toLocaleString()} shown</span>}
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
              <span className="text-ink-3">· {open} nobody has claimed</span>
            </p>
            <button
              type="button"
              onClick={rerun}
              disabled={matching}
              title="Run matching again - it reads the approved JD"
              className="flex items-center gap-2 rounded-full bg-surface-2 px-3 py-1 text-small text-ink-2 hover:bg-surface-3 hover:text-ink disabled:cursor-default"
            >
              <span className={"size-2 rounded-full " + (matching ? "animate-pulse bg-warn" : "bg-success")} />
              {matching ? "Matching…" : `Matching finished ${ranAgo}`}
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
              disabled={!rows.some((p) => p.cv && ticked.includes(p.id))}
              onClick={() => search.onDownload(rows.filter((p) => ticked.includes(p.id)))}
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
              {rows.length
                ? "Nobody here with these filters."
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
                        {p.years} years · {p.city}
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
          {search && (search.more ?? 0) > 0 && search.onMore && (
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
                  {picked.title} · {picked.company} · {picked.years} yrs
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
            setAsked(t);
            setAsk("");
          }}
          className="flex h-[3.75rem] w-[min(40rem,100%)] items-center gap-3 rounded-full border-[1.5px] border-transparent bg-[linear-gradient(white,white),linear-gradient(90deg,var(--color-aura-1),var(--color-aura-2),var(--color-aura-3),var(--color-aura-4))] [background-clip:padding-box,border-box] [background-origin:border-box] py-2 pl-2.5 pr-2 shadow-float"
        >
          <Image src="/aura-mark.png" alt="" width={40} height={40} className="size-10 shrink-0 rounded-full bg-black" />
          <input
            value={ask}
            onChange={(e) => setAsk(e.target.value)}
            placeholder="Type or speak — ask AURA to narrow the list"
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
          <button disabled={!ask.trim()} aria-label="Send" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-ink text-white hover:bg-ink/85 disabled:opacity-40">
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
            rows={rows}
            places={places}
            onLive={setF}
            onAsk={(t) => setAsked(t)}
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

export function FiltersPanel(props: {
  applied: Filters;
  /** What "Clear all" goes back to; a view in arrival order passes NEWEST. */
  base?: Filters;
  rows: Person[];
  onClose: () => void;
  onApply: (f: Filters) => void;
  onAsk: (words: string) => void;
  onClear: () => void;
  /** Every change is applied to the list at once (no waiting for the Show button). */
  onLive: (d: Filters) => void;
  places: PlaceIndex | null;
  /** The job's country: "Local" and "Expat" mean for this job. */
  homeCountry?: string;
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
  const n = props.rows.filter(keep(d, home)).length;
  // From the people listed (live: the real matches), not the sample pool.
  // Location: one search box (LocationSearch); the summary names the district of an area.
  const educations = educationChoices(props.rows.map((p) => ({ qualification: p.quals?.[0], certifications: p.quals?.slice(1) }))).slice(1);
  // The countries the listed people have on file: the Nationality tags and the Location box read these.
  const countries = distinct(props.rows.map((p) => p.country));
  const clean = JSON.stringify(d) === JSON.stringify(base);
  const sorts = SORTS.filter((s) => s.value !== "new" || base.sort === "new");
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setD((x) => ({ ...x, [k]: v }));
  const num = (v: string) => (v === "" ? null : Number(v));
  const listSet = (k: ListKey) => (v: string[]) => setD((x) => ({ ...x, lists: { ...x.lists, [k]: v } }));
  const active = countOf(d);
  const yearsText =
    d.minYears !== null && d.maxYears !== null ? `${d.minYears} – ${d.maxYears} years` : d.minYears !== null ? `${d.minYears}+ years` : d.maxYears !== null ? `Up to ${d.maxYears} years` : "";
  const row = (id: string, label: string, summary: string, body: ReactNode) => (
    <FRow key={id} label={label} summary={summary} open={openRow === id} onToggle={() => setOpenRow((o) => (o === id ? "" : id))}>
      {body}
    </FRow>
  );
  const pend = (g: 1 | 2 | 3) =>
    PENDING.filter((p) => p.group === g && SHOW_PENDING.has(p.key)).map((p) => {
      const v = d.pending[p.key] ?? [];
      const put = (x: string[]) => setD((o) => ({ ...o, pending: { ...o.pending, [p.key]: x } }));
      return row("p-" + p.key, p.label, v.join(", "),
        p.options ? <Pick options={p.options.map((o) => ({ value: o, label: o }))} value={v[0] ?? ""} many={p.key === "level" ? v : undefined} onChange={(x) => put(p.key === "level" ? (v.includes(x) ? v.filter((y) => y !== x) : [...v, x]) : x ? [x] : [])} /> : <Words label={p.label} values={v} onChange={put} hideLabel />);
    });
  const words = (k: ListKey) => {
    const label = LISTS.find(([key]) => key === k)![1];
    const v = d.lists[k];
    // Job titles and skills are typed; the rest are picked from what the results hold.
    // Nationality borrows the opening form's three choices, judged against this job's country.
    const values = [...props.rows.flatMap((p) => valuesOf(k, p)), ...v];
    const body = k === "nationality" ? (
      <Pick
        options={[{ value: "", label: "Any nationality" }, { value: "Local", label: "Local" }, { value: "Expat", label: "Expat" }]}
        value={v[0] ?? ""}
        onChange={(x) => listSet(k)(x ? [x] : [])}
      />
    ) : k === "titles" || k === "skills" ? (
      <Words label={label} values={v} onChange={listSet(k)} hideLabel />
    ) : (
      <Pick
        options={distinct(values).map((x) => ({ value: x, label: x }))}
        value=""
        many={v}
        onChange={(x) => listSet(k)(v.includes(x) ? v.filter((y) => y !== x) : [...v, x])}
      />
    );
    return row(k, label, v.join(", "), body);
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
            {words("industries")}
            {row(
              "education",
              "Qualifications",
              d.education,
              <Pick options={educations.map((o) => ({ value: o.label, label: o.label }))} value={d.education} onChange={(v) => set("education", v)} />,
            )}
            <FGroup>Company</FGroup>
            {words("company")}
            {words("past")}
            {words("schools")}
          </div>
          <div className="flex min-w-0 flex-col">
            <FGroup>Person</FGroup>
            {row(
              "city",
              "Location",
              d.where.map((w) => { const x = districtOf(w); return x && x !== w ? `${w}, ${x}` : w; }).join(" · "),
              <LocationSearch values={d.where} onChange={(v) => set("where", v)} cities={props.rows.map((p) => p.city)} countries={countries} places={props.places} />,
            )}
            {words("nationality")}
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

        <div className="flex shrink-0 items-center gap-4 pt-1">
          <span className="ml-auto text-[max(0.875rem,12px)] text-ink-2">{n === 1 ? "1 person matches" : `${n} people match`}</span>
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

/** One box for place: type "pet", "col" or "India", press a suggestion. A district means everyone in it,
 *  an area only that area; a country matches everyone whose record says that country (or names it in their location). */
function LocationSearch(props: { values: string[]; onChange: (v: string[]) => void; cities: string[]; countries: string[]; places: PlaceIndex | null }) {
  const [q, setQ] = useState("");
  const low = (x: string) => x.toLowerCase();
  const t = low(q.trim());
  const districts = DISTRICTS.map((x) => ({ value: x, hint: "District" }));
  // Countries on the result records, so a TA can pick one from this same box without typing.
  const onFile = props.countries.map((x) => ({ value: x, hint: "Country" }));
  const abroad = [...new Set(props.cities.filter((c) => c && !DISTRICTS.some((x) => placeMatches(c, x))))].map((x) => ({ value: x, hint: "" }));
  let list: { value: string; hint: string }[];
  if (!t) {
    // Nothing typed: the districts and countries the listed people are in.
    list = [...districts.filter((o) => props.cities.some((c) => placeMatches(c, o.value))), ...onFile];
  } else {
    // Districts first, then countries (a country is a valid pick here), then every place of Sri Lanka
    // (the New opening list: towns, areas, villages), then places abroad.
    const near = props.places
      ? props.places.searchPlaces(q, 12).map((p) => ({ value: p.name, hint: p.district + " district" }))
      : Object.entries(TOWNS).flatMap(([dist, ts]) => ts.filter((x) => x !== dist).map((x) => ({ value: x, hint: dist + " district" })));
    const countries = countryChoices(q).map((x) => ({ value: x, hint: "Country" }));
    const seen = new Set<string>();
    list = [...districts.filter((o) => low(o.value).startsWith(t)), ...countries, ...onFile, ...near, ...abroad.filter((o) => low(o.value).includes(t))].filter((o) => {
      const k = low(o.value);
      return !seen.has(k) && seen.add(k) && (o.hint === "Country" || props.places || low(o.value).includes(t));
    });
  }
  const picked = new Set(props.values.map(low));
  list = list.filter((o) => !picked.has(low(o.value))).slice(0, 8);
  const add = (v: string) => {
    props.onChange([...props.values, v]);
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
            add(list[0].value);
          }
        }}
        placeholder="Type a district, area or country, e.g. Colombo or India"
        aria-label="Search places"
        className={"h-[max(2.4rem,32px)] w-full px-3.5 text-small text-ink outline-none placeholder:text-ink-3 " + BOX + " " + FOCUS}
      />
      <ul className="mt-1.5 flex flex-col">
        {list.map((o) => (
          <li key={o.value}>
            <button
              type="button"
              onClick={() => add(o.value)}
              className="flex w-full items-center gap-2 rounded-sm px-3 py-1.5 text-left text-small text-ink hover:bg-surface-2"
            >
              {o.value}
              {o.hint && <span className="text-ink-3">{o.hint}</span>}
            </button>
          </li>
        ))}
        {t && list.length === 0 && <li className="px-3 py-1.5 text-small text-ink-3">No place called that.</li>}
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
              className={"flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[max(0.8125rem,12px)] " + (on ? "bg-brand/10 font-medium text-brand" : "border border-border text-ink-2 hover:border-border-strong")}
            >
              {on && (
                <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m2.5 6.2 2.3 2.3 4.7-4.9" />
                </svg>
              )}
              {o.label}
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
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-small text-ink-2">
        {props.label}
      </label>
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
