/**
 * Master Sheet reading rules (stage C, 2 Dec 2026). Pure.
 * Links, phone numbers and addresses of past prospects stay hidden until a TA marks
 * the person for an opening (stage D), so every text that leaves the backend goes
 * through `hide` - old comments often carry a number or an address.
 */
import { similarTitle } from "../lib/samePerson";

const SECRET = /(?:https?:\/\/|www\.)\S+|\S*linkedin\.com\S*|\S+@\S+|\+?\d[\d\s\-()./]{5,}\d/gi;

/** The text with links, email addresses and phone-length numbers taken out. */
export function hide(text: string | undefined): string | undefined {
  const out = text?.replace(SECRET, (m) => (/[a-z@]/i.test(m) || m.replace(/\D/g, "").length >= 7 ? "…" : m)).trim();
  return out || undefined;
}

const words = (s: string | undefined) => (s ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** Words every second title has; on their own they do not make two positions alike. */
const COMMON = /\b(manager|management|mgr|general)\b/gi;

/** 2 = every word asked is in the position or client, 1 = a similar position, 0 = no. */
export function matchOf(q: string, position: string | undefined, client: string | undefined): 0 | 1 | 2 {
  const asked = words(q);
  if (!asked.length) return 2;
  const have = words(`${position ?? ""} ${client ?? ""}`);
  if (asked.every((a) => have.some((h) => h.startsWith(a)))) return 2;
  return similarTitle(q.replace(COMMON, " "), (position ?? "").replace(COMMON, " ")) ? 1 : 0;
}
