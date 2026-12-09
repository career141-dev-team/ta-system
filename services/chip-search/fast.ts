/**
 * The fast search path for the Database chat (plan v2, PR 2, 3 Dec 2026).
 *
 * Why: the query agent turned every condition it read into a gate, so one strict reading lost
 * profiles ("minimum 10-15 years" as a range, "operational" as a title word: 4 people shown of
 * 1,943 who fit). Here ONE short model read turns the request into conditions, and code does
 * the rest, the same way for every prompt:
 *   1. READ   Haiku, no thinking: the conditions, each must or preferred; or "not a list".
 *   2. COUNT  one query: how many people each mix of conditions keeps.
 *   3. CHECK  a must that cuts too much is loosened: its people come after, marked, never lost.
 *   4. MATCH  hard gates (gender, "only" a place, "not", a named ceiling, a must-hold
 *             qualification) remove; everything else only orders.
 *   5. RANK   the chip scoring inside each tier.
 * A prompt that is not a plain list (one person, a count, "people like X") answers null and
 * the query agent runs, as before. The answer has the agent's shape, so route and screen are unchanged.
 */
import type { AgentCandidate } from "./agent";
import type { QueryAgentResult } from "./agent2";
import type { Query } from "./query";
import { COMPANY_TYPES } from "../../convex/lib/search/lists/companies";

export type CondKind = "employer" | "title" | "years" | "place" | "gender" | "qualification" | "skill" | "industry" | "level" | "word";
export type Cond = {
  kind: CondKind;
  values: string[];
  min?: number | null;
  max?: number | null;
  /** false = preferred: orders only. */
  must: boolean;
  /** "only Colombo", a qualification they must hold: a hard gate. */
  only?: boolean;
  /** "not from X": a hard gate. */
  not?: boolean;
  /** "currently at", "now a": the newest job only. */
  current?: boolean;
  /** years: the max is a stated ceiling ("not more than 8"): a hard gate. */
  ceiling?: boolean;
  /** employer, set by code (companyIndex): group units and short forms. Found only through these = tier 3. */
  linked?: string[];
};
export type Reading = { list: boolean; job: string; conds: Cond[] };

const KINDS = new Set<CondKind>(["employer", "title", "years", "place", "gender", "qualification", "skill", "industry", "level", "word"]);
/** Loosened first: words that describe; named facts (an employer, a qualification) last. */
const LOOSEN_ORDER: CondKind[] = ["word", "title", "skill", "industry", "level", "years", "place", "qualification", "employer"];
/** The self-check (owner left the default, 2 Dec 2026): a must keeping under a quarter of what the others found, or under 20 left. */
export const CHECK = { share: 0.25, few: 20 };
const MAX_MUSTS = 8;
const LIST_MAX = 5000;

export const READER_SYSTEM = `You read a recruiter's request to search a candidate database. Answer only JSON:
{"list": true|false, "job": "the job as a recruiter would type it", "conds": [ {"kind": "...", "values": ["..."], "min": n|null, "max": n|null, "must": true|false, "only": bool, "not": bool, "current": bool, "ceiling": bool} ]}
- list is false when the request is not a list of people: one named person, a count or comparison, "people like <name>", or unclear. Then conds may be empty.
- kind: employer (a company they work or worked at; one value per company as written, plus its well-known full name: "FGL" -> "FGL", "Fashion Garments"), title (a job title or kind of role), years (min/max years of experience), place (town, district, province or country), gender (values "female" or "male"), qualification (CIMA, ACCA, MBA, a degree), skill (a tool or skill), industry, level (min and max on 0-8: 0 trainee, 1 executive, 2 senior executive, 3 assistant manager, 4 manager, 5 senior manager, 6 head/AGM/DGM, 7 GM/director/VP, 8 CEO/MD), word (anything else).
- title: one value per job asked, the job's own words with the department: "senior executive or assistant manager in sales" -> "Senior Sales Executive", "Assistant Manager Sales", "Assistant Sales Manager". Read abbreviations in the request (Asst, AM, Mgr, Sr, Exe, Exec, Accts, Fin, Mktg, HOD, AGM, DGM, GM). Every full form first, then the short forms people write in CV job titles for the same jobs ("Asst Manager Sales", "AM Sales", "Sr Sales Exe"); up to 12 values.
- level: "senior executive or assistant manager" = min 2, max 3. "manager or above" = min 4, max null. Set max only when the request names a top level ("X or Y", "up to manager"); a level inside a job title ("Finance Manager") sets min only.
- industry: ONE condition for every industry asked ("chemical or paint companies" is one condition). values = each industry as written ("chemical", "paint"), the matching employer types from ${COMPANY_TYPES.map((t) => t.id).join(", ")}, and when the industry is not one of those types, up to 5 well-known Sri Lankan companies in it per industry (chemical -> "CIC", "Haycarb", "Chemanex").
- must is true only for what the recruiter requires. "preferably", "ideally", "nice to have", "a plus" -> must false.
- A loose description beside stronger conditions ("operational profiles at X") is must false: it orders the list.
- years: "minimum 10-15", "at least 10" = min 10, max null. "10-15 years" = min 10, max 15, ceiling false. Only "max", "not more than", "no more than", "too senior above" sets ceiling true.
- only true when the recruiter says only/must be in a place, or must hold a qualification. not true for "not from", "exclude", "except".
- current true for "currently", "now", "present"; "currently or previously" is false.
- With an earlier reading given, return the whole new reading: keep the earlier conditions unless the new message changes or drops them.`;

