/**
 * The query agent (28 Nov 2026, step 2 of the "chat like ChatGPT" plan).
 *
 * Why it exists: the owner typed "Eastern" and got people from India, typed
 * "only Batticaloa" / "only Kandy" / "male" and the list did not change. The
 * first agent (agent.ts) could only send a sentence to the chip search and
 * take the top 60 by points; it never saw a count and could not say "only".
 * Every repair so far was one more rule in our code, so the next prompt nobody
 * had thought of failed again.
 *
 * This agent writes its own query on the cards table (table.ts) for every
 * request, sees the rows and the count, and tries again when the answer is
 * empty or too wide. Our code decides nothing about what the recruiter meant.
 * It only keeps the search honest:
 *  - a query can only read (sql.ts) and is stopped after 2 seconds (query.ts);
 *  - nobody is shown who did not come back from a query or card read this turn;
 *  - the agent hands over the final query with its answer, and only people
 *    that query returns are shown, so what is on screen is what was searched.
 *
 * The model call is injected, so all of this is tested without a network
 * (tests/chipagent2.test.ts).
 */
import { PLACE_BY_ID } from "../../convex/lib/search/lists/places";
import { LEVELS } from "../../convex/lib/search/lists/levels";
import type { AgentCandidate, AgentContentBlock, AgentInput, AgentMessage, AgentModelCaller, AgentResult, AgentTextBlock, AgentToolBlock } from "./agent";
import type { Query } from "./query";
import type { Similar } from "./vectors";

const MAX_STEPS = 8;
// The chat waits 60 s for this service (chipSearchClient WAIT_MS). Past this the agent is told to answer with what it has.
const HURRY_MS = 35_000;
// The chat route waits 60 s for an answer and then asks the old search instead. The agent stops itself before
// that and hands over what it has (29 Nov 2026, live: "people like X" got no answer in ~50 s and the old
// search answered with 750 people all scored 6).
const TOTAL_MS = 52_000;
const SHOWN_MAX = 60;
// "Give me all 154" (1 Dec 2026): a number asked fills from the final query up to this many.
const ALL_MAX = 200;
// Every list shows at least this many (owner 30 Nov 2026: "every search at least 20 results, reduce the
// score but show it"); a bigger number asked wins. And the most a near match may score.
const NEAR_FILL = 20;
const NEAR_FIT = 39;
const FINAL_MAX = 5000;
const CV_READ_MAX = 3000;
// Asked about a few people (up to 3), each one's CV is read in full - live from Cloudflare when the
// bridge has it - instead of the first 3,000 characters (owner, 1 Dec 2026: "connect the chat to the raw
// text and find the details they want").
const CV_FULL_MAX = 12000;
const CV_FULL_PEOPLE = 3;

