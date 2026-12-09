/**
 * Master Sheet reading rules (stage C, 2 Dec 2026). Pure.
 * Links, phone numbers and addresses of past prospects stay hidden until a TA marks
 * the person for an opening (stage D), so every text that leaves the backend goes
 * through `hide` - old comments often carry a number or an address.
 */
import { similarTitle, titleWords } from "../lib/samePerson";

const SECRET = /(?:https?:\/\/|www\.)\S+|\S*linkedin\.com\S*|\S+@\S+|\+?\d[\d\s\-()./]{5,}\d/gi;
/** A date, a year or the dash between two: the old call and message columns are full of them. */
const DATEISH = /^(\d{1,2}[./-]\d{1,2}[./-](19|20)?\d\d|(19|20)\d\d[./-]\d{1,2}[./-]\d{1,2}|(19|20)\d\d(-(19|20)\d\d)?|-)$/;
const onlyDates = (m: string) => m.trim().split(/\s+/).every((t) => DATEISH.test(t));

/** The text with links, email addresses and phone-length numbers taken out. */
export function hide(text: string | undefined): string | undefined {
  const out = text?.replace(SECRET, (m) => (/[a-z@]/i.test(m) ? "…" : onlyDates(m) || m.replace(/\D/g, "").length < 7 ? m : "…")).trim();
  return out || undefined;
}