const esc = (s: string) => s.replace(/'/g, "''").toLowerCase();
const like = (col: string, v: string) => `lower(coalesce(${col},'')) like '%${esc(v)}%'`;
const anyOf = (vals: string[], f: (v: string) => string) => (vals.length ? `(${vals.map(f).join(" or ")})` : "false");
/**
 * Every word starts a word of the column, any order, punctuation ignored (7 Dec 2026: "Assistant Manager Sales"
 * missed "Assistant Manager - Sales", the exact match for the request, and it came last). Words under 4 letters
 * must be whole: "IT" is not "items". Words are a-z0-9 only (`words`), so nothing needs escaping.
 * ponytail: abbreviations ("Asst.", "Mgr") are not expanded; add a short-form list when a search misses them.
 */
const PUNCT = ["-", "–", "—", "/", ",", ".", "(", ")", "&", ":", "|"];
const allWords = (col: string, ws: string[]) => {
  const text = `(' ' || ${PUNCT.reduce((s, ch) => `replace(${s}, '${ch}', ' ')`, `lower(coalesce(${col},''))`)} || ' ')`;
  return ws.length ? `(${ws.map((w) => `${text} like '% ${w}${w.length >= 4 ? "" : " "}%'`).join(" and ")})` : "false";
};
const TITLE_STOP = new Set(["of", "and", "the", "in", "for", "to", "a", "an"]);
const titleWords = (v: string) => words(v).split(" ").filter((w) => w && !TITLE_STOP.has(w));
const companyWords = (v: string) => core(v).split(" ").filter(Boolean);

/**
 * Company names learned from the cards (plan v2 rule 4, 3 Dec 2026). "FGL" is on 3 cards and "Fashion Garments"
 * on ~160; "Hirdaramani" is also written "Hirdramani". Built from the cards when they load: no AI, no job of its own.
 *   spell   another spelling of a one-word name: one or two letters off and at least 5x rarer (a typo), so two
 *           real companies with near names (both common) are never joined. Matched as the name itself (tier 1).
 *   linked  units the cards name with their group ("Kenpark Bangladesh (Hirdaramani Group)", on 2+ cards) and
 *           names whose first letters are the short form ("FGL" -> "Fashion Garments Ltd", on 5+ cards). Tier 3.
 * ponytail: "X Group - Unit" and "a unit of X" written outside brackets are not read; add when a search misses them.
 */
const SUFFIX = /\b(pvt|private|ltd|limited|plc|pte|llc|inc|co|company|corporation|corp|group|holdings|the|a|an|member|of|part|subsidiary)\b/g;
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const core = (s: string) => words(s.replace(/\(.*?\)/g, " ")).replace(SUFFIX, " ").replace(/\s+/g, " ").trim();
/** Edit distance, stopped once past max. */
function near(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...cur) > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}

