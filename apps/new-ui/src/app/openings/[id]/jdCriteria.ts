// "What we match candidates on": the opening's requirements, what of them is real,
// and what an edit sends (1 Dec 2026, meeting 4.1). No imports: the root tests read it.

export type Requirements = {
  niceToHave?: string[];
  requiredSkills?: string[];
  salaryCurrency?: string | null;
  salaryMax?: number | null;
  salaryMin?: number | null;
  seniority?: string | null;
  yearsMax?: number | null;
  yearsMin?: number | null;
  /** requirementsStatus; "extracted" once the JD has been read. */
  status?: string | null;
  /** Fields a person set by hand. */
  locked?: string[];
};

/** The backend's seniority words (convex/lib/jobRequirements SENIORITY_LABEL), copied. */
export const LEVELS: [string, string][] = [
  ["entry_level", "Entry-Level"], ["mid_level", "Mid-Level"], ["executive", "Executive"], ["senior_executive", "Senior Executive"],
  ["manager", "Manager"], ["senior_manager", "Senior Manager"], ["agm", "AGM"], ["gm", "GM"], ["director", "Director"], ["c_suite", "C-Suite"], ["other", "Other"],
];

/** A new opening is created "mid level, 2 years": shown only once the JD is read or a
 *  person has set it, as matching itself counts them (src/lib/assessment.ts). */
export function realRequirements(r: Requirements | null | undefined): Requirements {
  if (!r) return {};
  const set = (field: string) => r.status === "extracted" || !!r.locked?.includes(field);
  return {
    ...r,
    seniority: set("seniorityLevel") ? r.seniority : null,
    yearsMin: set("experienceMinYears") ? r.yearsMin : null,
    yearsMax: set("experienceMaxYears") || set("experienceMinYears") ? r.yearsMax : null,
  };
}

/** The edit form's own words: numbers as typed, blank = none. */
export type Draft = { skills: string[]; nice: string[]; seniority: string; yearsMin: string; yearsMax: string; salaryMin: string; salaryMax: string; currency: string };
const typed = (n: number | null | undefined) => (n == null ? "" : String(n));
export function draftOf(given: Requirements | null | undefined): Draft {
  const r = realRequirements(given);
  return {
    skills: r.requiredSkills ?? [], nice: r.niceToHave ?? [], seniority: r.seniority ?? "",
    yearsMin: typed(r.yearsMin), yearsMax: typed(r.yearsMax), salaryMin: typed(r.salaryMin), salaryMax: typed(r.salaryMax), currency: r.salaryCurrency ?? "",
  };
}

export type Changes = {
  requiredSkills?: string[]; niceToHaveSkills?: string[]; seniorityLevel?: string;
  experienceMinYears?: number; experienceMaxYears?: number | null;
  salaryMin?: number | null; salaryMax?: number | null; salaryCurrency?: string;
};

/** Only what changed is sent: a field sent is locked against later JD readings. */
export function changesOf(was: Draft, now: Draft): { ok: true; changes: Changes } | { ok: false; message: string } {
  const differs = (...keys: (keyof Draft)[]) => keys.some((k) => JSON.stringify(was[k]) !== JSON.stringify(now[k]));
  const num = (s: string) => (s.trim() ? Number(s.replace(/,/g, "")) : null);
  const c: Changes = {};
  if (differs("skills")) {
    if (!now.skills.length) return { ok: false, message: "Keep at least one must-have skill." };
    c.requiredSkills = now.skills;
  }
  if (differs("nice")) c.niceToHaveSkills = now.nice;
  if (differs("seniority") && now.seniority) c.seniorityLevel = now.seniority;
  const lo = num(now.yearsMin), hi = num(now.yearsMax), from = num(now.salaryMin), to = num(now.salaryMax);
  if ([lo, hi, from, to].some((n) => Number.isNaN(n))) return { ok: false, message: "Years and salary must be numbers." };
  if (differs("yearsMin", "yearsMax")) {
    if (lo != null && hi != null && hi < lo) return { ok: false, message: "Maximum years cannot be below the minimum." };
    c.experienceMinYears = lo ?? 0;
    c.experienceMaxYears = hi;
  }
  if (differs("salaryMin", "salaryMax")) {
    if (from != null && to != null && to < from) return { ok: false, message: "Maximum salary cannot be below the minimum." };
    c.salaryMin = from;
    c.salaryMax = to;
  }
  if (differs("currency")) c.salaryCurrency = now.currency;
  return { ok: true, changes: c };
}