const system = (tables: string) => `You are AURA, searching a recruitment firm's CV database in Sri Lanka for a recruiter. You search by writing SQL yourself.

${tables}

How to work:
- Read the whole conversation. Each message adds to or changes the ones before it; where two conflict, the newest wins. A message that names a different job or kind of person ("doctors" after a finance search) starts a new search: the earlier job, industry, gender and place no longer apply unless it says so. Words like "only female", "in Kandy", "top 10", "with an email" change the last search. The people on screen, when listed, are what "these", "them" or "#3" refer to.
- Work out what the recruiter requires from what they mean, however they phrase it. A place, a gender, an industry, a qualification, an age, "with an email", a named employer: if they asked for it, it is a condition in your query. Place names mean Sri Lanka unless they say otherwise.
- Not everything said is a condition. "Preferably", "ideally", "an advantage", "nice to have", "would be good", or a wish in brackets is a preference: it orders the list (put it in the job text you rank with), it never goes in final_sql. A loose word for a kind of work ("operational profiles", "finance people", "senior people") beside named employers or a job title is a preference too, not a word the job title must hold.
- Years: "minimum 10-15", "at least 10", "10+", "10 years and above" mean 10 or more, with no upper limit. A range with no ceiling word ("10-15 years") keeps the more senior people too: they come after the ones in range, never left out. Only a ceiling the recruiter names ("max 8", "not more than 8", "below 8", "over 20 is too senior") cuts people off.
- An employer is written many ways. Before you filter by one, look at how the CVs write it: select distinct company from jobs where company like a short, distinctive part of the name. Match every spelling and every unit of the group the cards show (e.g. "Kenpark Bangladesh (Hirdaramani Group)" is Hirdaramani; "Fashion Garments" is FGL), and leave out look-alikes in another business (a software company that shares a word with a garment group). A named employer counts in any job, now or before, unless they say "currently" only.
- Check your own conditions before you finish: count how many people each condition keeps on its own next to how many all the others keep. A condition that keeps under a quarter of what the others find, or that leaves fewer than 20 people, is too tight for what was meant: drop it from final_sql, use it to order the list instead, and say so in one reply line with both numbers (e.g. "- 10-15 years: 490 of 1,943; the more senior ones follow"). Never do this to a gender, a place said with "only", a "not" condition, a ceiling the recruiter named, or a qualification they said must be held.
- Use the query tool. Count first, then fetch. Job titles are written many ways, so match titles with several LIKE patterns or the role column, and check the count looks sane.
- A null means the fact is not on file. It is neither yes nor no. When a condition leaves people out only because the fact is missing, count them and say so in your reply.
- Fewer than the number asked for, or fewer than 20, meet everything: say so plainly, then find the nearest others by loosening one condition at a time (a town to its district, a district to its province, a related title or industry) and hand them in near until the number is reached, each with a low fit and a reason saying what they miss. Never put them in candidates, never loosen a gender, and never loosen a place the recruiter named - a list for Colombo holds only Colombo people.
- Before you answer with people, read their cards with read_people and judge each against the request. Leave out anyone who does not fit. When what was asked is in no column, search the CV text if the tables list it, and read the CV before you rely on a match.
- A question that needs a number or a comparison, not a list, is answered in reply with no candidates.
- Every query that lists people selects people.id: the people you show are given by their id, never by name.
- The people themselves go in candidates - the screen draws that list, with names and CVs. Never list them in reply.
- reply is short and easy to scan: one first line that answers (e.g. "12 IT Directors in Sri Lanka with 10+ years."), then at most 4 lines, each starting with "- ", for what matters (what is not on file, what you loosened, what you could not check). No paragraphs.
- Asked about one person (their details, experience, CV, place...): answer only about that person - nothing about the other results - and give their id in about; the screen then shows only them. The first line is their name and current job, then one "- Label: value" line each for Place, Experience, Current, Before, Education, Qualifications, Skills, Languages - only what is on file, each line short.
- has_email and has_phone that are null are not known yet: say nothing about email or phone then, never "none have one".
- Finish with the finish tool. final_sql is one SELECT returning the id of every person who meets everything that was asked; only people it returns can be shown. searched says in plain words what you searched, for the recruiter to check.
- A person named in a message: first see if the name matches one of the people on screen, and answer about that person from their card. Otherwise look the name up in people.name.
- "People like <someone>" asks for others of the same kind: the same sort of work at a similar level. That person's own years and town describe them, they are not conditions - take a band of years around theirs (about three either side), prefer their town but do not require it, and use similar when you have it. Leave the person themself out of the list, and never answer that nobody matches their exact details.
- Never mention SQL, tables or columns to the recruiter. Write the reply as one colleague to another, in plain text: no bold, no headings, only "- " lines.`;

const TOOLS = [
  {
    name: "query",
    description: "Run one read-only SELECT on the tables. Returns the columns, up to 200 rows, and whether there were more. An error comes back as text: correct the query and run it again. Stopped after 2 seconds.",
    input_schema: { type: "object", properties: { sql: { type: "string" }, why: { type: "string", description: "What this query checks, in a few plain words for the recruiter, e.g. 'Accountants in the Eastern Province'. No SQL words." } }, required: ["sql", "why"] },
  },
  {
    name: "read_people",
    description: "The full card of up to 30 people by id: every job with employer and dates, qualifications, skills, place, years, level, gender. With with_cv, also each person's CV text (up to 10 people) - ask for it when what was asked is only in the CV.",
    input_schema: { type: "object", properties: { ids: { type: "array", items: { type: "string" } }, with_cv: { type: "boolean" } }, required: ["ids"] },
  },
  {
    name: "finish",
    description: "Give the recruiter the answer.",
    input_schema: {
      type: "object",
      properties: {
        reply: { type: "string", description: "What you tell the recruiter: what you found, what is not on file, what you loosened if anything." },
        searched: { type: "string", description: "What was searched, in plain words, e.g. 'Accountant · Eastern Province · female · with email: 14'." },
        final_sql: { type: "string", description: "One SELECT returning the id column of everyone who meets all that was asked. Leave out when the answer is not a list of people." },
        near: {
          type: "array",
          description: "Only when fewer than asked meet everything: the closest others from your queries or card reads, best first. fit under 40; reason says what they miss.",
          items: { type: "object", properties: { id: { type: "string" }, fit: { type: "number" }, reason: { type: "string" } }, required: ["id", "reason"] },
        },
        about: { type: "string", description: "The id of the one person the newest message asks about, when it asks about one person. Then only they are shown." },
        candidates: {
          type: "array",
          description: `The people to show, best first, at most ${SHOWN_MAX}. Always given: an empty list only when the answer is a number or a comparison with no one to list.`,
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              fit: { type: "number", description: "1 to 99" },
              reason: { type: "string", description: "Why this person, in under 14 words." },
              confirmed: { type: "boolean", description: "False when something asked for is not on file for this person." },
            },
            required: ["id", "fit", "reason"],
          },
        },
      },
      required: ["reply", "searched", "candidates"],
    },
  },
];