export function companyIndex(names: Iterable<string>) {
  const count = new Map<string, number>();
  for (const n of names) if (n && n.trim()) count.set(n.trim(), (count.get(n.trim()) ?? 0) + 1);
  const word = new Map<string, number>();
  const units = new Map<string, Map<string, number>>();
  const short = new Map<string, Map<string, number>>();
  for (const [name, k] of count) {
    for (const w of core(name).split(" ")) if (w.length >= 5) word.set(w, (word.get(w) ?? 0) + k);
    const g = /^(.+?)\s*\(([^)]*\bgroup\b[^)]*)\)/i.exec(name);
    if (g && core(g[1]) && core(g[2])) {
      const m = units.get(core(g[2])) ?? new Map<string, number>();
      m.set(core(g[1]), (m.get(core(g[1])) ?? 0) + k);
      units.set(core(g[2]), m);
    }
    const plain = words(name.replace(/\(.*?\)/g, " ")).split(" ").filter(Boolean);
    for (const ws of [plain, core(name).split(" ").filter(Boolean)]) {
      if (ws.length < 2) continue;
      const m = short.get(ws.map((w) => w[0]).join("")) ?? new Map<string, number>();
      m.set(core(name), (m.get(core(name)) ?? 0) + k);
      short.set(ws.map((w) => w[0]).join(""), m);
    }
  }
  return function expand(values: string[]): { spell: string[]; linked: string[] } {
    const spell = new Set<string>(), linked = new Set<string>();
    for (const v of values) {
      const key = core(v);
      if (!key) continue;
      if (!key.includes(" ") && key.length >= 5) {
        const mine = word.get(key) ?? 0;
        for (const [w, k] of word) if (w !== key && w[0] === key[0] && (k * 5 <= mine || mine * 5 <= k) && near(w, key, key.length >= 9 ? 2 : 1)) spell.add(w);
      }
      for (const name of [key, ...spell]) for (const [u, k] of units.get(name) ?? []) if (k >= 2) linked.add(u);
      if (/^[a-z]{2,5}$/i.test(v.trim())) for (const [n, k] of short.get(v.trim().toLowerCase()) ?? []) if (k >= 5) linked.add(n);
    }
    const direct = [...values.map(core), ...spell];
    return { spell: [...spell].slice(0, 10), linked: [...linked].filter((l) => !direct.some((d) => d && l.includes(d))).slice(0, 20) };
  };
}

/** Only what the reader may give: known kinds, short values, numbers as numbers. */
export function cleanReading(raw: unknown): Reading | null {
  const r = (raw && typeof raw === "object" ? raw : null) as Record<string, any> | null;
  if (!r) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const conds: Cond[] = [];
  for (const c of Array.isArray(r.conds) ? r.conds : []) {
    if (!c || !KINDS.has(c.kind)) continue;
    const values = (Array.isArray(c.values) ? c.values : []).map((v: unknown) => String(v ?? "").trim()).filter((v: string) => v.length >= 2 && v.length <= 60).slice(0, c.kind === "industry" ? 16 : c.kind === "title" ? 12 : 8);
    const cond: Cond = { kind: c.kind, values, min: num(c.min), max: num(c.max), must: c.must !== false, only: c.only === true, not: c.not === true, current: c.current === true, ceiling: c.ceiling === true };
    if (cond.kind === "gender") cond.values = values.map((v: string) => v.toLowerCase()).filter((v: string) => v === "female" || v === "male").slice(0, 1);
    if (cond.kind === "years" || cond.kind === "level" ? cond.min == null && cond.max == null : !cond.values.length) continue;
    conds.push(cond);
  }
  return { list: r.list !== false, job: String(r.job ?? "").slice(0, 300), conds };
}