const words = (s: string | undefined) => (s ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** Words every second title has; on their own they do not make two positions alike. */
const COMMON = /\b(manager|management|mgr|general)\b/gi;

/** Every word asked starts some word of the text. */
export function hasWords(q: string, text: string | undefined): boolean {
  const have = words(text);
  return words(q).every((a) => have.some((h) => h.startsWith(a)));
}

/** 2 = every word asked is in the position or client, 1 = a similar position, 0 = no. */
export function matchOf(q: string, position: string | undefined, client: string | undefined): 0 | 1 | 2 {
  if (!words(q).length || hasWords(q, `${position ?? ""} ${client ?? ""}`)) return 2;
  return similarTitle(q.replace(COMMON, " "), (position ?? "").replace(COMMON, " ")) ? 1 : 0;
}

/** The match and why, in words a TA can trust (3 Dec, owner: "find the similar position
 *  worked in the past"). `rank` orders similar lists: more shared work words first. */
export function whyOf(q: string, position: string | undefined, client: string | undefined): { match: 0 | 1 | 2; why: string; rank: number } {
  const match = matchOf(q, position, client);
  if (match === 2) return { match, why: words(q).length ? "Same position" : "", rank: 99 };
  if (!match) return { match, why: "", rank: 0 };
  const have = new Set(titleWords((position ?? "").replace(COMMON, " ")));
  const shared = [...new Set(titleWords(q.replace(COMMON, " ")))].filter((w) => have.has(w));
  return { match, why: `Similar: ${shared.join(", ")}`, rank: shared.length };
}

export type Outcome = "interested" | "cv" | "not" | "noAnswer" | "unknown";

// Plain words from the old sheets' comment and status columns. Order matters: "not
// interested" before "interested", a CV before interest. Unclear stays unknown - never guessed.
const OUTCOMES: [Outcome, RegExp][] = [
  ["cv", /\b(cv|resume)\s*(received|recieved|sent|shared|got|in)\b|\b(sent|shared|received|got)\s+(the\s+|his\s+|her\s+)?(cv|resume)\b/i],
  ["not", /\bnot\s+(interested|intrested|looking|keen|open|ok|okay)\b|\bno[t]?\s+interest|\bdeclin|\brejected\b|\bnot\s+suitable\b|\bdoes\s*n[o']t\s+want\b|\bnot\s+willing\b/i],
  ["noAnswer", /\bno\s+(answer|response|reply)\b|\bnot\s+(answering|responding|reachable|picking)\b|\bunreachable\b|\bswitched\s+off\b|\bdid\s*n[o']t\s+(answer|respond|pick)\b|\bno\s+resp\b|\bnot\s+replied\b/i],
  ["interested", /\binterested\b|\bintrested\b|\bwilling\b|\bwill\s+send\b|\bok\s+to\s+share\b|\bopen\s+to\b|\bkeen\b|\bpositive\b/i],
];

/** What happened with a person on an old list, read from their comment and other cells. */
export function outcomeOf(comment: string | undefined, cells: { v: string }[] = []): Outcome {
  const text = [comment, ...cells.map((c) => c.v)].filter(Boolean).join(" · ");
  return OUTCOMES.find(([, re]) => re.test(text))?.[0] ?? "unknown";
}

/** Columns that only held the link, a row number or a tick: nothing a person can read. */
const JUNK_KEY = /link|url|profile|^\s*(s\s*\/?\s*no|no|#|sr|sl|sno|serial)\.?\s*$|^sheet/i;
const JUNK_VALUE = /^(yes|no|y|n|ok|na|n\/a|-|…|\.|x|✓|true|false)$/i;

/** The old cells a TA can use, hidden where they must be, junk dropped, keys tidy. */
export function cleanDetails(extra: { tab: string; k: string; v: string }[] = []): { tab: string; k: string; v: string }[] {
  const out: { tab: string; k: string; v: string }[] = [];
  for (const c of extra) {
    const k = hide(c.k)?.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
    const v = hide(c.v);
    if (!v || v === "…" || JUNK_VALUE.test(v) || (k && JUNK_KEY.test(k))) continue;
    out.push({ tab: c.tab, k: k ? k[0].toUpperCase() + k.slice(1) : "Note", v });
  }
  return out;
}

/** A person may open up to this many old prospects a day (30 Nov plan: max 50 at once). */
export const USES_A_DAY = 50;

/** Midnight in Colombo (UTC+5:30), as a time. */
export const colomboDayStart = (now: number) => {
  const off = 5.5 * 3600000;
  return Math.floor((now + off) / 86400000) * 86400000 - off;
};

/** One page of a list: never past the last page, never before the first. */
export function pageOf<T>(all: T[], page: number | undefined, size: number): { rows: T[]; page: number; pages: number; total: number } {
  const pages = Math.max(1, Math.ceil(all.length / size));
  const at = Math.min(pages, Math.max(1, Math.floor(page || 1)));
  return { rows: all.slice((at - 1) * size, at * size), page: at, pages, total: all.length };
}

export type ListFacts = { client?: string; position?: string; year?: number; peopleCount: number; status: "ok" | "check" };

/** The warehouse at a glance: how much is held, by year, and who and what comes up most. */
export function overviewOf(lists: ListFacts[]) {
  const group = (key: (l: ListFacts) => string | undefined) => {
    const out = new Map<string, { name: string; lists: number; people: number }>();
    for (const l of lists) {
      const name = key(l)?.trim();
      if (!name) continue;
      const row = out.get(name.toLowerCase()) ?? { name, lists: 0, people: 0 };
      row.lists += 1;
      row.people += l.peopleCount;
      out.set(name.toLowerCase(), row);
    }
    return [...out.values()];
  };
  const biggest = (rows: ReturnType<typeof group>) => rows.sort((a, b) => b.lists - a.lists || b.people - a.people).slice(0, 8);
  const clients = group((l) => hide(l.client));
  const positions = group((l) => hide(l.position));
  return {
    lists: lists.length,
    people: lists.reduce((n, l) => n + l.peopleCount, 0),
    clients: clients.length,
    positions: positions.length,
    check: lists.filter((l) => l.status === "check").length,
    byYear: group((l) => (l.year ? String(l.year) : "No year")).sort((a, b) => a.name.localeCompare(b.name)),
    topClients: biggest([...clients]),
    allClients: [...clients].sort((a, b) => b.lists - a.lists || b.people - a.people || a.name.localeCompare(b.name)),
    topPositions: biggest(positions),
  };
}

type SheetPerson = { name?: string; url?: string; phone?: string; title?: string; company?: string; comment?: string; extra?: { tab: string; k: string; v: string }[] };

/**
 * One tab of an old sheet as a plain table (9 Dec 2026, Master sheet file view): the
 * columns the reader kept by name, then that tab's other columns in the order first seen,
 * then the comment. A column empty on every row is left out. The link and phone are shown
 * as kept (the desk sees them since 3 Dec); other cells go through hide().
 */
export function sheetRows(people: SheetPerson[], tab?: string): { columns: string[]; rows: string[][] } {
  const extraKeys: string[] = [];
  for (const p of people) for (const c of p.extra ?? []) if ((!tab || c.tab === tab) && c.k && !extraKeys.includes(c.k)) extraKeys.push(c.k);
  const columns = ["Name", "LinkedIn", "Phone", "Title", "Company", ...extraKeys, "Comment"];
  const rows = people.map((p) => {
    const extra = new Map((p.extra ?? []).filter((c) => !tab || c.tab === tab).map((c) => [c.k, c.v]));
    return [hide(p.name), p.url, p.phone, hide(p.title), hide(p.company), ...extraKeys.map((k) => hide(extra.get(k))), hide(p.comment)].map((x) => x ?? "");
  });
  const keep = columns.map((_, i) => rows.some((r) => r[i]));
  return { columns: columns.filter((_, i) => keep[i]), rows: rows.map((r) => r.filter((_, i) => keep[i])) };
}