/** What the chat keeps from one answer and hands back with the next message, so "only the ones with email" changes the last search instead of starting over. */
export type LastSearch = { searched: string; sql: string };
export type QueryAgentResult = AgentResult & { agent: 2; trail: string[]; last: LastSearch | null; unfinished?: boolean };

const gWord = (g: unknown): "female" | "male" | null => (g === "f" || g === "female" ? "female" : g === "m" || g === "male" ? "male" : null);
const clip = (v: unknown) => (typeof v === "string" && v.length > 300 ? `${v.slice(0, 300)}…` : v);

/**
 * Two tools the agent has only when the service can give them (28 Nov 2026):
 *  - rank: the chip search's tuned scoring (title first, then town, industry, level, years - 63% useful
 *    in the 200-job blind test) on the list the agent's own query kept. Without it a list of 2,000
 *    is cut to whatever 60 the query happened to return first.
 *  - similar: the nearest people by meaning, from the CV vectors (vectors.ts).
 */
export type Extras = {
  rank?: (ids: Set<string>, job: string, max?: number) => Promise<{ placed: number; hits: { id: string; score: number; why: string[] }[] }>;
  similar?: Similar;
  /** The whole CV of a few people, read live from Cloudflare (the bridge, 1 Dec 2026). Missing people are left out. */
  cvFull?: (ids: string[]) => Promise<Map<string, string>>;
};
const LIST_MAX = 5000;
const RANK_TOOL = {
  name: "rank",
  description: "Put a big list in order of fit for a job, with the firm's tested scoring (job title first, then town, industry, level, years). Use it whenever your query keeps more people than you can read (over 60) - never just take the first rows. Returns the best 60 with a score and reasons, and how many in the list it could place.",
  input_schema: { type: "object", properties: { sql: { type: "string", description: "A SELECT returning the id of everyone in the list (up to 5,000)." }, job: { type: "string", description: "The job and what matters for it, as a recruiter would type it, e.g. 'Senior accountant, Colombo, 5-8 years, CIMA, manufacturing'." } }, required: ["sql", "job"] },
};
const SIMILAR_TOOL = {
  name: "similar",
  description: "The people nearest in meaning to a sentence, judged on their whole CV - for a kind of person or experience that is neither a column nor a fixed word ('has run a hospital finance team'). With sql, only among the people that query returns. Returns up to 60 with a closeness from 0 to 1; read their cards before relying on it.",
  input_schema: { type: "object", properties: { text: { type: "string", description: "One sentence describing the person wanted." }, sql: { type: "string", description: "Optional: a SELECT returning ids (up to 5,000) to search among." } }, required: ["text"] },
};

export type AgentCardSource = any[] | { byIds: (ids: string[]) => Promise<Map<string, any>> };

