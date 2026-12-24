/**
 * The new UI's Database chat (Part 3 of Ask AURA, 20 Nov): what the browser may
 * send and what one candidate looks like in the chat's answer. Pure, so the
 * route's rules are tested without a server (tests/uidatabase.test.ts).
 */
import type { Candidate } from "@/data/types";

/** The chat sends its messages one per line, as the old search's `q` carries them. */
export const MAX_TURNS = 12;
export const MAX_CHARS = 2000;
/** People sent back per answer; the chat shows four and "see all". */
export const ROWS = 60;

export type SearchBody = { q: string; mode: "natural" | "boolean"; full: boolean; currentIds?: string[]; guide?: string; chatId?: string; within?: string[] };
/** A project's guidelines (28 Nov 2026): what every search in that project keeps in mind. */
export const MAX_GUIDE = 2000;

export function readSearchBody(body: unknown): { ok: true; body: SearchBody } | { ok: false; message: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.q !== "string") return { ok: false, message: "Say who you are looking for." };
  const turns = b.q.split(/\n+/).map((t) => t.trim()).filter(Boolean);
  const q = turns.slice(-MAX_TURNS).join("\n");
  if (!q) return { ok: false, message: "Say who you are looking for." };
  if (q.length > MAX_CHARS) return { ok: false, message: "That search is too long. Start a new chat." };
  if (b.mode !== undefined && b.mode !== "natural" && b.mode !== "boolean") return { ok: false, message: "Unknown search mode." };
  const currentIds = Array.isArray(b.currentIds)
    ? b.currentIds.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean).slice(0, 40)
    : [];
  const parsed: SearchBody = { q, mode: b.mode === "boolean" ? "boolean" : "natural", full: b.full === true };
  if (currentIds.length) parsed.currentIds = currentIds;
  const guide = typeof b.guide === "string" ? b.guide.trim().slice(0, MAX_GUIDE) : "";
  if (guide) parsed.guide = guide;
  if (typeof b.chatId === "string" && b.chatId.trim()) parsed.chatId = b.chatId.trim().slice(0, 80);
  // Narrow a list already found (9 Dec 2026): everyone the search found, so the answer stays inside it.
  if (Array.isArray(b.within)) {
    const within = b.within.map((x) => (typeof x === "string" ? x.trim().slice(0, 80) : "")).filter(Boolean).slice(0, 5000);
    if (within.length) parsed.within = within;
  }
  return { ok: true, body: parsed };
}

/**
 * Everyone a search found, past the first page (2 Dec 2026, owner: "it found 800 but showed 66 - show
 * everything, most relevant on top"): the chat gets them as [id, score, unsure 1/0, why], best first,
 * and asks for them a page at a time.
 */
export type MoreRow = [string, number, number, string];
/** Most ids one page request reads. The list asks for 60; the filters read everyone found, 200 at a time (24 Dec 2026). */
export const PAGE = 200;
export const moreOf = (list: { id: string; fit: number; tier?: string; reason?: string }[]): MoreRow[] =>
  list.map((c) => [c.id, c.fit, c.tier === "unconfirmed" ? 1 : 0, (c.reason ?? "").slice(0, 180)]);
export function readPage(body: unknown): MoreRow[] | null {
  const page = (body as { page?: unknown } | null)?.page;
  if (!Array.isArray(page)) return null;
  return page
    .slice(0, PAGE)
    .filter((r): r is unknown[] => Array.isArray(r) && typeof r[0] === "string" && r[0].length > 0 && r[0].length < 80)
    .map((r): MoreRow => [String(r[0]), Number.isFinite(Number(r[1])) ? Math.max(1, Math.min(99, Math.round(Number(r[1])))) : 30, r[2] ? 1 : 0, String(r[3] ?? "").slice(0, 180)]);
}

