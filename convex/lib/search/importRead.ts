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

THIS CV IS BEING IMPORTED: add two things to the same JSON.
1. In every item of "jobs" also give "industry" (the employer's business in 1-3 words, e.g. "bank", "apparel", "hotel", "software") and "duties" (what they did, at most 2 short lines).
2. A top-level "details" object. Only what the CV states; not written = null or []; never guess:
"details": {
 "isCv": true|false (false for a cover letter alone, a certificate, a form, a blank page),
 "name": "full name as written" or null,
 "emails": ["the person's own emails, never a referee's"], "phones": ["the person's own numbers"], "linkedin": "url" or null,
 "nic": "as written" or null, "passport": "as written" or null,
 "religion": "as written" or null, "maritalStatus": "as written" or null, "ethnicity": "as written" or null,
 "languages": [{"name": "...", "level": "as written" or null}],
 "summary": "2-3 plain lines about the person",
 "address": "home address as written" or null, "town": "..." or null, "district": "..." or null, "province": "..." or null, "country": "code" or null,
 "relocate": true|false|null, "abroad": true|false|null (willing to work abroad),
 "workingNow": true|false|null,
 "currentSalary": "as written" or null, "expectedSalary": "as written" or null, "notice": "as written" or null,
 "education": [{"kind": "phd"|"masters"|"degree"|"diploma"|"certificate"|"school"|"other", "name": "...", "field": "..." or null, "institution": "..." or null, "year": number or null, "result": "as written" or null}],
 "ol": "O/L results as written" or null, "al": {"stream": "..." or null, "results": "as written" or null} or null,
 "specialist": ["specialist words: systems, standards, tools, e.g. SAP FICO, Oracle, ICU, HVAC, IFRS"],
 "hobbies": ["short"],
 "referees": [{"name": "...", "title": "..." or null, "company": "..." or null, "phone": "..." or null, "email": "..." or null, "relationship": "..." or null}] (a two-column referee block is two people),
 "cvDate": "YYYY-MM of the latest date written in the CV" or null,
 "language": "language the CV is written in, ISO code"
}`;

export const importUser = (cvText: string, cvDate: string) => `CV received: ${cvDate}\n\n${cvText.slice(0, 12000)}`;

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
  "jobs", "skills", "moreSkills", "quals", "education", "certifications", "awards", "referees", "salary",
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
    awards: has(card.awards), referees: has(d.referees), salary: has(card.salary) || has(d.currentSalary) || has(d.expectedSalary),
    notice: card.noticeDays != null || has(d.notice), languages: has(card.languages), summary: has(d.summary),
    religion: has(d.religion), checks: has(card.checks),
  };
}

/** The details object out of a model answer, or null. */
export const detailsOf = (answer: string | null): any => (jsonOf<any>(answer) ?? {}).details ?? null;
