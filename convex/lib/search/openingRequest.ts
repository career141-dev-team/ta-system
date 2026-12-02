/**
 * An opening as one plain search request for the chip search (2 Dec 2026,
 * step 1 of moving Database matches onto it).
 *
 * The old reverse match (matching/agent2) searched the whole database by the
 * JD's meaning and scored with a fixed formula; the chip search - title first,
 * then town, industry, level, years, with an AI check - is what was tuned on
 * 200 blind-graded jobs. It reads what a recruiter types, so the opening is
 * written the way a recruiter would type it: the job, the other names Research
 * found for it, the towns, the years, the level when the title does not say
 * it, the client's industry as a preference, and up to five must-haves.
 *
 * Left out on purpose: the client's name (the reader would take it as an
 * employer to search), salary (cards hold no salary), and the JD's prose
 * (long text drowns the title the search ranks by). Pure: no database.
 */
import { levelFromTitle } from "./lists/levels";

export interface OpeningForRequest {
  title: string;
  /** Research's "Similar designation" line, already split (src/lib/similarTitles.ts). */
  similarTitles?: string[];
  workLocations?: { name: string; archived?: boolean; radiusKm?: number }[];
  /** The free-text location; used only when no work location is set. */
  location?: string | null;
  experienceMinYears?: number | null;
  experienceMaxYears?: number | null;
  seniorityLevel?: string | null;
  clientIndustry?: string | null;
  requiredSkills?: string[];
  educationLevel?: string | null;
  languagesRequired?: string[];
  targetGender?: string | null;
}

/** The opening's level as words and on the chip search's own ladder (lists/levels). */
const LEVELS: Record<string, [string, number]> = {
  entry_level: ["entry level", 0], executive: ["executive", 1], senior_executive: ["senior executive", 2],
  manager: ["manager", 4], senior_manager: ["senior manager", 5], agm: ["AGM", 6], gm: ["general manager", 7],
  director: ["director", 7], c_suite: ["C-level", 8],
};
const EDUCATION_WORDS: Record<string, string> = {
  diploma: "a diploma", bachelor: "a bachelor's degree", master: "a master's degree", phd: "a PhD",
  professional_cert: "a professional qualification", bachelor_or_master: "a bachelor's or master's degree",
};
/** Industry values that name no industry. */
const NO_INDUSTRY = new Set(["", "other", "others", "any", "n/a", "na", "general", "multiple"]);
const MAX_SIMILAR = 4;
const MAX_SKILLS = 5;
/** A must-have the search can use: a skill or qualification of up to 3 words, not a JD sentence. */
const shortSkill = (s: string) => s.length >= 2 && s.length <= 32 && s.split(/\s+/).length <= 3 && !/[.;:]/.test(s);
const MAX_PLACES = 4;

const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();
const distinct = (xs: string[]) => {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const k = x.toLowerCase();
    if (!x || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/** The towns, e.g. "Kandy (within 15 km) or Galle"; empty when none is known. */
function placesOf(o: OpeningForRequest): string {
  const rows = (o.workLocations ?? []).filter((l) => !l.archived && clean(l.name));
  const named = rows.length
    ? rows.map((l) => clean(l.name) + (l.radiusKm ? ` (within ${l.radiusKm} km)` : ""))
    : clean(o.location) ? [clean(o.location)] : [];
  const list = distinct(named).slice(0, MAX_PLACES);
  return list.length > 1 ? `${list.slice(0, -1).join(", ")} or ${list[list.length - 1]}` : list[0] ?? "";
}

/** "5-8 years", "5+ years", "up to 3 years"; empty when not stated (0 and none read as not stated). */
function yearsOf(min?: number | null, max?: number | null): string {
  const lo = typeof min === "number" && min > 0 ? min : null;
  const hi = typeof max === "number" && max > 0 && (lo === null || max >= lo) ? max : null;
  if (lo !== null && hi !== null) return lo === hi ? `${lo} years experience` : `${lo}-${hi} years experience`;
  if (lo !== null) return `${lo}+ years experience`;
  if (hi !== null) return `up to ${hi} years experience`;
  return "";
}

/**
 * The request, one sentence per part, or null when the opening has no title
 * (nothing to search by). Same opening in, same words out - the chip search
 * holds answers by their words, so a re-run with nothing changed is free.
 */
export function openingRequest(o: OpeningForRequest): string | null {
  const title = clean(o.title);
  if (!title) return null;
  const parts: string[] = [];

  const similar = distinct((o.similarTitles ?? []).map(clean)).filter((t) => t.toLowerCase() !== title.toLowerCase()).slice(0, MAX_SIMILAR);
  const where = placesOf(o);
  parts.push(`${title}${similar.length ? ` (also called ${similar.join(", ")})` : ""}${where ? ` in ${where}` : ""}.`);

  const years = yearsOf(o.experienceMinYears, o.experienceMaxYears);
  if (years) parts.push(`${years}.`);

  // The title is trusted over the stored level: on live openings the stored
  // level often contradicts it (2 Dec 2026 comparison: Manager Purchasing and
  // Head of Operations stored "senior executive", a CMO "executive", a Head of
  // Finance "director"), and saying it pulled the search the wrong way. So the
  // level is said only when the title names none at all.
  const level = LEVELS[clean(o.seniorityLevel)];
  if (level && levelFromTitle(title) === null) parts.push(`Level: ${level[0]}.`);

  const industry = clean(o.clientIndustry);
  if (!NO_INDUSTRY.has(industry.toLowerCase())) parts.push(`Preferably from the ${industry} industry.`);

  // Short skill words only: the JD reader also writes whole sentences
  // ("operational leadership across multiple manufacturing sites"), which the
  // search reads as noise and the AI check as a hard bar (2 Dec 2026).
  const skills = distinct((o.requiredSkills ?? []).map(clean)).filter(shortSkill).slice(0, MAX_SKILLS);
  if (skills.length) parts.push(`Must have: ${skills.join(", ")}.`);

  const education = EDUCATION_WORDS[clean(o.educationLevel)];
  if (education) parts.push(`Should hold ${education}.`);

  const languages = distinct((o.languagesRequired ?? []).map(clean)).slice(0, 3);
  if (languages.length) parts.push(`Speaks ${languages.join(", ")}.`);

  const gender = clean(o.targetGender).toLowerCase();
  if (gender === "female" || gender === "male") parts.push(`${gender === "female" ? "Female" : "Male"} candidates only.`);

  return parts.join(" ");
}