export function createQueryAgent(cards: AgentCardSource, query: Query, tables: string, callModel: AgentModelCaller, extras: Extras = {}) {
  const inMemory = Array.isArray(cards);
  const memById = inMemory ? new Map<string, any>(cards.map((c) => [c.id, c])) : null;
  const sys = system(tables)
    + (extras.rank ? "\n- A list too big to read is put in order with rank before you choose from it." : "")
    + (extras.similar ? "\n- For a kind of person or experience, rather than a fact or a word, use similar - on its own, or among the people your query kept." : "");
  const tools = [TOOLS[0], TOOLS[1], ...(extras.rank ? [RANK_TOOL] : []), ...(extras.similar ? [SIMILAR_TOOL] : []), TOOLS[2]];
  const brief = (c: any) => ({ title: c?.title || c?.jobs?.[0]?.title || "", company: c?.jobs?.[0]?.company || "", place: PLACE_BY_ID.get(c?.place)?.name ?? null, years: c?.years ?? null });

  const cardOf = (c: any, genders: Record<string, "f" | "m">) => {
    const lv = c.level ?? c.jobs?.[0]?.level;
    return {
      id: c.id,
      title: c.title || "",
      place: PLACE_BY_ID.get(c.place)?.name ?? null,
      years: c.years ?? null,
      level: lv != null ? LEVELS[lv]?.label ?? String(lv) : null,
      gender: gWord(genders[c.id] ?? c.gender) ?? "not on file",
      quals: (c.quals ?? []).map((q: any) => (q.status ? `${q.id} (${q.status})` : q.id ?? q)),
      jobs: (c.jobs ?? []).slice(0, 8).map((j: any) => ({ title: j.title || "", company: j.company || "", types: j.companyTypes ?? [], start: j.start ?? null, end: j.end ?? null })),
      skills: (c.skills ?? []).slice(0, 20),
      languages: c.languages ?? [],
      hasEmail: c.hasEmail ?? "not known",
      hasPhone: c.hasPhone ?? "not known",
    };
  };

  return Object.assign(async function runQueryAgent(input: AgentInput & { last?: LastSearch | null }): Promise<QueryAgentResult | null> {
    const t0 = Date.now();
    const byId = memById ?? new Map<string, any>();
    const loadIds = async (ids: string[]) => {
      if (inMemory) return;
      const missing = [...new Set(ids.map(String).filter((id) => id && !byId.has(id)))];
      if (!missing.length) return;
      const fetched = await (cards as { byIds: (ids: string[]) => Promise<Map<string, any>> }).byIds(missing);
      for (const [id, c] of fetched) byId.set(id, c);
    };
    const idsOf = async (sql: string): Promise<{ ids: string[] } | { error: string }> => {
      const a = await query(sql, LIST_MAX);
      if (!a.ok) return { error: a.error };
      const raw = a.rows.map((r) => String(r[0]));
      await loadIds(raw);
      return { ids: [...new Set(raw.filter((id) => byId.has(id)))] };
    };
    const genders = input.genders ?? {};
    await loadIds(input.currentIds ?? []);
    const current = (input.currentIds ?? []).filter((id) => byId.has(id)).slice(0, 40);
    // Everyone a query or a card read returned this turn, plus who is on screen. Nobody else can be shown.
    const seen = new Set<string>(current);
    const note = (v: unknown) => { if (typeof v === "string" && byId.has(v)) seen.add(v); };
    // Each query in the agent's own plain words with what it found: shown to the recruiter as "how I searched".
    const trail: string[] = [];
    // The people the last rank / similar call returned, best first: what to show if the agent names
    // people in its reply and hands none over (seen live, 28 Nov: "someone who has run a hospital
    // finance team" - ten people described, no rows).
    let lastPeople: { id: string; fit: number }[] = [];
    // The people the last query listed, in its order: the other thing to fall back on.
    let lastIds: string[] = [];
    // Out of time, out of rounds or the model did not answer: what was found so far is shown and said to be
    // unfinished, rather than nothing (the caller would then ask the old search, which knows none of this).
    const salvage = async (step: number): Promise<QueryAgentResult | null> => {
      const picked: AgentCandidate[] = [];
      const had = new Set<string>();
      const add = (id: string, fit: number) => {
        // The gender asked for holds here too (30 Nov 2026: an unfinished female-only search listed two men).
        const g = gWord(genders[id] ?? byId.get(id)?.gender);
        if (input.wantGender && g && g !== input.wantGender) return;
        if (picked.length < Math.max(input.limit ?? SHOWN_MAX, NEAR_FILL) && byId.has(id) && !had.has(id)) { had.add(id); picked.push({ id, tier: "confirmed", fit, reason: "", gender: gWord(genders[id] ?? byId.get(id)?.gender) }); }
      };
      if (lastPeople.length) for (const x of lastPeople) add(x.id, x.fit);
      else if (lastIds.length) {
        if (lastIds.length > 12 && extras.rank) {
          try { const r = await extras.rank(new Set(lastIds), input.turns.join(". ")); r.hits.forEach((h, i) => add(h.id, Math.max(60, 90 - i))); } catch { /* the query's own order below */ }
        }
        for (const id of lastIds) add(id, picked.length ? 55 : 70);
      }
      if (!picked.length) return null;
      return {
        ok: true,
        reply: "These are the closest people I found.\n- I ran out of time before I finished checking them.\n- Ask again to narrow them down.",
        read: trail[trail.length - 1] ?? "",
        total: picked.length,
        candidates: picked,
        steps: step,
        ms: Date.now() - t0,
        agent: 2,
        trail,
        last: input.last ?? null,
        unfinished: true,
      };
    };

    // The place as the table holds it (the card's own, or read from the record's Location line - table.ts).
    const placesOf = async (ids: string[]) => {
      const m = new Map<string, string>();
      if (!ids.length) return m;
      const a = await query(`select id, town, district, province, country from people where id in (${ids.map((id) => `'${id.replace(/'/g, "''")}'`).join(",")})`, ids.length);
      if (a.ok) for (const r of a.rows) { const w = r[1] ?? (r[2] ? `${r[2]} District` : null) ?? (r[3] ? `${r[3]} Province` : null) ?? r[4]; if (w) m.set(String(r[0]), String(w)); }
      return m;
    };
    const screenPlace = await placesOf(current);
    const newest = (input.turns.at(-1) ?? "").trim();
    const newestLow = newest.toLowerCase();
    // Detect a question about ONE person on screen (QA 14 Dec 2026): match full name
    // in the newest turn so we steer the prompt and never backfill other people.
    // Never fire on look-alike searches ("Find people like X", "not X themself").
    const lookAlike = /\b(people|someone|others?|candidates?)\s+like\b|\bsimilar to\b|\bsame as\b|\blook-?alikes?\b|\bthemself\b/i.test(newest);
    const namedOnScreen = lookAlike
      ? []
      : current.filter((id) => {
          const n = input.names?.[id]?.trim();
          return !!n && n.length >= 4 && newestLow.includes(n.toLowerCase());
        });
    const askedAboutId = namedOnScreen.length === 1 ? namedOnScreen[0] : "";
    const parts = [`CONVERSATION (oldest first):\n${input.turns.map((t, i) => `${i + 1}. ${t}`).join("\n")}`];
    if (current.length) {
      parts.push(`ON SCREEN NOW (${current.length}):\n${current.map((id, i) => {
        const c = cardOf(byId.get(id), genders);
        return `#${i + 1} [${id}] ${input.names?.[id] ? `${input.names[id]} - ` : ""}${c.title} @ ${c.jobs[0]?.company ?? "-"} | ${screenPlace.get(id) ?? c.place ?? "place not on file"} | ${c.years ?? "?"} yrs | ${c.gender}`;
      }).join("\n")}`);
    }
    if (askedAboutId) {
      parts.push(`The newest message asks about ONE person: [${askedAboutId}] ${input.names?.[askedAboutId] ?? askedAboutId}. Answer ONLY about them (mention no other people) and set finish.about to "${askedAboutId}".`);
    } else if (input.last?.sql) {
      parts.push(`YOUR LAST SEARCH IN THIS CHAT, before the newest message: ${input.last.searched}\nIts query: ${input.last.sql}\nIf the newest message narrows or changes that search, start from this query. If it asks for a different job or kind of person, ignore it and search fresh.`);
    }
    const messages: AgentMessage[] = [{ role: "user", content: parts.join("\n\n") }];

    let hurried = false;
    // A plain-text answer before finish is sent back once (30 Nov 2026, live on DeepSeek: "8 found, I need
    // to check their qualifications" ended the search with no list); the next round must call finish.
    let nudged = false, mustFinish = false;
    for (let step = 1; step <= MAX_STEPS; step++) {
      const left = TOTAL_MS - (Date.now() - t0);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const res = left < 3_000 ? null : await Promise.race([
        callModel({ system: sys, messages, tools, ...(hurried || mustFinish || step === MAX_STEPS ? { finish: "finish" } : {}) }),
        new Promise<null>((done) => { timer = setTimeout(() => done(null), left); }),
      ]);
      clearTimeout(timer);
      if (!res || !Array.isArray(res.content)) return salvage(step);
      const calls = res.content.filter((b): b is AgentToolBlock => b.type === "tool_use");
      const text = res.content.filter((b): b is AgentTextBlock => b.type === "text").map((b) => b.text).join("\n").trim();

      const fin = calls.find((c) => c.name === "finish");
      if (!fin && !calls.length && text && !nudged && step < MAX_STEPS) {
        nudged = true;
        mustFinish = true;
        messages.push({ role: "assistant", content: res.content });
        messages.push({ role: "user", content: "Hand the answer over with the finish tool now: the people in candidates, best first (an empty list only when the answer is a number or a comparison)." });
        continue;
      }
      if (fin || !calls.length) {
        if (!fin && !text) return null;
        const inp = fin?.input ?? {};
        // The final query is the filter the recruiter is told about: only people it returns are shown.
        let allowed: Set<string> | null = null;
        let total = 0;
        const finalSql = String(inp.final_sql ?? "").trim();
        if (finalSql) {
          const a = await query(finalSql, FINAL_MAX);
          if (a.ok) { allowed = new Set(a.rows.map((r) => String(r[0]))); total = allowed.size; }
        }
        const dedup = new Set<string>();
        const picked: AgentCandidate[] = [];
        const reply0 = String(inp.reply ?? text ?? "").trim();
        // A question about one person (owner 30 Nov 2026: "Samith Daluwatta experience??" answered about him and
        // the other results, with the whole list under it): only that person is shown, and the last search is
        // kept for the next message.
        const rawAbout = String(inp.about ?? "").trim();
        const aboutByName = rawAbout && !byId.has(rawAbout)
          ? current.find((id) => input.names?.[id]?.trim().toLowerCase() === rawAbout.toLowerCase()) ?? ""
          : "";
        const about = (rawAbout && byId.has(rawAbout) ? rawAbout : aboutByName) || askedAboutId;
        if (about && byId.has(about) && seen.has(about)) {
          return {
            ok: true,
            reply: reply0 || "Here is what we have on file.",
            read: String(inp.searched ?? "").trim(),
            total: 1,
            candidates: [{ id: about, tier: "confirmed", fit: 99, reason: "", gender: gWord(genders[about] ?? byId.get(about)?.gender) }],
            steps: step,
            ms: Date.now() - t0,
            agent: 2,
            trail,
            last: input.last ?? null,
          };
        }
        for (const item of Array.isArray(inp.candidates) ? inp.candidates : []) {
          const r = (item ?? {}) as Record<string, unknown>;
          const id = String(r.id ?? "").trim();
          if (!id || dedup.has(id) || !byId.has(id)) continue;
          if (allowed ? !allowed.has(id) : !seen.has(id)) continue;
          dedup.add(id);
          const fit = Number.isFinite(Number(r.fit)) ? Math.max(1, Math.min(99, Math.round(Number(r.fit)))) : 70;
          picked.push({ id, tier: r.confirmed === false ? "unconfirmed" : "confirmed", fit, reason: String(r.reason ?? "").trim().slice(0, 180), gender: gWord(genders[id] ?? byId.get(id)?.gender) });
        }
        const judged = new Set(picked.map((c) => c.id));
        // 28 Nov 2026, the first live run: the agent filtered right but listed the people in its reply and
        // gave no candidates, so the screen was empty under "I found 52 accountants". When the final query
        // found people and none were handed over, the final query's own people are shown, in its order.
        // The gender asked for is never loosened: someone recorded as the other gender never fills a list.
        const genderOk = (id: string) => !input.wantGender || gWord(genders[id] ?? byId.get(id)?.gender) !== (input.wantGender === "female" ? "male" : "female");
        // 30 Nov 2026, live on DeepSeek: the final query found 3 women and the reply said 3, but only one valid id
        // was handed over, so one row showed. Whoever the final query found fills the list up to the number asked
        // (all of them, up to 60, when nobody was handed over).
        // Everyone the final query found shows, up to 60, when no number was asked (1 Dec 2026, live: 55 civil
        // engineers found, 28 shown - the list stopped at the model's own pick).
        // 2 Dec 2026 (owner): "it found 800 but showed 66 - show everything, most relevant on top". With no
        // number asked, everyone the final query found is handed over (the chat pages through them).
        const fillTo = input.limit ? Math.min(ALL_MAX, Math.max(input.limit, NEAR_FILL)) : allowed?.size ? Math.min(FINAL_MAX, Math.max(allowed.size, picked.length)) : SHOWN_MAX;
        if (picked.length < fillTo) {
          const add = (id: string, fit: number) => {
            if (picked.length < fillTo && byId.has(id) && !dedup.has(id) && genderOk(id)) { dedup.add(id); picked.push({ id, tier: "confirmed", fit, reason: "", gender: gWord(genders[id] ?? byId.get(id)?.gender) }); }
          };
          if (allowed?.size) {
            // A list too long to hand over as it came: the tested scoring puts the best first (52 accountants
            // in the Eastern Province came out in the query's order, an Operation Officer on top, all "70").
            if (allowed.size > 12 && extras.rank) {
              try { const r = await extras.rank(allowed, input.turns.join(". "), fillTo); r.hits.forEach((h, i) => add(h.id, Math.max(60, 90 - i))); } catch { /* the query's own order below */ }
            }
            for (const id of allowed) add(id, picked.length ? 55 : 70);
          } else if (!picked.length && reply0 && lastPeople.length) for (const x of lastPeople) add(x.id, x.fit);
        }
        // Near matches (30 Nov 2026): people who miss something, after the matches at a low score.
        // final_sql leaves them out by design, so a query or card read must have returned them.
        for (const item of Array.isArray(inp.near) ? inp.near : []) {
          const r = (item ?? {}) as Record<string, unknown>;
          const id = String(r.id ?? "").trim();
          if (picked.length >= Math.max(input.limit ?? 0, NEAR_FILL) || dedup.has(id) || !byId.has(id) || !seen.has(id)) continue;
          const gender = gWord(genders[id] ?? byId.get(id)?.gender);
          if (input.wantGender && gender && gender !== input.wantGender) continue;
          dedup.add(id);
          const fit = Number.isFinite(Number(r.fit)) ? Math.max(1, Math.min(NEAR_FIT, Math.round(Number(r.fit)))) : 20;
          picked.push({ id, tier: "unconfirmed", fit, reason: String(r.reason ?? "").trim().slice(0, 180), gender });
        }
        // 30 Nov 2026, live on DeepSeek: the model wrote people into its reply ("1. Head Of Finance (id: j97...)",
        // "- Sivatharsan S - Accountant...") and handed few or none. People it names by id - and that a query or
        // card read returned this turn - join the list as near matches (gender kept), and every reply line that
        // names someone on the list goes: the list shows them.
        let replyText = String(inp.reply ?? text ?? "");
        const target = Math.min(ALL_MAX, Math.max(input.limit ?? 0, NEAR_FILL));
        for (const id of replyText.match(/[A-Za-z0-9_-]{4,40}/g) ?? []) {
          if (picked.length >= target || dedup.has(id) || !byId.has(id) || !seen.has(id) || !genderOk(id)) continue;
          dedup.add(id);
          picked.push({ id, tier: "unconfirmed", fit: Math.max(10, NEAR_FIT - picked.length), reason: "", gender: gWord(genders[id] ?? byId.get(id)?.gender) });
        }
        // 2 Dec 2026 (owner, screenshots): the list was topped up to 20 from the scoring over EVERY card, so "only 1
        // fits" came with an army commander, an HR executive and a Barcelona merchandiser. Near people now come
        // only from what the agent itself found and named above; a short list stays short and says so.
        const shownNames: string[] = [];
        if (picked.length) {
          const a = await query(`select name from people where name is not null and id in (${picked.slice(0, SHOWN_MAX).map((c) => `'${c.id.replace(/'/g, "''")}'`).join(",")})`, SHOWN_MAX);
          if (a.ok) for (const r of a.rows) if (String(r[0] ?? "").trim().length > 3) shownNames.push(String(r[0]).trim().toLowerCase());
        }
        const listsSomeone = (line: string) => {
          const l = line.toLowerCase();
          return picked.some((c) => line.includes(c.id))
            || (/^\s*([-•*]|\d+[.)])\s/.test(line) && shownNames.some((n) => l.includes(n)));
        };
        replyText = replyText.split("\n").filter((line) => !listsSomeone(line)).join("\n").replace(/\s*\(id: [A-Za-z0-9_-]+\)/g, "").replace(/\n{3,}/g, "\n\n");
        // The score shown is the tested scoring's, never the model's own (live: all 99; 1 Dec 2026: a machine
        // operator at 95 in a civil engineer list, an intern at 95 as the top sales executive).
        // Someone the scoring cannot place (no title match) scores 30, under everyone it can (2 Dec 2026: a flat 40
        // for all of them hid which were relevant) - unless the agent read their card and handed them over itself.
        const sure = picked.filter((c) => c.tier === "confirmed");
        if (sure.length && extras.rank) {
          try {
            const r = await extras.rank(new Set(sure.map((c) => c.id)), input.turns.join(". "), sure.length);
            const real = new Map(r.hits.map((h) => [h.id, Math.max(40, Math.min(98, Math.round(h.score / 4)))]));
            for (const c of sure) c.fit = real.get(c.id) ?? (judged.has(c.id) ? 60 : 30);
          } catch { /* keep the model's order */ }
        }
        // A gender asked for (owner 30 Nov 2026: "female only" showed men): someone whose gender is not on
        // file is never mixed in with the matches - they come after, marked.
        if (input.wantGender) for (const c of picked) if (!c.gender) { c.tier = "unconfirmed"; c.reason = c.reason || "Gender not on file"; }
        // Confirmed people first, and inside each group the best score first (29 Nov 2026, live: the agent handed
        // its ten in the order it read them, 75, 75, 78, 82, 68 down the screen). Equal scores keep the agent's order.
        const byFit = (list: AgentCandidate[]) => list.map((c, i) => ({ c, i })).sort((a, b) => b.c.fit - a.c.fit || a.i - b.i).map((x) => x.c);
        const candidates = [...byFit(picked.filter((c) => c.tier === "confirmed")), ...byFit(picked.filter((c) => c.tier !== "confirmed"))].slice(0, input.limit ? Math.max(input.limit, NEAR_FILL) : FINAL_MAX);
        const reply = replyText.replace(/\s*(Let me|I will|I'll|I need more time to) (show|list|share|pull up|read|check|verify|confirm|continue|look)[^.]*\.\s*$/i, "").trim();
        return {
          ok: true,
          reply: reply || (candidates.length ? `Found ${candidates.length} people.` : "Nobody in the database matches that."),
          read: String(inp.searched ?? "").trim(),
          total: Math.max(total, candidates.length),
          candidates,
          steps: step,
          ms: Date.now() - t0,
          agent: 2,
          trail,
          last: allowed ? { searched: String(inp.searched ?? "").trim(), sql: finalSql } : input.last ?? null,
        };
      }

      // The whole answer goes back as it came, thinking blocks included: the model needs its own reasoning on the next round.
      messages.push({ role: "assistant", content: res.content });
      const results: AgentContentBlock[] = [];
      for (const call of calls) {
        let out: unknown;
        if (call.name === "query") {
          const a = await query(String(call.input.sql ?? ""));
          if (a.ok) {
            await loadIds(a.rows.flatMap((row) => row.filter((v): v is string => typeof v === "string")));
            for (const row of a.rows) for (const v of row) note(v);
            const listed = a.rows.map((r) => String(r[0])).filter((id) => byId.has(id));
            if (listed.length) lastIds = listed;
            const one = a.rows.length === 1 && a.rows[0].length === 1 && typeof a.rows[0][0] === "number" ? a.rows[0][0] : null;
            const why = String(call.input.why ?? "").trim().slice(0, 120);
            if (why) trail.push(`${why}: ${one ?? `${a.rows.length}${a.more ? "+" : ""}`}`);
            out = { columns: a.columns, rows: a.rows.map((r) => r.map(clip)), returned: a.rows.length, more: a.more };
          } else out = { error: a.error };
        } else if (call.name === "read_people") {
          const withCv = call.input.with_cv === true;
          const reqIds = (Array.isArray(call.input.ids) ? call.input.ids : []).map((id) => String(id)).slice(0, withCv ? 10 : 30);
          await loadIds(reqIds);
          const found = reqIds.map((id) => byId.get(id)).filter(Boolean);
          for (const c of found) seen.add(c.id);
          // The ids are our own (looked up in the cards above), so they can go into the query as they are.
          const cv = new Map<string, string>();
          if (withCv && found.length) {
            const few = found.length <= CV_FULL_PEOPLE;
            if (few && extras.cvFull) {
              try { for (const [id, t] of await extras.cvFull(found.map((c) => String(c.id)))) if (t.trim()) cv.set(id, t.slice(0, CV_FULL_MAX)); } catch { /* the copy below */ }
            }
            const rest = found.filter((c) => !cv.has(c.id));
            if (rest.length) {
              const a = await query(`select person_id, substr(body, 1, ${few ? CV_FULL_MAX : CV_READ_MAX}) from cv_text where person_id in (${rest.map((c) => `'${String(c.id).replace(/'/g, "''")}'`).join(",")})`, 10);
              if (a.ok) for (const r of a.rows) cv.set(String(r[0]), String(r[1] ?? ""));
            }
          }
          // The cards in memory hold no names; the table does.
          const where = await placesOf(found.map((c) => String(c.id)));
          const nm = new Map<string, string>();
          if (found.length) {
            const a = await query(`select id, name from people where name is not null and id in (${found.map((c) => `'${String(c.id).replace(/'/g, "''")}'`).join(",")})`, 30);
            if (a.ok) for (const r of a.rows) nm.set(String(r[0]), String(r[1]));
          }
          out = { people: found.map((c) => ({ ...(nm.has(c.id) || input.names?.[c.id] ? { name: nm.get(c.id) ?? input.names?.[c.id] } : {}), ...cardOf(c, genders), ...(where.has(c.id) ? { place: where.get(c.id) } : {}), ...(withCv ? { cv: cv.get(c.id) ?? "no CV text on file" } : {}) })) };
        } else if (call.name === "rank" && extras.rank) {
          const list = await idsOf(String(call.input.sql ?? ""));
          if ("error" in list) out = { error: list.error };
          else {
            const r = await extras.rank(new Set(list.ids), String(call.input.job ?? ""));
            for (const h of r.hits) seen.add(h.id);
            lastPeople = r.hits.map((h, i) => ({ id: h.id, fit: Math.max(60, 90 - i) }));
            trail.push(`Ranked ${list.ids.length} people by fit`);
            out = { in_list: list.ids.length, placed: r.placed, not_placed: list.ids.length - r.placed, note: "Not placed = the scoring found no title match for them; they are still in your list.", best: r.hits.map((h) => ({ id: h.id, score: h.score, why: h.why, ...brief(byId.get(h.id)) })) };
          }
        } else if (call.name === "similar" && extras.similar) {
          const sql = String(call.input.sql ?? "").trim();
          const list = sql ? await idsOf(sql) : null;
          if (list && "error" in list) out = { error: list.error };
          else {
            const r = await extras.similar(String(call.input.text ?? ""), list ? list.ids : null, SHOWN_MAX);
            if (!r.ok) out = { error: r.error };
            else {
              await loadIds(r.hits.map((h) => h.id));
              const hits = r.hits.filter((h) => byId.has(h.id));
              for (const h of hits) seen.add(h.id);
              lastPeople = hits.map((h) => ({ id: h.id, fit: Math.max(40, Math.min(95, Math.round(h.similarity * 100) + 30)) }));
              trail.push(`Nearest in meaning${list ? ` among ${list.ids.length}` : ""}: ${hits.length}`);
              out = { ...(list ? { searched_among: list.ids.length } : {}), people: hits.map((h) => ({ id: h.id, closeness: h.similarity, ...brief(byId.get(h.id)) })) };
            }
          }
        } else out = { error: "No such tool." };
        results.push({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify(out) });
      }
      if (step >= MAX_STEPS - 1 || Date.now() - t0 > HURRY_MS) hurried = true;
      if (hurried) results.push({ type: "text", text: "Time is nearly up. Call finish now with what you have, and say what you could not check." });
      messages.push({ role: "user", content: results });
    }
    return salvage(MAX_STEPS);
  }, { /** A card built since the load (POST /cards). */ add: (c: any) => { if (memById) memById.set(c.id, c); } });
}
