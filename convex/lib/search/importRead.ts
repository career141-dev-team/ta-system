/**
 * The one read of an imported CV (15 Dec 2026, batch-001 + the old SharePoint
 * library, plan docs/ops/BATCH-001-IMPORT-FIELDS-2026-12-14.md): one Haiku call
 * gives the chip profile (PROFILE_SYSTEM, the same rules as every card) AND
 * every detail the record needs. The whole answer is kept in R2 for ever, so a
 * field added later is filled from it without reading the CV again. Pure.
 */
import { PROFILE_SYSTEM, jsonOf } from "./profile";

export const IMPORT_MODEL = "claude-haiku-5-5";

export const IMPORT_SYSTEM = `${PROFILE_SYSTEM}

THIS CV IS BEING IMPORTED: add two things to the same JSON. Keep it short: one line of JSON, no line breaks or indents, no code fence. Short means the wording, never fewer items: still give every skill the CV names (up to 30), every job, every qualification.
1. In every item of "jobs" also give "industry" (the employer's business in 1-3 words, e.g. "bank", "apparel", "hotel", "software") and "duties" (what they did, one line, at most 15 words).
2. A top-level "details" object, always, even when this is not a CV. Only what the CV states; not written = null or []; never guess:
"details": {
 "isCv": true|false (false for a cover letter alone, a certificate, a form, a blank page),
 "name": "full name as written" or null,
 "emails": ["the person's own emails, never a referee's"], "phones": ["the person's own numbers"], "linkedin": "url" or null,
 "nic": "as written" or null, "passport": "as written" or null,
 "religion": "as written" or null, "maritalStatus": "as written" or null, "ethnicity": "as written" or null,
 "languages": [{"name": "...", "level": "as written" or null}],
 "summary": "one plain line about the person, at most 25 words",
 "address": "home address as written" or null, "town": "..." or null, "district": "..." or null, "province": "..." or null, "country": "code" or null,
 "relocate": true|false|null, "abroad": true|false|null (willing to work abroad),
 "workingNow": true|false|null,
 "currentSalary": "as written" or null, "expectedSalary": "as written" or null, "notice": "as written" or null,
 "education": [{"kind": "phd"|"masters"|"degree"|"diploma"|"certificate"|"school"|"other", "name": "...", "field": "..." or null, "institution": "..." or null, "year": number or null, "result": "as written" or null}],
 "ol": "O/L results as written" or null, "al": {"stream": "..." or null, "results": "as written" or null} or null,
 "specialist": ["specialist words: systems, standards, tools, e.g. SAP FICO, Oracle, ICU, HVAC, IFRS"],
 "hobbies": ["short"],
 "referees": [{"name": "...", "title": "..." or null, "company": "..." or null, "phone": "..." or null, "email": "..." or null, "relationship": "..." or null}] (a two-column referee block is two people),
 "cvDate": "YYYY-MM of the latest date written in the CV" or null (only a date the CV itself shows; "present" is not a date),
 "language": "language the CV is written in, ISO code"
}`;

// No "CV received" line (15 Dec 2026): these CVs are years old, and giving today's date made
// Claude write today as the CV's date. Years stop at the CV's own date instead (cvAsOf).
export const importUser = (cvText: string) => cvText.slice(0, 12000);

const ym = (s: unknown): Date | null => {
  const m = typeof s === "string" ? s.match(/^(\d{4})(?:-(\d{1,2}))?/) : null;
  if (!m || +m[1] < 1970) return null;
  // The end of that month (or year): a CV dated 2013-05 counts May too.
  return m[2] ? new Date(Date.UTC(+m[1], +m[2], 0)) : new Date(Date.UTC(+m[1], 11, 31));
};
/**
 * The day an imported CV's years stop at: the latest of the date it shows (details.cvDate) and
 * every job date written (not "present"); none = null = today. A date after today is ignored.
 * ponytail: a CV whose only date is the "2012 -" of its current job counts that job as ~0 years;
 * an undercount beats the 17.9 the trial gave. Upgrade: the file's own date when the import has it.
 */
