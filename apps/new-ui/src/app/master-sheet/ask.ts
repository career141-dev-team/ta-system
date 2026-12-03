// What a line typed to the Master Sheet asks for (3 Dec 2026). Plain rules, no model:
// free, instant, and it never invents an answer. Check: node ask.check.ts

export type Ask =
  | { kind: "lists"; q: string; year?: number }
  | { kind: "people"; by: "name" | "title" | "company"; q: string }
  | { kind: "insights" }
  | { kind: "saved" }
  | { kind: "help" };

const FILLER = /\b(show|me|find|search|get|give|the|a|an|all|any|old|past|previous|lists?|headhunting|headhunted|hunted|for|of|in|from|year|do|we|have|please|positions?|roles?)\b/gi;
const tidy = (s: string) => s.replace(/[?!.,"“”]+/g, " ").replace(/\s+/g, " ").trim();
const strip = (s: string) => tidy(s.replace(FILLER, " "));

export function readAsk(typed: string): Ask {
  const text = tidy(typed);
  if (!text) return { kind: "help" };
  if (/^(help|what can you do|how does this work)/i.test(text)) return { kind: "help" };
  if (/\b(saved|bookmarks?)\b/i.test(text)) return { kind: "saved" };
  if (/\b(insights?|analytics|overview|summary|statistics|stats|totals?)\b|^how (much|many)\b/i.test(text)) return { kind: "insights" };

  // "people at Dialog", "who did we headhunt from Hayleys"
  const at = text.match(/\b(?:people|candidates|profiles|anyone|who|someone)\b.*?\b(?:at|from|in company|with company)\s+(.+)$/i) ?? text.match(/^company\s+(.+)$/i);
  if (at) return { kind: "people", by: "company", q: tidy(at[1]) };
  // "who is Nimal Perera", "person Nimal", "find person called Nimal"
  const named = text.match(/\b(?:who is|person(?: called| named)?|named|called|name)\s+(.+)$/i);
  if (named) return { kind: "people", by: "name", q: tidy(named[1]) };
  // "people who are accountants", "candidates finance manager"
  const as = text.match(/^(?:show |find |get )?(?:me )?(?:all )?(?:people|candidates|profiles)\s+(?:who (?:are|were)\s+|with title\s+|as\s+)?(.+)$/i);
  if (as) return { kind: "people", by: "title", q: strip(as[1]) || tidy(as[1]) };

  const year = text.match(/\b(20[12]\d)\b/);
  return { kind: "lists", q: strip(year ? text.replace(year[0], " ") : text), year: year ? Number(year[1]) : undefined };
}
