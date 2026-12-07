import type { MenuOption } from "./PillMenu";
import { COUNTRIES, HOME } from "../createRules";

// The TA System's list filters, shared by every candidate list in an opening
// (Scoops, LinkedIn Job applicants), so the same words filter the same way.

export const EXPERIENCE: MenuOption[] = [
  { value: "", label: "Any experience" },
  { value: "0-2", label: "0 to 2 years" },
  { value: "3-5", label: "3 to 5 years" },
  { value: "6-9", label: "6 to 9 years" },
  { value: "10-99", label: "10 years or more" },
];

/** A "lo-hi" range from the menus above; empty means any. */
export const inRange = (n: number, r: string) => {
  if (!r) return true;
  const [lo, hi] = r.split("-").map(Number);
  return n >= lo && n <= hi;
};

/** The filter pill's look (search box and the menus), on the design tokens. */
export const FIELD_PILL =
  "flex h-[max(2.6rem,34px)] items-center gap-2 whitespace-nowrap rounded-full border border-border bg-surface px-[max(1.1rem,12px)] text-small";

/* ---------- One filter set for every candidate list (meeting 26 Nov 2026) ----------
 * Owner: "keep it the same for all the filters, don't reduce" - gender, education,
 * location and one notice list on every screen. Nothing on file always passes: most
 * records hold no gender or notice, and a filter that drops them empties the list
 * without saying why (the search fault fixed 25 Nov). */

export const GENDERS: MenuOption[] = [
  { value: "", label: "Any gender" },
  { value: "Female", label: "Female", hint: "and anyone with no gender on file" },
  { value: "Male", label: "Male", hint: "and anyone with no gender on file" },
];

/** The owner's notice list (meeting 26 Nov): at most this many days; unknown passes. */
export const NOTICES: MenuOption[] = [
  { value: "", label: "Any notice" },
  { value: "0-0", label: "Can start now" },
  { value: "0-7", label: "1 week" },
  { value: "0-14", label: "2 weeks" },
  { value: "0-30", label: "1 month" },
  { value: "0-60", label: "2 months" },
  { value: "0-90", label: "3 months" },
];

/** A "lo-hi" band; empty = any; nothing on file passes. */
export const inBand = (v: number | null | undefined, band: string) => {
  if (!band) return true;
  if (v == null || Number.isNaN(v)) return true;
  const [lo, hi] = band.split("-").map(Number);
  return v >= lo && v <= hi;
};

