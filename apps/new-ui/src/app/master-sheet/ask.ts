// What a line typed to the Master Sheet asks for (3 Dec 2026). Plain rules, no model:
// free, instant, and it never invents an answer. Check: node ask.check.ts

export type Outcome = "interested" | "cv" | "not" | "noAnswer" | "unknown";

export type Ask =
  | {
      kind: "lists";
      q: string;
      year?: number;
      outcome?: Outcome;
      has?: "phone" | "link";
      /** Free words a person's title, company, comment or notes must hold (set by AURA's AI). */
      where?: string;
      /** "only the master sheet": the old lists themselves, not the people cards. */
      view?: "sheets";
      /** This line changed the search before it; says what changed. */
      changed?: string;
    }
  | { kind: "people"; by: "name" | "title" | "company"; q: string }
  | { kind: "insights" }
  | { kind: "saved" }
  | { kind: "help" }
  /** Small talk ("hi", "thanks"): answered like a chat, nothing searched. */
  | { kind: "chat"; say: string };

// Owner, 3 Dec 2026: "hi" searched the old lists (and found Hilton, Hidramani...). Words
// that are only talk get a reply, as in any chat.
const TALK: [RegExp, string][] = [
  [/^(hi+|hello+|hey+|hiya|yo|helo|hai|good\s+(morning|afternoon|evening|day)|morning|evening)(\s+(there|aura|bro|all))?$/i, "Hi! Which position are you working on? Tell me a title, a company (“people at …”) or a name."],
  [/^(thanks?|thank\s+you|thx|ty|cheers)(\s+(a\s+lot|so\s+much|aura|bro))?$/i, "You are welcome. Ask me for another position any time."],
  [/^(ok(ay)?|k|cool|great|nice|good|fine|alright|got\s+it|sure|yes|no|bye|see\s+you)$/i, "Tell me a position, a company or a name to look up in the old lists."],
  [/^how\s+(are|r)\s+(you|u)\b|^what('?s|\s+is)\s+up\b|^who\s+are\s+you\b/i, "I read the old headhunting lists for you. Tell me the position you are working on and I will show who was hunted for it before."],
];

const FILLER = /\b(show|me|find|search|get|give|the|a|an|all|any|old|past|previous|lists?|headhunting|headhunted|hunted|for|of|in|from|year|do|we|have|please|positions?|roles?)\b/gi;
const tidy = (s: string) => s.replace(/[?!.,"“”]+/g, " ").replace(/\s+/g, " ").trim();
const strip = (s: string) => tidy(s.replace(FILLER, " "));

export function readAsk(typed: string): Ask {
  const text = tidy(typed);
  if (!text) return { kind: "help" };
  if (/^(help|what can you do|how does this work)/i.test(text)) return { kind: "help" };
  const talk = TALK.find(([re]) => re.test(text));
  if (talk) return { kind: "chat", say: talk[1] };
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

// Follow-ups (3 Dec 2026, owner: "understand follow-up instructions, keep the search and
// filters, give what is asked without restarting"). Each rule: what it matches, what it does.
type Step = [RegExp, (a: Extract<Ask, { kind: "lists" }>) => Partial<Extract<Ask, { kind: "lists" }>>, string];
const STEPS: Step[] = [
  [/\bnot\s+interested\b/i, () => ({ outcome: "not", view: undefined }), "not interested"],
  [/\b(no\s+answer|not\s+answering|unreachable|did\s*n[o']?t\s+answer|no\s+response)\b/i, () => ({ outcome: "noAnswer", view: undefined }), "no answer"],
  [/\b(cv|resume)s?\s*(received|sent|in)?\b/i, () => ({ outcome: "cv", view: undefined }), "CV received"],
  [/\binterested\b/i, () => ({ outcome: "interested", view: undefined }), "interested"],
  [/\b(nothing\s+written|unknown|no\s+comment)\b/i, () => ({ outcome: "unknown", view: undefined }), "nothing written"],
  [/\b(phones?|numbers?|mobile)\b/i, () => ({ has: "phone", view: undefined }), "with a phone"],
  [/\b(linkedin|links?)\b/i, () => ({ has: "link", view: undefined }), "with LinkedIn"],
  [/\b(master\s*sheets?|sheets?|old\s+lists|the\s+lists|lists\s+only|just\s+(the\s+)?lists)\b/i, () => ({ view: "sheets" }), "the old lists"],
  [/\b(people|profiles|cards|candidates|persons)\b/i, () => ({ view: undefined }), "the people"],
  [/\b(any|all|every)\s+years?\b/i, () => ({ year: undefined }), "any year"],
  [/\b(everyone|everybody|all\s+of\s+them|clear|reset|no\s+filters?|remove\s+filters?)\b/i, () => ({ outcome: undefined, has: undefined, view: undefined }), "everyone"],
];
/** Words that only steer a follow-up ("only", "just", "show me"...). */
const STEER = /\b(only|just|show|me|the|them|those|these|with|who|whom|have|has|had|a|an|and|give|now|please|list|filter|by|keep|same|search|of|in|on|from|year|ones?|people|interested|not|no|answer|cv|resume|received|sent|phones?|numbers?|mobile|linkedin|links?|master|sheets?|old|lists?|profiles|cards|candidates|persons|any|all|every|years?|everyone|everybody|clear|reset|filters?|remove|answering|unreachable|response|did|didn't|didnt|nothing|written|unknown|comment|just)\b/gi;

/**
 * Read a line in the light of the search before it. A line made only of steering words
 * ("only interested", "only the master sheet", "2024", "with phone") changes that search;
 * anything else is a new question.
 */
export function readTurn(typed: string, before?: Ask): Ask {
  const fresh = readAsk(typed);
  if (before?.kind !== "lists" || fresh.kind !== "lists") return fresh;
  const text = tidy(typed);
  const year = text.match(/\b(20[12]\d)\b/);
  if (tidy(text.replace(/\b20[12]\d\b/g, " ").replace(STEER, " "))) return fresh;
  let next: Extract<Ask, { kind: "lists" }> = { ...before, changed: undefined };
  const said: string[] = [];
  for (const [re, set, words] of STEPS) {
    if (!re.test(text)) continue;
    // "not interested" also matches "interested": the first outcome found wins.
    const part = set(next);
    if ("outcome" in part && part.outcome && said.some((w) => STEPS.find((s) => s[2] === w)?.[1](next).outcome)) continue;
    next = { ...next, ...part };
    said.push(words);
  }
  if (year) {
    next.year = Number(year[1]);
    said.push(year[1]);
  }
  if (!said.length) return fresh;
  return { ...next, changed: said.join(", ") };
}

/** Every turn of a chat, each read in the light of the one before. */
export const readTurns = (texts: string[]) =>
  texts.reduce<Ask[]>((out, t) => [...out, readTurn(t, out.at(-1))], []);