export function cvAsOf(details: any, raw: any): Date | null {
  const dates = [ym(details?.cvDate), ...((raw?.jobs ?? []) as any[]).flatMap((j) => [ym(j?.start), j?.end === "present" ? null : ym(j?.end)])]
    .filter((d): d is Date => !!d && d.getTime() < Date.now());
  return dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null;
}

/** Haiku 5.5 dollars per million tokens (as services/chip-search/server.ts); the Batch API takes half. */
const RATE = { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 };
export type Usage = { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
export function batchUsd(u: Usage): number {
  return ((u.input_tokens ?? 0) * RATE.input + (u.output_tokens ?? 0) * RATE.output
    + (u.cache_creation_input_tokens ?? 0) * RATE.cacheWrite + (u.cache_read_input_tokens ?? 0) * RATE.cacheRead) / 1e6 / 2;
}

/** The fields the trial report counts, each "filled" or not, from the card and the details. */
export const FIELDS = [
  "isCv", "name", "email", "phone", "gender", "dob", "place", "role", "level", "years", "freelanceYears",
  "jobs", "skills", "moreSkills", "quals", "education", "certifications", "awards", "referees", "salary", "licence",
  "notice", "languages", "summary", "religion", "checks",
] as const;

const has = (x: unknown) => (Array.isArray(x) ? x.length > 0 : x != null && x !== "" && x !== false);
export function filled(card: any, details: any): Record<(typeof FIELDS)[number], boolean> {
  const d = details ?? {};
  return {
    isCv: d.isCv !== false, name: has(d.name), email: has(d.emails), phone: has(d.phones),
    gender: has(card.gender), dob: has(card.dob), place: has(card.place), role: has(card.roles), level: card.level != null,
    years: card.years != null, freelanceYears: card.freelanceYears != null, jobs: has(card.jobs), skills: has(card.skills),
    moreSkills: has(card.moreSkills), quals: has(card.quals), education: has(d.education), certifications: has(card.certifications),
    awards: has(card.awards), referees: has(d.referees), licence: has(card.licence), salary: has(card.salary) || has(d.currentSalary) || has(d.expectedSalary),
    notice: card.noticeDays != null || has(d.notice), languages: has(card.languages), summary: has(d.summary),
    religion: has(d.religion), checks: has(card.checks),
  };
}

/**
 * The details object out of a model answer, or null. The trial (15 Dec 2026) had 2 of 200 answers
 * that were only the details object (no card around it): those are taken as the details.
 */
export function detailsOf(answer: string | null): any {
  const j = jsonOf<any>(answer) ?? {};
  if (j.details && typeof j.details === "object") return j.details;
  return "isCv" in j && !("jobs" in j) ? j : null;
}

// ── The money rules of readAll (owner 15 Dec 2026: "$55 cap") ─────────────────
/** The 200-CV trial of 15 Dec measured $0.000541 a CV; a batch costing over ~1.5x that stops the run. */
export const PER_CV_TRIAL = 0.000541, PER_CV_STOP = 0.0008;
type Money = { batches: { cvs: number; line: number; done: boolean }[]; total: { read: number; usd: number } };
const perCvOf = (s: Money) => (s.total.read >= 1000 ? s.total.usd / s.total.read : PER_CV_TRIAL);
/** Money spent so far plus what the batches sent and not yet collected will cost. */
export function committedUsd(s: Money): number {
  return s.total.usd + s.batches.filter((b) => !b.done).reduce((sum, b) => sum + (b.cvs - b.line) * perCvOf(s), 0);
}
/** May one more batch of `cvs` be sent without passing the cap? Priced at the higher of trial and measured. */
export const mayAddBatch = (s: Money & { capUsd: number }, cvs: number) =>
  committedUsd(s) + cvs * Math.max(PER_CV_TRIAL, perCvOf(s)) <= s.capUsd;