/** 1 when the person meets the condition, 0 when not (people row p). */
export function predicate(c: Cond): string {
  const jobs = (where: string) => `exists(select 1 from jobs j where j.person_id = p.id${c.current ? ` and (j.n = 0 or j."end" = 'present')` : ""} and ${where})`;
  switch (c.kind) {
    case "employer": return `(${jobs(anyOf(c.values, (v) => like("j.company", v)))}${c.current ? "" : ` or ${anyOf(c.values, (v) => like("p.current_company", v))}`})`;
    case "title": return `(${anyOf(c.values, (v) => allWords("p.title", titleWords(v)))} or ${c.current ? "false" : jobs(anyOf(c.values, (v) => allWords("j.title", titleWords(v))))})`;
    case "years": {
      const lo = c.min != null ? `coalesce(p.years, -1) >= ${Number(c.min)}` : "true";
      return c.ceiling && c.max != null ? `(${lo} and coalesce(p.years, 999) <= ${Number(c.max)})` : `(${lo})`;
    }
    case "place": return anyOf(c.values.map((v) => v.replace(/\s+(province|district)$/i, "")), (v) => `(${["p.town", "p.district", "p.province", "p.country"].map((col) => `lower(coalesce(${col},'')) = '${esc(v)}'`).join(" or ")})`);
    case "gender": return `(p.gender = '${esc(c.values[0])}')`;
    case "qualification": return `exists(select 1 from qualifications q where q.person_id = p.id and ${anyOf(c.values, (v) => like("q.qual", v))})`;
    case "skill": return `(exists(select 1 from skills s where s.person_id = p.id and ${anyOf(c.values, (v) => like("s.skill", v))}) or ${anyOf(c.values, (v) => like("p.search_text", v))})`;
    // An employer type (bank, apparel...) or, for an industry with no type (chemical, paint), the word or a
    // company the reader named in the employer's name (7 Dec 2026: "chemical" matched nobody).
    case "industry": {
      const named = (col: string) => anyOf(c.values, (v) => allWords(col, companyWords(v)));
      return `(${jobs(`(exists(select 1 from job_company_types t where t.person_id = p.id and t.n = j.n and ${anyOf(c.values, (v) => like("t.type", v))}) or ${named("j.company")})`)}${c.current ? "" : ` or ${named("p.current_company")}`})`;
    }
    case "level": return `(coalesce(p.level, -1) >= ${Number(c.min ?? 0)}${c.max != null ? ` and coalesce(p.level, 99) <= ${Number(c.max)}` : ""})`;
    case "word": return anyOf(c.values, (v) => like("p.search_text", v));
  }
}

/**
 * The employer found the second way (tier 3): a group unit or short form in the jobs, or the name in the CV text
 * before any "referee", "reference", "customers" or "clients" (a referee's employer or a client list is not
 * where they worked - half of the CV-text-only hits read by hand on 2 Dec 2026 were those). "false" when none. `pg`: the Postgres tables (pgtable.ts) - a word index and least() for FTS5 and min().
 * ponytail: "before the first such word", not "near a job line"; tighten if CV-text hits read wrong.
 */
export function linkedPredicate(c: Cond, cvText = false, pg = false): string {
  const parts: string[] = [];
  if (c.linked?.length) {
    const job = `exists(select 1 from jobs j where j.person_id = p.id${c.current ? ` and (j.n = 0 or j."end" = 'present')` : ""} and ${anyOf(c.linked, (v) => like("j.company", v))})`;
    parts.push(c.current ? job : `${job} or ${anyOf(c.linked, (v) => like("p.current_company", v))}`);
  }
  const vals = c.values.filter((v) => /[a-z0-9]/i.test(v));
  if (cvText && !c.current && vals.length) {
    const cut = `${pg ? "least" : "min"}(${["referee", "reference", "customers", "clients"].map((w) => `coalesce(nullif(instr(lower(body), '${w}'), 0), 1e9)`).join(", ")})`;
    const at = (v: string) => `nullif(instr(lower(body), '${esc(v)}'), 0)`;
    const match = vals.map((v) => `"${v.replace(/"/g, "").replace(/'/g, "''")}"`).join(pg ? " or " : " OR ");
    const found = pg ? `body_tsv @@ websearch_to_tsquery('simple', '${match}')` : `cv_text match '${match}'`;
    parts.push(`p.id in (select person_id from cv_text where ${found} and (${vals.map((v) => `${at(v)} < ${cut}`).join(" or ")}))`);
  }
  return parts.length ? `(${parts.join(" or ")})` : "false";
}

const isHard = (c: Cond) => c.not || c.only || c.kind === "gender" || (c.kind === "years" && !!c.ceiling);
/** The hard gate in SQL. Gender keeps "not on file" (they come after, marked - owner 30 Nov 2026). */
function gate(c: Cond): string {
  if (c.not) return `not ${predicate(c)}`;
  if (c.kind === "gender") return `(p.gender is null or ${predicate(c)})`;
  return predicate(c);
}

export function label(c: Cond): string {
  if (c.kind === "years") return c.ceiling && c.max != null ? `${c.min ?? 0}-${c.max} years` : `${c.min ?? 0}+ years`;
  if (c.kind === "level") return c.max != null ? `level ${c.min ?? 0}-${c.max}` : `level ${c.min ?? 0}+`;
  const v = c.values.join(" / ");
  return `${c.not ? "not " : ""}${c.current ? "now " : ""}${v}${c.only ? " only" : ""}`;
}

/**
 * The self-check, on the count of each mix of musts (bit i = must i met). Returns which musts are loosened,
 * with what each kept against what the others found. Pure, so it is tested without a table.
 */
