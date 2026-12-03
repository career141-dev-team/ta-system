// convex/lib/refereeCheck.ts
//
// Is this "referee" a person? (30 Sep)
//
// The CV reading sometimes returns the candidate's own duty bullets as
// referees — "Monitored and maintained CCTV and intruder alarm systems across
// all facilities.", "Established and enforced Standard Operating Procedures
// (SOPs) for:" — and the Reference tab listed seven of them. A referee is a
// person: a name that reads like one, and at least one way to know who they
// are (a phone, an email, a company or a job title). Pure, so it is tested.

/** Words a duty line starts with, and a name never does. */
const DUTY_VERBS = new Set([
  "took", "delivered", "established", "screened", "monitored", "handled", "managed", "led", "developed",
  "conducted", "coordinated", "supervised", "maintained", "implemented", "responsible", "ensured", "prepared",
  "planned", "organized", "organised", "controlled", "assisted", "performed", "provided", "oversaw",
  "trained", "reported", "reviewed", "created", "designed", "achieved", "worked", "participated", "served",
  "carried", "executed", "improved", "reduced", "increased", "built", "set", "introduced", "liaised",
]);

const NON_PERSON_NAMES = new Set([
  "colombo", "sri lanka", "kandy", "galle", "jaffna", "negombo", "matara", "kurunegala", "gampaha",
  "singapore", "dubai", "london", "uk", "usa", "uae", "india", "australia", "canada", "maldives",
  "summary", "profile", "objective", "references", "referees", "initiatives", "declaration",
  "projects", "education", "experience", "skills", "contact", "address", "activities",
  "website", "portfolio", "github", "linkedin", "email", "phone", "mobile", "curriculum vitae",
]);

/**
 * The name as the CV gave it, without its list number or a note after it (2 Dec 2026:
 * "01. Mr. Gihan Fernando", "Mr. S. Weeraratne (Retd)" were thrown away whole,
 * because a name may not hold digits or brackets).
 */
export function cleanRefereeName(raw: string | null | undefined): string {
  return (raw ?? "")
    .trim()
    .replace(/^(\(?\d{1,2}[.)]|\d{1,2}\s*-)\s*/, "")
    .replace(/\s*\([^()]{1,30}\)\s*$/, "")
    .trim();
}

/**
 * What the CV reader sends the model (2 Dec 2026). It used to send the first
 * 16,000 characters only, and referees sit at the end of a CV: a long CV's were
 * never read. Now a long CV sends its start and its last 4,000 characters.
 */
export function cvTextForModel(rawText: string, head = 16_000, tail = 4_000): string {
  if (rawText.length <= head + tail) return rawText;
  const start = rawText.slice(0, head).replace(/\s+\S*$/, "");
  const end = rawText.slice(-tail).replace(/^\S*\s+/, "");
  return `${start}\n\n[... middle of the CV left out ...]\n\n${end}`;
}

/**
 * Does this CV text have a referee section with people in it (2 Dec 2026)? A heading
 * line ("REFEREES", "Non-related referees", "References:") that is not followed by
 * "available on request". The same test as the read-only check that found 2,083
 * people with a section and nothing saved. It may say yes to a few headings that are
 * not referees; the reader then finds nobody and nothing is saved.
 */
export function hasRefereeSection(text: string): boolean {
  const heading =
    /^[\s\W]*(non[\s-]*related\s+)?(referees?|references?|professional\s+references?|reference\s+details)\b[\s:.\-]*$/im.exec(text) ??
    /\b(referees?|references)\s*[:\-]/i.exec(text);
  if (!heading) return false;
  const after = text.slice(heading.index + heading[0].length, heading.index + heading[0].length + 200);
  return !/(available|furnished|provided)\s+(up)?on\s+request/i.test(after);
}

export function looksLikePersonName(raw: string | null | undefined): boolean {
  const name = cleanRefereeName(raw);
  if (name.length < 3 || name.length > 60) return false;
  // Sentence punctuation, brackets or digits: a line of text, not a name.
  if (/[:;()\[\]{}!?]|\d/.test(name)) return false;
  // A full stop after a whole word ends a sentence; initials ("K. A. Perera") and titles ("Dr.") are fine.
  if (/[a-z]{3,}\.$/i.test(name) && !/^(mrs?|ms|dr|prof|rev|capt|col|maj|gen|lt|eng)\.?$/i.test(name.split(/\s+/).pop()!.replace(/\.$/, ""))) {
    return false;
  }
  const clean = name.toLowerCase().replace(/[^a-z\s]/g, "").trim();
  if (NON_PERSON_NAMES.has(clean)) return false;
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length > 7) return false;
  const first = words[0].replace(/[^a-z]/gi, "").toLowerCase();
  if (DUTY_VERBS.has(first)) return false;
  return true;
}

export function isPlausibleReferee(r: {
  name?: string | null;
  contactNo?: string | null;
  email?: string | null;
  company?: string | null;
  designation?: string | null;
}): boolean {
  if (!looksLikePersonName(r.name)) return false;
  return [r.contactNo, r.email, r.company, r.designation].some((v) => !!(v ?? "").trim());
}