/** Each value once, however a CV spelled its case or spaces, sorted. */
export const distinct = (values: (string | null | undefined)[]) => {
  const seen = new Map<string, string>();
  for (const v of values) {
    const t = v?.trim().replace(/\s+/g, " ");
    if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
};

/** A pick list built from the rows: "Any …" first, then each value once. */
export const choicesOf = (any: string, values: (string | null | undefined)[]): MenuOption[] => [
  { value: "", label: any },
  ...distinct(values).map((v) => ({ value: v, label: v })),
];

type Facts = { gender?: string | null; qualification?: string | null; education?: string | null; certifications?: string[] | null; location?: string | null };

/** Everything that says what a person studied or holds: degree, school, certificates ("NDT"). */
export const educationText = (p: Facts) => [p.qualification, p.education, ...(p.certifications ?? [])].filter(Boolean).join(" · ");

const low = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** A country the Location box can pick, as well as a district or town. Home first. */
export const isCountry = (v: string) => COUNTRIES.some((c) => low(c) === low(v));
export const countryChoices = (q: string) => COUNTRIES.filter((c) => low(c).includes(low(q)));

/** The nationalities offered in the picker, whatever the current results hold, so a TA always has a choice.
 *  One word per country: "Sri Lanka" and "Sri Lankan" are the same nationality, never two tags. */
export const NATIONALITIES = [
  "Sri Lankan", "British", "Indian", "Pakistani", "Bangladeshi", "Nepali", "Maldivian",
  "Emirati", "Qatari", "Saudi", "Kuwaiti", "Omani", "Bahraini", "Jordanian", "Lebanese", "Egyptian",
  "Irish", "American", "Canadian", "Australian", "New Zealander", "Singaporean", "Malaysian",
  "Filipino", "Thai", "Indonesian", "Vietnamese", "Chinese", "Japanese", "German", "French",
  "Dutch", "Italian", "Cypriot", "South African", "Kenyan", "Nigerian", "Seychellois",
];
/** Country names as the record or the CV writes them, mapped to the one word above. */
const COUNTRY_NATIONALITY: Record<string, string> = Object.fromEntries([
  ["Sri Lanka", "Sri Lankan"], ["Ceylon", "Sri Lankan"], ["India", "Indian"], ["Pakistan", "Pakistani"],
  ["Bangladesh", "Bangladeshi"], ["Nepal", "Nepali"], ["Maldives", "Maldivian"],
  ["United Arab Emirates", "Emirati"], ["UAE", "Emirati"], ["Qatar", "Qatari"], ["Saudi Arabia", "Saudi"],
  ["Kuwait", "Kuwaiti"], ["Oman", "Omani"], ["Bahrain", "Bahraini"], ["Jordan", "Jordanian"],
  ["Lebanon", "Lebanese"], ["Egypt", "Egyptian"], ["United Kingdom", "British"], ["UK", "British"],
  ["Ireland", "Irish"], ["United States", "American"], ["USA", "American"], ["Canada", "Canadian"],
  ["Australia", "Australian"], ["New Zealand", "New Zealander"], ["Singapore", "Singaporean"],
  ["Malaysia", "Malaysian"], ["Philippines", "Filipino"], ["Thailand", "Thai"], ["Indonesia", "Indonesian"],
  ["Vietnam", "Vietnamese"], ["China", "Chinese"], ["Japan", "Japanese"], ["Germany", "German"],
  ["France", "French"], ["Netherlands", "Dutch"], ["Italy", "Italian"], ["Cyprus", "Cypriot"],
  ["South Africa", "South African"], ["Kenya", "Kenyan"], ["Nigeria", "Nigerian"], ["Seychelles", "Seychellois"],
].map(([country, nationality]) => [low(country), nationality]));

/** One spelling for a nationality: a country becomes its demonym, a demonym becomes our casing,
 *  and anything else on a record is kept as it was written. */
export const nationalityOf = (v: string | null | undefined): string | undefined => {
  const t = v?.trim().replace(/\s+/g, " ");
  if (!t) return undefined;
  return COUNTRY_NATIONALITY[low(t)] ?? NATIONALITIES.find((n) => low(n) === low(t)) ?? t;
};

/** Local / Expat for one person against the job's country. null = nothing on file to tell. */
export const localOf = (p: { country?: string | null; nationality?: string | null; city?: string | null }, home: string): boolean | null => {
  const country = p.country ?? countryIn(p.city);
  if (country) return low(country) === low(home);
  if (p.nationality) {
    const nat = nationalityOf(p.nationality);
    const here = nationalityOf(home);
    if (nat && here) return low(nat) === low(here);
  }
  return null;
};

/** Levels offered on every list, each with the ways a CV writes it (matched in lower
 *  case with dots and apostrophes taken out, so "B.Sc" and "Master's" read). */
const LEVELS: [string, RegExp][] = [
  ["Doctorate (PhD)", /\b(phd|dphil|dba|doctorate|doctoral)\b/],
  ["Master's degree", /\b(masters|master (of|in|degree)|m ?sc|mba|m ?eng|m ?com|m ?phil|m ?tech|llm|ma|med|mca|mpa)\b/],
  ["Bachelor's degree", /\b(bachelors?|b ?sc|b ?eng|b ?com|b ?tech|ba|bba|bbm|bit|bis|bca|bed|llb|mbbs|bds)\b/],
  ["Diploma", /\b(diploma|hnd|hnc|nvq)\b/],
  ["Professional qualification", /\b(ca|cima|acca|aca|cfa|cpa|aat|cim|cipm|slim|pmp|chartered)\b/],
];

/** "Any education", the levels, then the file's own values. */
export const withLevels = ([any, ...own]: MenuOption[]): MenuOption[] => [
  any,
  ...LEVELS.map(([l]) => ({ value: l, label: l })),
  ...own.filter((o) => !LEVELS.some(([l]) => low(l) === low(o.value))),
];

/** The education values a list can offer (the levels, then degrees and certificates on these rows). */
export const educationChoices = (rows: Facts[]) => withLevels(choicesOf("Any education", rows.flatMap((p) => [p.qualification, ...(p.certifications ?? [])])));

export const DISTRICTS = ["Ampara", "Anuradhapura", "Badulla", "Batticaloa", "Colombo", "Galle", "Gampaha", "Hambantota", "Jaffna", "Kalutara", "Kandy", "Kegalle", "Kilinochchi", "Kurunegala", "Mannar", "Matale", "Matara", "Moneragala", "Mullaitivu", "Nuwara Eliya", "Polonnaruwa", "Puttalam", "Ratnapura", "Trincomalee", "Vavuniya"];

/** Towns and areas CVs name, under their district (2 Dec 2026). Not complete: a town not listed
 *  still matches by its own name, and a district matches any CV that names it or one of these. */
export const TOWNS: Record<string, string[]> = {
  Colombo: ["Pettah", "Fort", "Kollupitiya", "Bambalapitiya", "Wellawatte", "Dehiwala", "Mount Lavinia", "Nugegoda", "Maharagama", "Kotte", "Battaramulla", "Rajagiriya", "Borella", "Narahenpita", "Moratuwa", "Homagama", "Kaduwela", "Piliyandala", "Boralesgamuwa", "Kesbewa", "Athurugiriya", "Malabe"],
  Gampaha: ["Negombo", "Wattala", "Ja-Ela", "Kelaniya", "Kadawatha", "Ragama", "Minuwangoda", "Katunayake", "Nittambuwa", "Veyangoda", "Ja Ela", "Kiribathgoda"],
  Kalutara: ["Panadura", "Horana", "Beruwala", "Aluthgama", "Bandaragama", "Wadduwa"],
  Kandy: ["Peradeniya", "Katugastota", "Gampola", "Kundasale", "Pilimatalawa", "Nawalapitiya"],
  Galle: ["Hikkaduwa", "Ambalangoda", "Unawatuna", "Karapitiya"],
  Matara: ["Weligama", "Dikwella", "Akuressa"],
  Kurunegala: ["Kuliyapitiya", "Narammala", "Wariyapola"],
  Ratnapura: ["Balangoda", "Embilipitiya", "Eheliyagoda"],
  Kegalle: ["Mawanella", "Warakapola"],
  "Nuwara Eliya": ["Hatton", "Talawakele"],
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every place of Sri Lanka by district (the New opening list, lib/places), once it has loaded;
 *  until then the short TOWNS list above stands in. Keys are lower-case district names. */
let allTowns: Map<string, Set<string>> | null = null;
let allFrom: unknown = null;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export function useAllPlaces(places: { name: string; alts: string[]; district: string }[] | undefined) {
  if (!places || places === allFrom) return; // idempotent, so safe to call on every render
  allFrom = places;
  allTowns = new Map();
  for (const p of places) {
    const set = allTowns.get(low(p.district)) ?? new Set<string>();
    for (const n of [p.name, ...p.alts]) set.add(squash(n));
    allTowns.set(low(p.district), set);
  }
}
const inDistrict = (d: string, name: string) => (allTowns?.get(low(d))?.has(squash(name)) ?? false) || (TOWNS[d] ?? []).some((t) => low(t) === low(name));

/** The district a place belongs to ("Colombo" -> itself, "Pettah" -> "Colombo"); "" if it is neither. */
export const districtOf = (place: string) => DISTRICTS.find((d) => low(d) === low(place)) ?? DISTRICTS.find((d) => inDistrict(d, place)) ?? "";

/** The country a CV's location says, or home when it only names a district or town here. */
export const countryIn = (location: string | null | undefined): string | undefined => {
  const text = location ?? "";
  const named = COUNTRIES.find((c) => new RegExp(`\\b${esc(c)}\\b`, "i").test(text));
  if (named) return named;
  const parts = text.split(/[,/|]/).map((part) => part.trim()).filter(Boolean);
  return DISTRICTS.some((d) => parts.some((part) => low(part) === low(d) || inDistrict(d, part))) ? HOME : undefined;
};

/** A CV's location against a picked place: a district matches the district and every place in it,
 *  a town matches only that town (so "Pettah" does not bring in all of Colombo), a country matches
 *  the country on file or in the location text (and, for home, any district or town in it). */
export function placeMatches(location: string | null | undefined, place: string, country?: string | null): boolean {
  if (!place) return true;
  const text = location ?? "";
  const parts = text.split(/[,/|]/).map((part) => part.trim()).filter(Boolean);
  const word = (v: string) => new RegExp(`\\b${esc(v)}\\b`, "i").test(text);
  if (isCountry(place)) {
    if (low(country) === low(place) || word(place)) return true;
    // "Colombo" on its own still means Sri Lanka; another country needs its name on file.
    return low(place) === low(HOME) && DISTRICTS.some((d) => parts.some((part) => low(part) === low(d) || inDistrict(d, part)));
  }
  const d = DISTRICTS.find((x) => low(x) === low(place));
  if (!d) return word(place) || low(country) === low(place);
  if (word(d)) return true;
  // "Nugegoda, Sri Lanka": each comma-separated part is looked up in the district's places.
  return parts.some((part) => inDistrict(d, part));
}

/** "Any location", Sri Lanka's districts (so the list is never empty), then the rows' other places. */
export const locationChoices = (values: (string | null | undefined)[]): MenuOption[] => [
  { value: "", label: "Any location" },
  ...DISTRICTS.map((d) => ({ value: d, label: d })),
  ...distinct(values).filter((v) => !DISTRICTS.some((d) => low(d) === low(v))).map((v) => ({ value: v, label: v })),
];

/** A link from a CV is only followed when it really is LinkedIn's. */
export const profileUrl = (link?: string) => {
  const t = link?.trim();
  if (!t) return undefined;
  const url = /^https?:\/\//i.test(t) ? t : "https://" + t;
  return /^https?:\/\/([a-z]{2,3}\.)?linkedin\.com\//i.test(url) ? url : undefined;
};

/** Gender, education and location for one row, by the one rule. */
export function factsMatch(p: Facts, f: { gender?: string; education?: string; location?: string }): boolean {
  if (f.gender && p.gender && low(p.gender) !== low(f.gender)) return false;
  if (f.education) {
    const t = low(educationText(p));
    const level = LEVELS.find(([l]) => l === f.education)?.[1];
    if (t && !(level ? level.test(t.replace(/[.'’]/g, "")) : t.includes(low(f.education)))) return false;
  }
  if (f.location && p.location && !low(p.location).includes(low(f.location))) return false;
  return true;
}