export function selfCheck(musts: Cond[], counts: Map<number, number>): { loosened: number[]; notes: { i: number; kept: number; of: number }[] } {
  const meeting = (need: number) => { let n = 0; for (const [m, k] of counts) if ((m & need) === need) n += k; return n; };
  const kept = new Set(musts.map((_, i) => i));
  const notes: { i: number; kept: number; of: number }[] = [];
  const maskOf = (s: Set<number>) => [...s].reduce((m, i) => m | (1 << i), 0);
  while (kept.size > 1) {
    const together = meeting(maskOf(kept));
    let pick: { i: number; of: number; ratio: number; order: number } | null = null;
    for (const i of kept) {
      const without = new Set(kept); without.delete(i);
      const of = meeting(maskOf(without));
      const ratio = of ? together / of : 1;
      const order = LOOSEN_ORDER.indexOf(musts[i].kind);
      // Words that describe are loosened on the share rule; a named fact (an employer, a qualification,
      // a place) only when too few people are left.
      const describes = order < LOOSEN_ORDER.indexOf("years");
      if (!(ratio < CHECK.share && describes) && together >= CHECK.few) continue;
      if (!pick || order < pick.order || (order === pick.order && ratio < pick.ratio)) pick = { i, of, ratio, order };
    }
    if (!pick || together >= CHECK.few && pick.ratio >= CHECK.share) break;
    kept.delete(pick.i);
    notes.push({ i: pick.i, kept: together, of: pick.of });
  }
  return { loosened: notes.map((n) => n.i), notes };
}

export type FastDeps = {
  /** Haiku: the reading. Null = could not read. */
  ask: (system: string, user: string) => Promise<string | null>;
  query: Query;
  /** The chip scoring on these people, best first (the agent's rank tool). */
  rank?: (ids: Set<string>, job: string, max?: number) => Promise<{ placed: number; hits: { id: string; score: number; why: string[] }[] }>;
  /** Company spellings, group units, short forms (companyIndex). */
  employers?: (values: string[]) => { spell: string[]; linked: string[] };
  /** The table has its cv_text word index. */
  cvText?: boolean;
  /** The tables are Postgres (pgtable.ts), not the SQLite copy. */
  pg?: boolean;
};
export type FastInput = { turns: string[]; wantGender?: "female" | "male" | null; limit?: number | null; last?: Reading | null };
export type FastResult = QueryAgentResult & { reading: Reading };

const parseJson = (t: string | null) => {
  if (!t) return null;
  const m = t.match(/\{[\s\S]*\}/);
  try { return m ? JSON.parse(m[0]) : null; } catch { return null; }
};

