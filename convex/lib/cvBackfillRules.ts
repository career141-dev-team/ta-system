/**
 * Plain rules for the CV backfill jobs (admin/cvBackfill.ts, owner 1 Dec 2026). No database, no
 * network: tested in tests/cvbackfill.test.ts.
 */

/** Nobody can reach this person: no real name, no email, no phone (the route's `reachable`, inverted). */
export function unreachable(c: { fullName?: string | null; email?: string | null; phone?: string | null; phoneClean?: string | null }): boolean {
  const name = (c.fullName ?? "").trim();
  return !(name && name !== "Unnamed candidate") && !c.email?.trim() && !c.phone?.trim() && !c.phoneClean?.trim();
}

/** The first email in the CV's own words. */
export function emailFrom(text: string): string | null {
  const m = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  return m ? m[0].toLowerCase().replace(/\.$/, "") : null;
}

/**
 * The first phone number: 9 to 15 digits with the usual separators, never a date range or a year
 * span ("2015 - 2020"). Kept as written; `digits` is what the record's phoneClean holds.
 */
export function phoneFrom(text: string): { phone: string; digits: string } | null {
  for (const m of text.matchAll(/\+?\(?\d[\d\s().-]{7,20}\d/g)) {
    const raw = m[0].trim();
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) continue;
    if (/^(19|20)\d\d\s*[-.]\s*(19|20)\d\d$/.test(raw)) continue;
    if (/(19|20)\d\d[-./](0?[1-9]|1[0-2])[-./]\d{1,2}/.test(raw)) continue; // a date
    return { phone: raw, digits };
  }
  return null;
}

export type Details = { fullName?: string; currentJobTitle?: string; currentEmployer?: string; location?: string };

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The model's JSON answer, checked: strings only, short, no placeholders. */
export function readDetails(answer: string | null | undefined): Details {
  if (!answer) return {};
  const m = answer.match(/\{[\s\S]*\}/);
  if (!m) return {};
  let j: Record<string, unknown>;
  try { j = JSON.parse(m[0]); } catch { return {}; }
  const out: Details = {};
  const bad = (s: string) => !s || /^(n\/?a|none|null|unknown|not (stated|given|found)|-)$/i.test(s);
  const name = clean(j.fullName ?? j.name, 80);
  if (!bad(name) && /[A-Za-z]/.test(name) && !/@|\d{4,}|curriculum|resume|\bcv\b/i.test(name)) out.fullName = name;
  const title = clean(j.currentJobTitle ?? j.title, 120);
  if (!bad(title)) out.currentJobTitle = title;
  const employer = clean(j.currentEmployer ?? j.company, 120);
  if (!bad(employer)) out.currentEmployer = employer;
  const location = clean(j.location, 120);
  if (!bad(location)) out.location = location;
  return out;
}

export const DETAILS_SYSTEM = `You read the start of a CV and return JSON only:
{"fullName": "...", "currentJobTitle": "...", "currentEmployer": "...", "location": "..."}
- fullName: the candidate's own name as written at the top. Not a referee, not a company.
- currentJobTitle / currentEmployer: the newest job. location: the town or city they live in (the address line).
- Leave a field as "" when the CV does not say it. Never guess.`;

/** Which empty fields a backfill fills. A field that already holds something is never touched. */
export function fillPatch(c: Record<string, any>, found: Details & { email?: string | null; phone?: { phone: string; digits: string } | null }) {
  const patch: Record<string, string> = {};
  const empty = (k: string) => !(typeof c[k] === "string" && c[k].trim() && c[k].trim() !== "Unnamed candidate");
  if (found.fullName && empty("fullName")) patch.fullName = found.fullName;
  if (found.email && empty("email")) patch.email = found.email;
  if (found.phone && empty("phone") && empty("phoneClean")) { patch.phone = found.phone.phone; patch.phoneClean = found.phone.digits; }
  if (found.currentJobTitle && empty("currentJobTitle")) patch.currentJobTitle = found.currentJobTitle;
  if (found.currentEmployer && empty("currentEmployer")) patch.currentEmployer = found.currentEmployer;
  if (found.location && empty("location")) patch.location = found.location;
  return patch;
}

/**
 * A CV that was never fully read (2 Dec 2026): the person has CV text on file but no
 * job history on any of their CV rows. Read-only check that day: 1,659 of the 2,083
 * people with a referee section and no referees saved were like this - the reading
 * stopped after the name and contacts. Pure, so it is tested.
 */
export function neverFullyRead(resumes: { rawText?: string | null; rawTextKey?: string | null; jobHistory?: unknown[] | null }[]): boolean {
  const hasText = resumes.some((r) => (r.rawText ?? "").trim().length >= 200 || !!r.rawTextKey);
  const hasJobs = resumes.some((r) => (r.jobHistory?.length ?? 0) > 0);
  return hasText && !hasJobs;
}
