"use client";
// The old SharePoint library by position (9 Dec 2026): what the Master Sheet page and a
// position page read. Signed in = the door (ui/masterSheet years/positions/position/files/
// sheetFile, ui/pastFile:link); signed out = a few made-up rows so the screens can be seen.
import { useState } from "react";
import type { FunctionReference } from "convex/server";
import { door, queryOnce, useDoorAction, useDoorQuery, useLive, type Answer } from "@/lib/backend";

export type Year = { year: string; positions: number; cvs: number };
export type PositionCard = {
  id: string; year: string; client: string; position: string; cvs: number; sheets: number; lists: number; people: number;
  /** SharePoint's file count, the different CVs (a CV saved twice counts once), those a person in AURA holds (16 Dec 2026). */
  files?: number; uniqueCvs?: number; inAura?: number;
};
export type ListCard = { id: string; position?: string; client?: string; year?: number; people: number; check: boolean };
export type PositionPage = {
  position: PositionCard;
  overview: { saved: number; approached: number; interested: number; cv: number; not: number; noAnswer: number; unknown: number };
  lists: ListCard[];
  sheetFiles: { key: string; name: string; size: number; listId?: string; rowsRead?: boolean }[];
};
/** The person in AURA a library CV belongs to, as their card shows them (16 Dec 2026). */
export type FilePerson = {
  candidateId: string; name?: string; title?: string; company?: string; location?: string; years?: number; noticeDays?: number;
  currentSalary?: number; expectedSalary?: number; degree?: string; skills?: string[]; phone?: string; email?: string; linkedin?: string;
};
export type CvFile = { key: string; name: string; size: number; ext: string; person?: FilePerson };
export type Sheet = { file: { name: string; key: string }; tabs: string[]; tab?: string; columns: string[]; rows: string[][]; page: number; pages: number; total: number };

/** A sheet that is not an L list, row by row (17 Dec 2026); person = the AURA person the row's phone/email proved. */
export type RowsSheet = {
  file: { name: string; key: string }; tabs: string[]; tab?: string; cols: number; matched: number;
  rows: { row: number; cells: string[]; person?: { id: string; name: string } }[];
  page: number; pages: number; total: number;
};