/** One row per person (2 Dec 2026: the same person showed three times from three records): same name at the same company. */
export function oneEach<T extends { name: string; company: string }>(rows: T[], seen = new Set<string>()): T[] {
  return rows.filter((r) => {
    const name = r.name.trim().toLowerCase();
    if (!name || name === "unnamed candidate") return true;
    const key = `${name}|${r.company.trim().toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export type UiCareerRole = { period: string; title: string; company: string };

export type UiPerson = {
  id: string;
  name: string;
  title: string;
  company: string;
  city: string;
  years: number | null;
  notice: string | null;
  score: number | null;
  why: string;
  hasCv: boolean;
  career?: UiCareerRole[];
  /** The agent could not confirm everything asked for this person: something is not on file. */
  unsure?: boolean;
  /** For the filters every list shares (meeting 26 Nov 2026): what the record holds. */
  gender?: string | null;
  qualification?: string | null;
  noticeDays?: number | null;
  industries?: string[];
  school?: string;
  nationality?: string;
};

const noticeOf = (c: Candidate) =>
  c.noticePeriod?.trim() || (c.noticePeriodDays == null ? null : c.noticePeriodDays === 0 ? "Immediate" : `${c.noticePeriodDays} days`);

function careerOf(c: Candidate): UiCareerRole[] | undefined {
  const hist = Array.isArray(c.workHistory) ? c.workHistory : [];
  if (!hist.length) return undefined;
  const rows = hist
    .slice(0, 3)
    .map((w) => {
      const from = w.fromYear ? String(w.fromYear) : "";
      const to = w.toYear ? String(w.toYear) : "";
      const period = from && to ? (from === to ? from : `${from} – ${to}`) : from ? `${from} – Now` : to; // 28 Nov 2026: no years on record = no period (a bare "Now" read as wrong)
      return { period, title: (w.title ?? "").trim(), company: (w.employer ?? "").trim() };
    })
    .filter((r) => r.title || r.company);
  return rows.length ? rows : undefined;
}

/**
 * The shown rows' CV buttons, set by what really opens (backend.openableCvs). 30 Nov 2026: the record's
 * own file name was missing for about a third of search results whose CV opened fine, and present for
 * some whose file was lost. When the check could not run, the rows stay as they were.
 */
export function markCvs<T extends { id: string; hasCv: boolean }>(rows: T[], opens: ReadonlySet<string> | null): T[] {
  return opens ? rows.map((r) => ({ ...r, hasCv: opens.has(r.id) })) : rows;
}

// A record's location is often a whole address ("No. 39, Isipathana Mawatha, Colombo 05"): the row
// showed "No. 39" as the town and offered "Only in No. 39" (30 Nov 2026).
const STREET = /^(no\b|\d)|\b(road|rd|mawatha|mw|lane|street|place|avenue|gardens?)\b/i;
export const townOf = (location: string | null | undefined) =>
  (location ?? "").split(",").map((p) => p.trim()).filter((p) => p && !STREET.test(p)).join(", ");

/** A person who misses something asked: after the matches, never scored like one. */
export const asNear = <T extends { score: number | null }>(row: T) => ({ ...row, score: Math.min(39, row.score ?? 20), unsure: true });

/**
 * Where the current search starts in a chat (owner 30 Nov 2026: "doctors" after a Head of Finance search
 * still gave finance people, because the backup search joins every message into one). A message naming a
 * job none of the earlier ones named starts a new search; a message with no job ("only female", "top 10")
 * changes the one before. `titlesOf` reads the job titles of one message.
 */
export function searchStart(turns: string[], titlesOf: (s: string) => string[]): number {
  let start = 0;
  const seen = new Set<string>();
  turns.forEach((t, i) => {
    const titles = titlesOf(t).map((x) => x.toLowerCase());
    if (i > 0 && titles.length && !titles.some((x) => seen.has(x))) { start = i; seen.clear(); }
    titles.forEach((x) => seen.add(x));
  });
  return start;
}

/**
 * The answer's first line says no more people than the list shows (30 Nov 2026, live: "Here are the top 10
 * IT Directors" over 6 rows, "15 accountants in Jaffna" over 13). A smaller number is left alone: the
 * list may hold near matches after the ones that met everything.
 */
export const countFits = (reply: string, shown: number, total?: number) => {
  if (!shown) return reply;
  const [first, ...rest] = reply.split("\n");
  // The search's own total stays (1 Dec 2026: "154 civil engineers" became "8"); the list says how many show.
  const fixed = first.replace(/\b(\d{1,3})\b/, (n) => (Number(n) > shown && Number(n) !== total ? String(shown) : n));
  return [fixed, ...rest].join("\n");
};

/**
 * A model's reply as the chat shows it: kept as lines (a first line and "- " points), bold, code and
 * heading marks gone, and a numbered list - a list of people, which the list below already shows
 * (owner 30 Nov 2026) - dropped with the line that introduces it.
 */
export const cleanReply = (s: string) =>
  s.replace(/\*\*|__|`/g, "")
    // "6 Sales Executives in Kandy. Here are the best 10 ..." (1 Dec 2026): the promise goes; the list shows them.
    .replace(/([.!:]) +here are (the )?(top|best|\d)[^\n]*/gi, "$1")
    .replace(/^#+\s*/gm, "").replace(/^\s*[*•]\s+/gm, "- ")
    .split("\n").filter((l) => !/^\s*\d+[.)]\s/.test(l) && !/^\s*-?\s*here are (the )?(top|best|\d)/i.test(l)).join("\n")
    .replace(/\n{3,}/g, "\n\n").trim();

export function personOf(c: Candidate, score: number | null, why: string): UiPerson {
  const career = careerOf(c);
  return {
    id: c.id,
    name: c.fullName,
    title: c.currentTitle ?? "",
    company: c.currentEmployer ?? "",
    city: townOf(c.location),
    years: c.totalExperienceYears,
    notice: noticeOf(c),
    score: score == null ? null : Math.round(score),
    why,
    hasCv: !!c.cvFileName && !c.cvFileMissing,
    gender: c.gender ?? null,
    // Degree, qualifications and school as one text, so an "Education: NDT" chip finds any of them.
    qualification: [c.educationDegree, c.qualifications, c.educationInstitution].filter(Boolean).join(" · ") || null,
    noticeDays: c.noticePeriodDays ?? null,
    ...(career ? { career } : {}),
    // Tags for the See all page's filters (2 Dec 2026), only what the record holds.
    ...(c.industries?.length ? { industries: c.industries } : {}),
    ...(c.educationInstitution?.trim() ? { school: c.educationInstitution.trim() } : {}),
    ...(c.nationality ? { nationality: c.nationality } : {}),
  };
}

/** The chat's Education chip, sent as words ("Education: NDT", 26 Nov 2026); the last one
 *  said wins, "Education: any" clears it. null = not asked. */
export function educationAsked(said: string): string | null {
  const all = [...said.matchAll(/\beducation:\s*([^\n,.;]+)/gi)].map((m) => m[1].trim());
  const last = all.at(-1);
  return !last || /^(any|anything|none)$/i.test(last) ? null : last.slice(0, 60);
}

/** Every search path for a TA (chip search, first agent, old engine) reads the chat's words
 *  its own way, and none of them is sure to read an education chip. So the route narrows
 *  what it shows itself: people whose degree/school holds the word stay, people with
 *  nothing on file stay (most records), the rest go - and the screen is told when it
 *  could not be checked, never left to guess (owner, 30 Nov 2026). */
export function byEducation(rows: UiPerson[], word: string | null): { rows: UiPerson[]; note: string | null } {
  if (!word) return { rows, note: null };
  const w = word.toLowerCase();
  const kept = rows.filter((p) => !p.qualification || p.qualification.toLowerCase().includes(w));
  const onFile = kept.filter((p) => p.qualification).length;
  if (rows.length && !kept.length) return { rows: kept, note: `Nobody found has "${word}" in their education on file.` };
  if (kept.length && !onFile) return { rows: kept, note: `Education could not be checked: these people have no education on file, so "${word}" is not confirmed.` };
  if (kept.length > onFile) return { rows: kept, note: `${kept.length - onFile} of these have no education on file, so "${word}" is not confirmed for them.` };
  return { rows: kept, note: null };
}
