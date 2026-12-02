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
- kind: employer (a company they work or worked at; one value per company as written, plus its well-known full name: "FGL" -> "FGL", "Fashion Garments"), title (a job title or kind of role), years (min/max years of experience), place (town, district, province or country), gender (values "female" or "male"), qualification (CIMA, ACCA, MBA, a degree), skill (a tool or skill), industry (bank, hotel, hospital, apparel...), level (min 0-8: 0 trainee, 1 executive, 2 senior executive, 3 assistant manager, 4 manager, 5 senior manager, 6 head/AGM/DGM, 7 GM/director/VP, 8 CEO/MD), word (anything else).
- must is true only for what the recruiter requires. "preferably", "ideally", "nice to have", "a plus" -> must false.
- A loose description beside stronger conditions ("operational profiles at X") is must false: it orders the list.
- years: "minimum 10-15", "at least 10" = min 10, max null. "10-15 years" = min 10, max 15, ceiling false. Only "max", "not more than", "no more than", "too senior above" sets ceiling true.
- only true when the recruiter says only/must be in a place, or must hold a qualification. not true for "not from", "exclude", "except".
- current true for "currently", "now", "present"; "currently or previously" is false.
- With an earlier reading given, return the whole new reading: keep the earlier conditions unless the new message changes or drops them.`;

const esc = (s: string) => s.replace(/'/g, "''").toLowerCase();
const like = (col: string, v: string) => `lower(coalesce(${col},'')) like '%${esc(v)}%'`;
const anyOf = (vals: string[], f: (v: string) => string) => (vals.length ? `(${vals.map(f).join(" or ")})` : "0");

/** Only what the reader may give: known kinds, short values, numbers as numbers. */
export function cleanReading(raw: unknown): Reading | null {
  const r = (raw && typeof raw === "object" ? raw : null) as Record<string, any> | null;
  if (!r) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const conds: Cond[] = [];
  for (const c of Array.isArray(r.conds) ? r.conds : []) {
    if (!c || !KINDS.has(c.kind)) continue;
    const values = (Array.isArray(c.values) ? c.values : []).map((v: unknown) => String(v ?? "").trim()).filter((v: string) => v.length >= 2 && v.length <= 60).slice(0, 8);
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
    case "title": return `(${anyOf(c.values, (v) => like("p.title", v))} or ${c.current ? "0" : jobs(anyOf(c.values, (v) => like("j.title", v)))})`;
    case "years": {
      const lo = c.min != null ? `coalesce(p.years, -1) >= ${Number(c.min)}` : "1";
      return c.ceiling && c.max != null ? `(${lo} and coalesce(p.years, 999) <= ${Number(c.max)})` : `(${lo})`;
    }
    case "place": return anyOf(c.values.map((v) => v.replace(/s+(province|district)$/i, "")), (v) => `(${["p.town", "p.district", "p.province", "p.country"].map((col) => `lower(coalesce(${col},'')) = '${esc(v)}'`).join(" or ")})`);
    case "gender": return `(p.gender = '${esc(c.values[0])}')`;
    case "qualification": return `exists(select 1 from qualifications q where q.person_id = p.id and ${anyOf(c.values, (v) => like("q.qual", v))})`;
    case "skill": return `(exists(select 1 from skills s where s.person_id = p.id and ${anyOf(c.values, (v) => like("s.skill", v))}) or ${anyOf(c.values, (v) => like("p.search_text", v))})`;
    case "industry": return jobs(`exists(select 1 from job_company_types t where t.person_id = p.id and t.n = j.n and ${anyOf(c.values, (v) => like("t.type", v))})`);
    case "level": return `(coalesce(p.level, -1) >= ${Number(c.min ?? 0)})`;
    case "word": return anyOf(c.values, (v) => like("p.search_text", v));
  }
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
  if (c.kind === "level") return `level ${c.min}+`;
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

    const hard = reading.conds.filter(isHard);
    const musts = reading.conds.filter((c) => !isHard(c) && c.must).slice(0, MAX_MUSTS);
    const prefs = reading.conds.filter((c) => !isHard(c) && !c.must);
    const where = hard.length ? hard.map(gate).join(" and ") : "1";
    const bits = musts.length ? musts.map((c, i) => `(case when ${predicate(c)} then ${1 << i} else 0 end)`).join(" + ") : "0";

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
      `select p.id, ${bits} as m, ${prefBits} as pf, p.gender from people p where ${where} and ((${bits}) & ${keptMask}) = ${keptMask} order by ((${bits}) & ${looseMask}) desc, pf desc, p.years desc limit ${LIST_MAX}`,
      LIST_MAX,
    );
    if (!rows.ok) return null;
    const people = rows.rows.map((r) => ({ id: String(r[0]), m: Number(r[1]), pf: Number(r[2]), g: r[3] as string | null }));
    const total = people.length;

    // 5. RANK: the chip scoring inside each tier.
    const score = new Map<string, number>();
    if (deps.rank && people.length) {
      try { const r = await deps.rank(new Set(people.map((p) => p.id)), reading.job || input.turns[input.turns.length - 1], LIST_MAX); for (const h of r.hits) score.set(h.id, h.score); } catch { /* the query's own order */ }
    }
    const missed = (p: { m: number }) => loosened.filter((i) => !(p.m & (1 << i)));
    const genderUnknown = (p: { g: string | null }) => !!gender && !p.g;
    const tierOf = (p: (typeof people)[number]) => missed(p).length + (genderUnknown(p) ? 1 : 0);
    people.sort((a, b) => tierOf(a) - tierOf(b) || b.pf - a.pf || (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0));
    const top = Math.max(...people.map((p) => score.get(p.id) ?? 0), 1);
    const candidates: AgentCandidate[] = people.slice(0, input.limit ? Math.max(input.limit, 20) : LIST_MAX).map((p) => {
      const miss = missed(p).map((i) => `not ${label(musts[i])}`);
      if (genderUnknown(p)) miss.push("Gender not on file");
      const fit = Math.max(1, Math.min(99, Math.round(50 + 49 * ((score.get(p.id) ?? 0) / top)) - 25 * miss.length));
      return { id: p.id, tier: miss.length ? "unconfirmed" : "confirmed", fit, reason: miss.join("; "), gender: p.g === "female" || p.g === "male" ? p.g : null };
    });

    const read = `${[...hard, ...musts].map(label).join(" · ")}${prefs.length ? ` · ${prefs.map(label).join(", ")} first` : ""} — ${total.toLocaleString("en")} people`;
    const lines = [total ? `Found ${total.toLocaleString("en")} people.` : "Nobody in the database matches that."];
    for (const n of notes) lines.push(`- Only ${n.kept.toLocaleString("en")} of ${n.of.toLocaleString("en")} were ${label(musts[n.i])}, so they come first and the rest follow.`);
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