export function createFast(deps: FastDeps) {
  return async function fast(input: FastInput): Promise<FastResult | null> {
    const t0 = Date.now();
    const user = `${input.last ? `Earlier reading: ${JSON.stringify(input.last)}\n` : ""}Messages (oldest first):\n${input.turns.map((t, i) => `${i + 1}. ${t}`).join("\n")}`;
    const reading = cleanReading(parseJson(await deps.ask(READER_SYSTEM, user)));
    if (!reading || !reading.list || !reading.conds.length) return null;
    if (input.wantGender && !reading.conds.some((c) => c.kind === "gender")) reading.conds.push({ kind: "gender", values: [input.wantGender], must: true });

    // Other spellings join the names asked (tier 1); group units, short forms and CV text are found after (tier 3).
    const asked = reading.conds.map((c) => c.kind === "employer" && deps.employers ? (() => { const e = deps.employers!(c.values); return { ...c, values: [...new Set([...c.values, ...e.spell])], linked: e.linked }; })() : c);
    const hard = asked.filter(isHard);
    const musts = asked.filter((c) => !isHard(c) && c.must).slice(0, MAX_MUSTS);
    const prefs = asked.filter((c) => !isHard(c) && !c.must);
    const where = hard.length ? hard.map(gate).join(" and ") : "true";
    const second = musts.map((c) => (c.kind === "employer" ? linkedPredicate(c, deps.cvText, deps.pg) : "false"));
    const met = (c: Cond, i: number) => (second[i] === "false" ? predicate(c) : `(${predicate(c)} or ${second[i]})`);
    const bits = musts.length ? musts.map((c, i) => `(case when ${met(c, i)} then ${1 << i} else 0 end)`).join(" + ") : "0";
    // How many employer musts were met only the second way.
    const lk = musts.map((c, i) => (second[i] === "false" ? "" : `(case when not ${predicate(c)} and ${second[i]} then 1 else 0 end)`)).filter(Boolean).join(" + ") || "0";

    // 2. COUNT: one query, every mix of musts.
    const counted = await deps.query(`select ${bits} as m, count(*) from people p where ${where} group by m`, 1 << MAX_MUSTS);
    if (!counted.ok) return null;
    const counts = new Map<number, number>(counted.rows.map((r) => [Number(r[0]), Number(r[1])]));
    // 3. CHECK
    const { loosened, notes } = selfCheck(musts, counts);
    const keptMask = musts.reduce((m, _, i) => (loosened.includes(i) ? m : m | (1 << i)), 0);
    const looseMask = loosened.reduce((m, i) => m | (1 << i), 0);

    // 4. MATCH: everyone the hard gates and the kept musts let through; loosened and preferred only order.
    const prefBits = prefs.length ? prefs.map((c) => `(case when ${predicate(c)} then 1 else 0 end)`).join(" + ") : "0";
    const gender = input.wantGender ?? reading.conds.find((c) => c.kind === "gender")?.values[0] ?? null;
    // ponytail: past 5,000 the most experienced are kept; a list that long is narrowed by the next message.
    const rows = await deps.query(
      `select p.id, ${bits} as m, ${prefBits} as pf, p.gender, ${lk} as lk from people p where ${where} and ((${bits}) & ${keptMask}) = ${keptMask} order by lk, ((${bits}) & ${looseMask}) desc, pf desc, p.years desc nulls last limit ${LIST_MAX}`,
      LIST_MAX,
    );
    if (!rows.ok) return null;
    const people = rows.rows.map((r) => ({ id: String(r[0]), m: Number(r[1]), pf: Number(r[2]), g: r[3] as string | null, lk: Number(r[4]) }));
    const linkedOnly = people.filter((p) => p.lk).length;
    const total = people.length;

    // 5. RANK: the chip scoring inside each tier.
    const score = new Map<string, number>();
    if (deps.rank && people.length) {
      try { const r = await deps.rank(new Set(people.map((p) => p.id)), reading.job || input.turns[input.turns.length - 1], LIST_MAX); for (const h of r.hits) score.set(h.id, h.score); } catch { /* the query's own order */ }
    }
    const missed = (p: { m: number }) => loosened.filter((i) => !(p.m & (1 << i)));
    const genderUnknown = (p: { g: string | null }) => !!gender && !p.g;
    const tierOf = (p: (typeof people)[number]) => missed(p).length + (genderUnknown(p) ? 1 : 0);
    people.sort((a, b) => Math.sign(a.lk) - Math.sign(b.lk) || tierOf(a) - tierOf(b) || b.pf - a.pf || (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0));
    const top = Math.max(...people.map((p) => score.get(p.id) ?? 0), 1);
    const candidates: AgentCandidate[] = people.slice(0, input.limit ? Math.max(input.limit, 20) : LIST_MAX).map((p) => {
      const miss = missed(p).map((i) => `not ${label(musts[i])}`);
      if (p.lk) miss.push("employer found through a group company or the CV text");
      if (genderUnknown(p)) miss.push("Gender not on file");
      const fit = Math.max(1, Math.min(99, Math.round(50 + 49 * ((score.get(p.id) ?? 0) / top)) - 25 * miss.length));
      return { id: p.id, tier: miss.length ? "unconfirmed" : "confirmed", fit, reason: miss.join("; "), gender: p.g === "female" || p.g === "male" ? p.g : null };
    });

    const read = `${[...hard, ...musts].map(label).join(" · ")}${prefs.length ? ` · ${prefs.map(label).join(", ")} first` : ""} — ${total.toLocaleString("en")} people`;
    const lines = [total ? `Found ${total.toLocaleString("en")} people.` : "Nobody in the database matches that."];
    for (const n of notes) lines.push(`- Only ${n.kept.toLocaleString("en")} of ${n.of.toLocaleString("en")} were ${label(musts[n.i])}, so they come first and the rest follow.`);
    if (linkedOnly) lines.push(`- ${linkedOnly.toLocaleString("en")} more were found through a group company or the CV text; they come last.`);
    if (prefs.length) lines.push(`- ${prefs.map(label).join(", ")} go first, nobody is left out for it.`);
    return {
      ok: true,
      reply: lines.join("\n"),
      read,
      total,
      candidates,
      steps: 1,
      ms: Date.now() - t0,
      agent: 2,
      trail: [read],
      last: null,
      reading,
    };
  };
}