/** "Old data" reads better than the folder's name. */
export const yearLabel = (y: string) => (y === "OLD DATA" ? "Old data" : y);
export const sizeOf = (b: number) => (b >= 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// ---- made-up rows for the signed-out build --------------------------------------------
const S_YEARS: Year[] = [
  { year: "2026", positions: 3, cvs: 41 },
  { year: "2025", positions: 4, cvs: 77 },
  { year: "OLD DATA", positions: 2, cvs: 19 },
];
const S_POS: PositionCard[] = [
  { id: "p1", year: "2026", client: "Sample Apparel", position: "Head of Finance", cvs: 18, sheets: 2, lists: 1, people: 64, files: 20, uniqueCvs: 15, inAura: 13 },
  { id: "p2", year: "2026", client: "Sample Foods", position: "Brand Manager", cvs: 12, sheets: 0, lists: 0, people: 0 },
  { id: "p3", year: "2026", client: "Sample Bank", position: "Credit Analyst", cvs: 11, sheets: 1, lists: 1, people: 22 },
  { id: "p4", year: "2025", client: "Sample Apparel", position: "Industrial Engineer", cvs: 30, sheets: 1, lists: 1, people: 41 },
  { id: "p5", year: "2025", client: "Sample Tiles", position: "Sales Manager", cvs: 21, sheets: 0, lists: 0, people: 0 },
  { id: "p6", year: "2025", client: "Sample Hotels", position: "Front Office Manager", cvs: 14, sheets: 1, lists: 0, people: 0 },
  { id: "p7", year: "2025", client: "Sample Logistics", position: "HR Manager", cvs: 12, sheets: 1, lists: 1, people: 27 },
  { id: "p8", year: "OLD DATA", client: "Sample Quilts", position: "HR Manager", cvs: 9, sheets: 1, lists: 1, people: 27 },
  { id: "p9", year: "OLD DATA", client: "Sample Paints", position: "Senior Brand Manager", cvs: 10, sheets: 1, lists: 1, people: 69 },
];
const S_CVS: CvFile[] = [
  { key: "s/1.pdf", name: "Sample Person One.pdf", size: 214_000, ext: "pdf", person: { candidateId: "c1", name: "Sample Person One", title: "Finance Manager", company: "Sample Apparel (Pvt) Ltd", location: "Colombo, Sri Lanka", years: 9.5, noticeDays: 30, expectedSalary: 450000, degree: "BSc Accounting", skills: ["IFRS", "Budgeting", "SAP FICO", "Audit"], phone: "+94 77 000 0000", email: "sample.one@example.com" } },
  { key: "s/4.pdf", name: "Sample Person Four - CAREER141.pdf", size: 320_000, ext: "pdf", person: { candidateId: "c4", name: "Sample Person Four", title: "Accountant", years: 3, skills: ["Excel"] } },
  { key: "s/2.docx", name: "Sample Person Two CV.docx", size: 88_000, ext: "docx" },
  { key: "s/3.pdf", name: "Sample Person Three.pdf", size: 1_300_000, ext: "pdf" },
];
const S_SHEET: Sheet = {
  file: { name: "L1.xlsx", key: "s/L1.xlsx" },
  tabs: ["L1", "L2"],
  tab: "L1",
  columns: ["Name", "LinkedIn", "Title", "Company", "Comment"],
  rows: [
    ["Sample Lead One", "https://www.linkedin.com/in/sample-one", "Finance Manager", "Sample Co", "Interested, sent CV"],
    ["Sample Lead Two", "https://www.linkedin.com/in/sample-two", "Accountant", "Other Co", "No answer"],
  ],
  page: 1,
  pages: 1,
  total: 2,
};
const samplePage = (id: string): PositionPage | null => {
  const p = S_POS.find((x) => x.id === id) ?? S_POS[0];
  return {
    position: p,
    overview: { saved: p.people, approached: Math.round(p.people * 0.7), interested: 9, cv: 4, not: 12, noAnswer: 20, unknown: p.people - Math.round(p.people * 0.7) },
    lists: p.lists ? [{ id: "l1", position: p.position, client: p.client, year: 2025, people: p.people, check: false }] : [],
    sheetFiles: p.sheets ? [{ key: "s/L1.xlsx", name: "L1.xlsx", size: 40_000, listId: p.lists ? "l1" : undefined }, ...(p.sheets > 1 ? [{ key: "s/Candidates.xlsx", name: "Candidates.xlsx", size: 38_000, rowsRead: true }] : [])] : [],
  };
};

// ---- reads --------------------------------------------------------------------------------
export function useYears(): Answer<{ years: Year[]; built: boolean }> | undefined {
  const live = useLive();
  const read = useDoorQuery(door.pastYears, live ? {} : "skip") as Answer<{ years: Year[]; built: boolean }> | undefined;
  return live ? read : { ok: true, built: true, years: S_YEARS };
}

type Paged<T> = { page: T[]; isDone: boolean; continueCursor: string };

/**
 * A paged door read: the first page live, the rest fetched on "Load more" and kept
 * until the asked-for thing changes. `args` null = nothing to read.
 */
function usePaged<T>(ref: FunctionReference<"query">, args: Record<string, unknown> | null, size: number, sample: () => T[]) {
  const live = useLive();
  const key = JSON.stringify(args);
  const first = useDoorQuery(ref, live && args ? { ...args, paginationOpts: { numItems: size, cursor: null } } : "skip") as Answer<Paged<T>> | undefined;
  const [more, setMore] = useState<{ key: string; rows: T[]; cursor: string | null; done: boolean; busy: boolean }>({ key, rows: [], cursor: null, done: false, busy: false });
  if (more.key !== key) setMore({ key, rows: [], cursor: null, done: false, busy: false });
  if (!live) return { rows: args ? sample() : [], done: true, loading: false, message: "", loadMore: () => {} };
  if (!first) return { rows: [] as T[], done: true, loading: !!args, message: "", loadMore: () => {} };
  if (!first.ok) return { rows: [] as T[], done: true, loading: false, message: first.message, loadMore: () => {} };
  const done = more.cursor === null ? first.isDone : more.done;
  const loadMore = async () => {
    if (more.busy || done || !args) return;
    setMore((m) => ({ ...m, busy: true }));
    const got = (await queryOnce(ref, { ...args, paginationOpts: { numItems: size, cursor: more.cursor ?? first.continueCursor } })) as Answer<Paged<T>> | undefined;
    setMore((m) =>
      m.key !== key ? m : got?.ok ? { key, rows: [...m.rows, ...got.page], cursor: got.continueCursor, done: got.isDone, busy: false } : { ...m, busy: false, done: true },
    );
  };
  return { rows: [...first.page, ...more.rows], done, loading: more.busy, message: "", loadMore };
}

/** Position cards: one year client A-Z, or found by words (across years when no year). */
export function usePositions(year: string | undefined, q: string, size = 24) {
  const words = q.trim();
  const args = words ? { q: words, ...(year ? { year } : {}) } : year ? { year } : null;
  return usePaged<PositionCard>(door.pastPositions, args, size, () =>
    S_POS.filter((p) => (!year || p.year === year) && (!words || `${p.client} ${p.position}`.toLowerCase().includes(words.toLowerCase()))).slice(0, size),
  );
}

export function usePosition(id: string): Answer<PositionPage> | undefined {
  const live = useLive();
  const read = useDoorQuery(door.pastPosition, live && id ? { id } : "skip") as Answer<PositionPage> | undefined;
  if (live) return read;
  const p = samplePage(id);
  return p ? { ok: true, ...p } : { ok: false, message: "That position is not here any more." };
}

export function useCvFiles(id: string, q: string) {
  return usePaged<CvFile>(door.pastFiles, { id, ...(q.trim() ? { q: q.trim() } : {}) }, 30, () =>
    S_CVS.filter((f) => !q.trim() || f.name.toLowerCase().includes(q.trim().toLowerCase())),
  );
}

export function useSheet(listId: string, tab: string | undefined, page: number): Answer<Sheet> | undefined {
  const live = useLive();
  const read = useDoorQuery(door.pastSheet, live ? { listId, tab, page } : "skip") as Answer<Sheet> | undefined;
  return live ? read : { ok: true, ...S_SHEET, tab: tab ?? "L1" };
}

const S_ROWS: RowsSheet = {
  file: { name: "Candidates.xlsx", key: "s/Candidates.xlsx" },
  tabs: ["Sheet1"], tab: "Sheet1", cols: 4, matched: 1,
  rows: [
    { row: 1, cells: ["S/No", "Candidate Name", "Contact Number", "Status"] },
    { row: 2, cells: ["1", "Sample Person One", "077 000 0000", "Interested"], person: { id: "c1", name: "Sample Person One" } },
    { row: 3, cells: ["2", "Sample Person Two", "076 000 0000", "No answer"] },
  ],
  page: 1, pages: 1, total: 3,
};

export function useSheetRows(key: string, tab: string | undefined, page: number): Answer<RowsSheet> | undefined {
  const live = useLive();
  const read = useDoorQuery(door.pastSheetRows, live ? { key, tab, page } : "skip") as Answer<RowsSheet> | undefined;
  return live ? read : { ok: true, ...S_ROWS };
}

/**
 * Opens a library file from R2 in a new tab. The tab is opened inside the click (or the
 * browser blocks it), then sent to the signed link once the backend answers.
 */
export function useOpenFile() {
  const live = useLive();
  const link = useDoorAction(door.pastLink);
  return async (key: string, download = false): Promise<string | null> => {
    if (!live) return "Sign in to open the old library's files.";
    const tab = window.open("", "_blank");
    try {
      const got = (await link({ key, download })) as Answer<{ url: string; name: string }>;
      if (!got.ok) {
        tab?.close();
        return got.message;
      }
      if (tab) tab.location.href = got.url;
      else window.location.href = got.url;
      return null;
    } catch {
      tab?.close();
      return "Could not reach the TA System. Try again.";
    }
  };
}
