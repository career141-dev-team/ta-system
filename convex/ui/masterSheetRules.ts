/**
 * Master Sheet reading rules (stage C, 2 Dec 2026). Pure.
 * Links, phone numbers and addresses of past prospects stay hidden until a TA marks
 * the person for an opening (stage D), so every text that leaves the backend goes
 * through `hide` - old comments often carry a number or an address.
 */
import { similarTitle } from "../lib/samePerson";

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
    topClients: biggest(clients),
    topPositions: biggest(positions),
  };
}
