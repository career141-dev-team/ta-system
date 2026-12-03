// convex/ui/masterAskRules.ts
//
// The Master Sheet chat, read by AI (3 Dec 2026, owner: "they need to get all from the
// chat... users will ask many questions and filter the previous results through the whole
// chat"). The model only says what to show and writes one line back; the search itself is
// the same door query as before, and every field it answers is checked here.

export type Outcome = "interested" | "cv" | "not" | "noAnswer" | "unknown";
const OUTCOMES: Outcome[] = ["interested", "cv", "not", "noAnswer", "unknown"];

/** What the screen shows for a turn. Same shape the new UI's ask.ts uses. */
export type MasterAsk =
  | { kind: "lists"; q: string; year?: number; outcome?: Outcome; has?: "phone" | "link"; where?: string; view?: "sheets"; changed?: string }
  | { kind: "people"; by: "name" | "title" | "company"; q: string }
  | { kind: "insights" }
  | { kind: "chat"; say: string };

export const MASTER_SYSTEM = `You are AURA, the assistant on Career141's Master Sheet: the old headhunting lists (L lists) of a recruitment desk in Sri Lanka. Each list was made for one position at one client in one year, and holds the people headhunted for it, with their LinkedIn link, phone, a comment on what happened (interested, no answer, not interested, CV received) and other notes (notice period, salary, mutuals, call dates).

A recruiter (TA) chats with you. Read their newest message in the light of the whole chat and answer with ONE JSON object:
{"do": "...", ...fields..., "reply": "one short plain sentence to the TA"}

"do" is one of:
- "search": a new position or a new kind of person. Fields: "q" = the position words only (e.g. "Finance Manager", "COO"), optional "year" (2015-2030).
- "filter": narrow or change the results already shown. Start from the state of the search they mean (usually the last one; it may be an earlier one in the chat, e.g. "go back to the COO ones") and change only what they asked. Fields you may set: "q", "year", "outcome" (interested | cv | not | noAnswer | unknown, or null to clear), "has" (phone | link, or null), "where" (free words that must appear in a person's title, company, comment or notes, e.g. "Dialog", "1 month", "bank"; null to clear), "view" ("sheets" = show the old lists themselves, "people" = show the people cards). Copy every field you do not change from that earlier state.
- "people": find people across all lists by "by" (name | title | company) and "q".
- "insights": the warehouse at a glance (totals, by year, top clients and positions).
- "answer": no new results, only a reply. Use it for small talk, for questions about what is already shown (answer from FACTS; never invent a number or a person), and for anything you cannot do (say so plainly and say what you can do).

Rules: never invent people, numbers or companies. If the message is unclear, "answer" with one short question. The reply is plain English, short, no lists, no markdown, no names of internal fields. You only read: you cannot send messages, call, or change any record.`;

export type Turn = { said: string; state?: MasterAsk };

/** The chat so far and the facts of what is on screen, for the model. */
export function masterTurn(history: Turn[], text: string, facts?: string) {
  const lines = history.slice(-12).map((t, i) => `${i + 1}. TA: ${t.said}\n   shown: ${t.state ? JSON.stringify(t.state) : "nothing"}`);
  return [
    lines.length ? `THE CHAT SO FAR\n${lines.join("\n")}` : "THE CHAT SO FAR\n(new chat)",
    facts ? `FACTS ABOUT THE LAST RESULTS SHOWN\n${facts}` : "",
    `NEWEST MESSAGE\n${text}`,
  ].filter(Boolean).join("\n\n");
}

const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const yearOf = (x: unknown) => (typeof x === "number" && x >= 2000 && x <= 2035 ? Math.floor(x) : undefined);

/** Check the model's answer: only known fields and values; anything else is dropped. */
export function cleanMaster(raw: unknown, last?: MasterAsk): { ask: MasterAsk; reply: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const reply = str(r.reply, 400);
  const base = last?.kind === "lists" ? last : undefined;
  switch (r.do) {
    case "search": {
      const q = str(r.q, 100);
      if (!q) return null;
      return { ask: { kind: "lists", q, year: yearOf(r.year) }, reply };
    }
    case "filter": {
      const next: Extract<MasterAsk, { kind: "lists" }> = { kind: "lists", q: str(r.q, 100) || base?.q || "", year: base?.year, outcome: base?.outcome, has: base?.has, where: base?.where, view: base?.view };
      if ("year" in r) next.year = yearOf(r.year);
      if ("outcome" in r) next.outcome = OUTCOMES.includes(r.outcome as Outcome) ? (r.outcome as Outcome) : undefined;
      if ("has" in r) next.has = r.has === "phone" || r.has === "link" ? r.has : undefined;
      if ("where" in r) next.where = str(r.where, 100) || undefined;
      if ("view" in r) next.view = r.view === "sheets" ? "sheets" : undefined;
      if (!next.q && !base) return null;
      return { ask: { ...next, changed: "filter" }, reply };
    }
    case "people": {
      const by = r.by === "name" || r.by === "title" || r.by === "company" ? r.by : null;
      const q = str(r.q, 100);
      return by && q ? { ask: { kind: "people", by, q }, reply } : null;
    }
    case "insights":
      return { ask: { kind: "insights" }, reply };
    case "answer":
      return reply ? { ask: { kind: "chat", say: reply }, reply } : null;
    default:
      return null;
  }
}
