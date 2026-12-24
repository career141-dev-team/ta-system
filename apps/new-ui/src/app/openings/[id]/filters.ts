import type { Person } from "../../database/aura";
import { COUNTRIES, HOME } from "../createRules";

export type MenuOption = {
  value: string;
  label: string;
  hint?: string;
  dot?: string;
  pillLabel?: string;
};

// The TA System's list filters, shared by every candidate list in AURA
// (Database CVs, Database Search "See all", LinkedIn Job applicants, Scoops),
// reading each person's chip card when present and falling back cleanly when not.

export type ChipFacts = {
  gender: "female" | "male" | null;
  places: string[];
  hasSubCountryPlace: boolean;
  /** Where they live now, one value per level (9 Dec 2026). Missing from an older chip search. */
  where?: { country: string | null; district: string | null; town: string | null };
  level: number | null;
  age: number | null;
  years: number | null;
  noticeDays: number | null;
  nationality: string | null;
  languages: string[];
  skills: string[];
  quals: string[];
  companyTypes: string[];
  workedIn: string[];
};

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
 * Owner: "keep it the same for all the filters, don't reduce" - gender, qualifications,
 * location and one notice list on every screen. */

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

/** The chip search's 9-step level ladder (convex/lib/search/lists/levels.ts) + unknown. */
export const CHIP_LEVELS = [
  "Trainee / Intern",
  "Executive / Officer / Associate",
  "Senior Executive / Senior Officer",
  "Assistant Manager / Team Lead / Supervisor",
  "Manager",
  "Senior Manager",
  "Head / AGM / DGM / Associate Director",
  "GM / Director / VP",
  "C-suite / MD / CEO",
  "Level not known",
] as const;

/** Multi-select age bands + unknown (8 Dec 2026). Unknown ages stay out unless "Age not known" is ticked. */
export const AGE_BANDS = ["Under 25", "25 – 35", "36 – 45", "Over 45", "Age not known"] as const;

export function inAgeBand(age: number | null | undefined, band: string): boolean {
  if (band === "Age not known") return age == null || Number.isNaN(age);
  if (age == null || Number.isNaN(age)) return false;
  if (band === "Under 25") return age < 25;
  if (band === "25 – 35") return age >= 25 && age <= 35;
  if (band === "36 – 45" || band === "35 – 45") return age >= 36 && age <= 45;
  if (band === "Over 45") return age > 45;
  return false;
}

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
  // Nationality decides (9 Dec 2026, owner): an Indian living in Colombo is an expat, a Sri Lankan in Dubai is
  // local. Where they live only stands in when no nationality is on file, so nobody drops out silently.
  if (p.nationality) {
    const nat = nationalityOf(p.nationality);
    const here = nationalityOf(home);
    if (nat && here) return low(nat) === low(here);
  }
  const country = p.country ?? countryIn(p.city);
  if (country) return low(country) === low(home);
  return null;
};

/** Canonical degree groups for the Education picker (14 Dec 2026). */
export const DEGREE_GROUPS = [
  "PhD", "MBA", "M.Sc", "MA", "Master's (general)",
  "MBBS", "LLB", "B.Tech / B.E", "B.Sc", "BBA", "B.Com", "BA", "Bachelor's (general)",
  "Professional", "HND", "Diploma", "Foundation", "Certificate", "A/L", "O/L", "School", "Other",
] as const;

const DEGREE_RULES: [string, RegExp][] = [
  ["PhD", /\b(phd|dphil|dba|doctor of business administration|doctor of philosophy|doctorate|doctoral)\b/],
  ["MBA", /\b(mba|emba|executive mba|master of business administration)\b/],
  ["M.Sc", /\b(msc|m sc|master of science)\b|^ms$/],
  ["MA", /\bmaster of arts\b|^ma\b/],
  ["Master's (general)", /\b(masters?|master of|master in|meng|m eng|mcom|m com|mtech|m tech|mphil|m phil|llm|mca|mpa|med|pgdm|pgdba|post\s*graduate(?:\s+diploma)?|pgd)\b/],
  ["MBBS", /\b(mbbs|bds|doctor of medicine)\b/],
  ["LLB", /\b(llb|bachelor of laws|attorney at law)\b/],
  ["B.Tech / B.E", /\b(btech|b tech|bachelor of technology|bachelor of (?:[a-z]+\s+){0,3}engineering|beng|b eng|be)\b/],
  ["B.Sc", /\b(bsc|b sc|bachelor of science|bachelor of computer science)\b|^bs$/],
  ["BBA", /\b(bba|bbm|bachelor of business administration|bachelor of business management)\b/],
  ["B.Com", /\b(bcom|b com|bachelor of commerce)\b/],
  ["BA", /\b(bachelor of arts|ba)\b/],
  ["Bachelor's (general)", /\b(bachelors?|bit|bis|bca|bed|barch|bpharm|undergraduate|degree)\b/],
  ["Professional", /\b(ca|cima|acca|aca|fca|cfa|cpa|aat|cim|cipm|cqhrm|slim|pmp|chartered|icasl|cma|acma|cgma|fcma|fcca|pqhrm|icma|icai|cisa|cissp|associate member|passed finalist|professional qualification)\b/],
  ["HND", /\b(hnd|higher national diploma|hnc|ndt|hnba|hnde|hnda|hndit)\b/],
  ["Diploma", /\b(diploma|dip|nvq)\b/],
  ["Foundation", /\b(foundation)\b/],
  ["Certificate", /\b(certificate|cert)\b/],
  ["A/L", /\b(gce\s+advanc(?:ed|e)\s+level|gce\s+a\s+l|advanc(?:ed|e)\s+level|a\s+l|a\s+level)\b/],
  ["O/L", /\b(gce\s+ordinary\s+level|gce\s+o\s+l|ordinary\s+level|o\s+l|o\s+level)\b/],
  ["School", /\b(hsc|ssc|matric(?:ulation)?|10th|12th|high school|secondary education|intermediate)\b/],
];

/** Normalises any degree spelling into one canonical group (empty string -> ""). */
export function degreeGroup(text: string | null | undefined): string {
  const raw = (text ?? "").trim();
  if (!raw) return "";
  const exact = DEGREE_GROUPS.find((g) => low(g) === low(raw));
  if (exact) return exact;
  // Strip dots, brackets, "(hons)" / "honours", hyphens/slashes -> clean space-separated tokens.
  const clean = raw
    .toLowerCase()
    .replace(/\(\s*hons\.?\s*\)|\bhonours?\b|\bhons\b/g, " ")
    .replace(/\./g, "")
    .replace(/[()[\]{},–—:/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  for (const [group, re] of DEGREE_RULES) {
    if (re.test(clean)) return group;
  }
  return "Other";
}

const COLLEGE_ALIASES: [string, RegExp][] = [
  ["sliit", /\b(sliit|sri lanka institute of information technology)\b/],
  ["nsbm", /\b(nsbm|national school of business management)\b/],
  ["pim", /\b(pim|postgraduate institute of management)\b/],
  ["cipm", /\b(cipm|chartered institute of personnel management)\b/],
  ["kdu", /\b(kdu|kotelawala defence university)\b/],
  ["iit", /\b(iit|informatics institute of technology)\b/],
  ["nibm", /\b(nibm|national institute of business management)\b/],
  ["icbt", /\b(icbt|international college of business and technology)\b/],
  ["apiit", /\b(apiit|asia pacific institute of information technology)\b/],
  ["esoft", /\b(esoft|esoft metro campus)\b/],
  ["cinec", /\b(cinec|cinec campus)\b/],
  ["ousl", /\b(ousl|open university of sri lanka)\b/],
];

/** Stable key so different spellings of the same college collapse into one (14 Dec 2026). */
export function collegeKey(text: string | null | undefined): string {
  const raw = (text ?? "").trim();
  if (!raw) return "";
  const noBrackets = raw.replace(/\([^)]*\)|\[[^\]]*\]/g, " ");
  const clean = noBrackets
    .toLowerCase()
    .replace(/[,\s–—-]+sri\s+lanka\s*$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!clean) return "";
  for (const [key, re] of COLLEGE_ALIASES) {
    if (re.test(clean)) return key;
  }
  return clean;
}

/** Canonical industry groups for the Industries picker (14 Dec 2026). */
export const INDUSTRY_GROUPS = [
  "Banking & Finance", "Insurance", "Apparel & Textile", "Manufacturing", "FMCG",
  "Retail", "Hospitality", "Healthcare", "Pharma", "Logistics & Supply Chain",
  "Construction & Real Estate", "Telecom", "IT & Software", "BPO", "Education",
  "Automotive", "E-commerce", "Media & Marketing", "Energy", "Oil & Gas",
  "Agriculture", "Aviation", "Food & Beverage", "Government", "Consulting",
  "HR & Recruitment", "Sales & Customer Service", "Legal", "Mining",
  "Security & Defence", "Printing & Packaging", "Beauty & Cosmetics", "Other",
] as const;

const INDUSTRY_RULES: [string, RegExp][] = [
  ["Banking & Finance", /\b(bank(?:ing|s)?|financial services?|finance|bfsi|microfinance|leasing|fintech|investment|capital markets?|wealth management|accounting|audit(?:ing)?|tax(?:ation)?)\b/],
  ["Insurance", /\b(insurance|insurtech|underwriting|actuarial)\b/],
  ["Apparel & Textile", /\b(apparel|textiles?|garments?|clothing|fashion|knitwear|fabric|footwear)\b/],
  ["IT & Software", /\b(it|i\.t\.|information technology|software(?:\s+(?:engineering|development))?|saas|tech(?:nology)?|computer|cybersecurity|cloud|ai|data science)\b/],
  ["BPO", /\b(bpo|kpo|shared services?|outsourcing|call cent(?:re|er)|contact cent(?:re|er))\b/],
  ["Telecom", /\b(telecom(?:munications?)?|mobile network|isp)\b/],
  ["FMCG", /\b(fmcg|fast moving consumer goods?|consumer goods?|consumer packaged|tobacco)\b/],
  ["Food & Beverage", /\b(food|beverages?|f&b|dairy|confectionery|bakery|tea|coffee|brewery|spices)\b/],
  ["Retail", /\b(retail|supermarket|hypermarket|merchandising|wholesale|trading|distribution)\b/],
  ["E-commerce", /\b(e-?commerce|online retail|marketplace)\b/],
  ["Hospitality", /\b(hospitality|hotels?|resorts?|tourism|travel|leisure|restaurants?|catering)\b/],
  ["Healthcare", /\b(healthcare|health care|hospitals?|medical|clinical|diagnostics?|nursing|wellness)\b/],
  ["Pharma", /\b(pharma(?:ceuticals?)?|biotech|life sciences?|drugs?)\b/],
  ["Logistics & Supply Chain", /\b(logistics|supply chain|procurement|shipping|freight|maritime|courier|warehousing|transport(?:ation)?|cargo|3pl)\b/],
  ["Construction & Real Estate", /\b(construction|real estate|property|civil engineering|architecture|building materials?)\b/],
  ["Manufacturing", /\b(manufacturing|industrial|factory|production|plastics?|rubber|chemicals?|steel|cement|electronics)\b/],
  ["Education", /\b(education|university|school|academy|edtech|training|higher education)\b/],
  ["Automotive", /\b(automotive|automobile|vehicles?|motors?|tyres?|tires?)\b/],
  ["Media & Marketing", /\b(media|marketing|advertising|pr|public relations|broadcasting|publishing|events?|creative|digital marketing)\b/],
  ["Oil & Gas", /\b(oil|gas|petroleum|petrochemical|refinery)\b/],
  ["Energy", /\b(energy|power|renewable|solar|wind|utilities|electricity)\b/],
  ["Agriculture", /\b(agriculture|agri(?:business)?|plantation|farming|fisheries|aquaculture|livestock|forestry)\b/],
  ["Aviation", /\b(aviation|airlines?|aerospace|airport)\b/],
  ["Government", /\b(government|public sector|ministry|ngo|non-?profit|charity|united nations)\b/],
  ["Consulting", /\b(consulting|consultancy|advisory|management consulting|professional services?)\b/],
  ["HR & Recruitment", /\b(human resources?|hr|recruitment|staffing|talent acquisition)\b/],
  ["Sales & Customer Service", /\b(sales|customer service|customer support|client servicing|business development)\b/],
  ["Legal", /\b(legal|law firm|lawyers?|attorneys?|compliance|corporate secretarial)\b/],
  ["Mining", /\b(mining|minerals?|quarrying|gems?|jewellery|jewelry)\b/],
  ["Security & Defence", /\b(security|defence|defense|military|armed forces|surveillance)\b/],
  ["Printing & Packaging", /\b(printing|packaging|corrugated|offset)\b/],
  ["Beauty & Cosmetics", /\b(beauty|cosmetics?|skincare|personal care|salon|fragrance)\b/],
];

/** Splits long joined industry strings into their canonical groups (14 Dec 2026). */
export function industryGroups(text: string | null | undefined): string[] {
  const raw = (text ?? "").trim();
  if (!raw) return [];
  const exact = INDUSTRY_GROUPS.find((g) => low(g) === low(raw));
  if (exact) return [exact];
  const found = new Set<string>();
  const scan = (clean: string) => {
    for (const [group, re] of INDUSTRY_RULES) {
      if (re.test(clean)) found.add(group);
    }
    if (/\binfrastructure\b/.test(clean) && !/\b(it|i\.t\.|software|cloud|network|cyber)\b/.test(clean)) {
      found.add("Construction & Real Estate");
    }
  };
  const parts = raw.split(/[,;|/]+|\s+(?:&|and)\s+/i).map((s) => s.trim()).filter(Boolean);
  for (const part of parts) scan(part.toLowerCase());
  if (!found.size) scan(raw.toLowerCase());
  return found.size ? [...found] : ["Other"];
}

/** Primary canonical industry group for a string ("" if empty). */
export function industryGroup(text: string | null | undefined): string {
  return industryGroups(text)[0] ?? "";
}

/** Degree levels offered as fallback when a candidate has no chip card yet. */
const EDU_LEVELS: [string, RegExp][] = [
  ["Doctorate (PhD)", /\b(phd|dphil|dba|doctorate|doctoral)\b/],
  ["Master's degree", /\b(masters|master (of|in|degree)|m ?sc|mba|m ?eng|m ?com|m ?phil|m ?tech|llm|ma|med|mca|mpa)\b/],
  ["Bachelor's degree", /\b(bachelors?|b ?sc|b ?eng|b ?com|b ?tech|ba|bba|bbm|bit|bis|bca|bed|llb|mbbs|bds)\b/],
  ["Diploma", /\b(diploma|hnd|hnc|nvq)\b/],
  ["Professional qualification", /\b(ca|cima|acca|aca|cfa|cpa|aat|cim|cipm|slim|pmp|chartered)\b/],
];

/** "Any education", the levels, then the file's own values. */
export const withLevels = ([any, ...own]: MenuOption[]): MenuOption[] => [
  any,
  ...EDU_LEVELS.map(([l]) => ({ value: l, label: l })),
  ...own.filter((o) => !EDU_LEVELS.some(([l]) => low(l) === low(o.value))),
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

const STREET = /\b(road|rd|street|st|mawatha|mw|lane|ln|avenue|ave)\b/i;

/** A CV's location against a picked place: a district matches the district and every place in it,
 *  a town matches only that town (so "Pettah" does not bring in all of Colombo), a country matches
 *  the country on file or in the location text (and, for home, any district or town in it). */
export function placeMatches(location: string | null | undefined, place: string, country?: string | null): boolean {
  if (!place) return true;
  // A street is not a place ("Colombo Road, Kurunegala" lives in Kurunegala) and a bracket is not where they
  // live ("Kandy (willing to work in Colombo)"): 9 Dec 2026, Colombo searches let in people from other districts.
  const parts = (location ?? "").replace(/\([^)]*\)/g, " ").split(/[,/|]/).map((part) => part.trim()).filter((part) => part && !STREET.test(part));
  const text = parts.join(", ");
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

const samePlace = (a: string, b: string) =>
  low(a).replace(/^monaragala$/, "moneragala") === low(b).replace(/^monaragala$/, "moneragala");

/** Structured residence for one person: chip card first, then record fallback (9 Dec 2026). */
export function whereOfPerson(
  p: { city?: string | null; country?: string | null },
  chip?: ChipFacts,
): { country: string | null; district: string | null; town: string | null } {
  // A card that knows only the country still leaves the record's own words to say the town: the filter reads them
  // (chipPlaceMatches), so the menu must too (24 Dec 2026: "Nuwara Eliya 16" gave 24 people).
  if (chip?.where && (chip.where.district || chip.where.town)) return chip.where;
  const country = chip?.where?.country ?? chip?.places.find((pl) => isCountry(pl)) ?? p.country ?? countryIn(p.city) ?? null;
  const raw = (p.city ?? "").replace(/\([^)]*\)/g, " ").split(/[,/|]/).map((s) => s.trim()).filter((s) => s && !STREET.test(s));
  const dist = raw.map((part) => districtOf(part)).find(Boolean) ?? null;
  const first = raw[0] ?? null;
  const town = first && !isCountry(first) && (!dist || !samePlace(first, dist)) ? first : null;
  return { country, district: dist, town };
}

/** Chip-first country check for the separate Country filter (9 Dec 2026). */
export function chipCountryMatches(
  p: { city?: string | null; country?: string | null },
  chip: ChipFacts | undefined,
  country: string,
): boolean {
  if (!country) return true;
  if (chip?.where?.country) return low(chip.where.country) === low(country);
  if (chip?.places.length) return chip.places.some((pl) => low(pl) === low(country));
  return placeMatches(p.city, country, p.country);
}

/** Chip-first location check: matches any place in the card's lineage (town, district, province, country),
 *  also allowing a Colombo neighbourhood ("Bambalapitiya", "Pettah") named in `p.city` when its district
 *  agrees with the card, and falling back to `placeMatches` when no card or only a country was resolved. */
export function chipPlaceMatches(
  p: { city?: string | null; country?: string | null },
  chip: ChipFacts | undefined,
  place: string,
): boolean {
  if (!place) return true;
  // One value per level (9 Dec 2026): a picked country, district or town is that field, exactly, so a Colombo pick
  // cannot let in Gampaha. A Colombo neighbourhood ("Pettah") still matches by the CV's words inside that district.
  const w = chip?.where;
  if (w && (w.country || w.district || w.town)) {
    if (isCountry(place)) return w.country ? low(w.country) === low(place) || chip!.places.some((pl) => low(pl) === low(place)) : placeMatches(p.city, place, p.country);
    if (!w.district && !w.town) return placeMatches(p.city, place, p.country);
    if ([w.district, w.town].some((x) => !!x && samePlace(x, place))) return true;
    const dist = districtOf(place);
    return !!dist && !!w.district && samePlace(dist, w.district) && placeMatches(p.city, place, p.country);
  }
  if (chip?.places.length) {
    if (chip.places.some((pl) => low(pl) === low(place))) return true;
    if (!chip.hasSubCountryPlace && !isCountry(place)) {
      return placeMatches(p.city, place, p.country);
    }
    const isDist = DISTRICTS.some((d) => low(d) === low(place));
    if (!isCountry(place) && !isDist) {
      const dist = districtOf(place);
      if (dist && chip.places.some((pl) => low(pl) === low(dist))) {
        return placeMatches(p.city, place, p.country);
      }
    }
    return false;
  }
  return placeMatches(p.city, place, p.country);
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
    const level = EDU_LEVELS.find(([l]) => l === f.education)?.[1];
    if (t && !(level ? level.test(t.replace(/[.'’]/g, "")) : t.includes(low(f.education)))) return false;
  }
  if (f.location && p.location && !placeMatches(p.location, f.location)) return false;
  return true;
}

/* ---------- Shared Filters Panel state & pure keep() engine (8 Dec 2026) ---------- */

export const LISTS = [
  ["company", "Company"],
  ["past", "Past companies"],
  ["companyTypes", "Company type"],
  ["skills", "Skills"],
  ["schools", "Schools"],
  ["industries", "Industries"],
  ["titles", "Job titles"],
  ["qualifications", "Qualifications"],
  ["nationality", "Nationality"],
  ["workedIn", "Worked in"],
  ["languages", "Languages"],
] as const;

export type ListKey = (typeof LISTS)[number][0];

export const FITS = [
  { value: "any", label: "Any fit" },
  { value: "strong", label: "Strong fit (75+)" },
  { value: "worth", label: "Worth a look (60 – 74)" },
  { value: "loose", label: "Loose fit (under 60)" },
  { value: "unscored", label: "Not scored yet" },
] as const;
export type FitValue = (typeof FITS)[number]["value"];
export const fitBand = (score: number): Exclude<FitValue, "any"> =>
  score >= 75 ? "strong" : score >= 60 ? "worth" : score > 0 ? "loose" : "unscored";
export const fitLabel = (v: FitValue) => FITS.find((x) => x.value === v)?.label ?? v;

export type SortKey = "new" | "fit" | "years" | "notice";
export const SORTS: { value: SortKey; label: string }[] = [
  { value: "new", label: "Newest first" },
  { value: "fit", label: "Best fit first" },
  { value: "years", label: "Most experience first" },
  { value: "notice", label: "Shortest notice first" },
];

export type Filters = {
  fit: FitValue;
  /** A NOTICES band ("0-30" = a month at most); "" = any; not on file passes. */
  notice: string;
  gender: string;
  /** Legacy single-select education field, migrated into lists.qualifications on read. */
  education: string;
  /** Countries picked in the Country filter (9 Dec 2026); any one matches, ANDed with `where`. */
  countries: string[];
  /** Districts, cities or towns picked in District / City; any one matches. */
  where: string[];
  minYears: number | null;
  maxYears: number | null;
  lists: Record<ListKey, string[]>;
  sort: SortKey;
  /** Pending / ladder multi-select fields ("level", "age", plus hidden "english", "addons"). */
  pending: Record<string, string[]>;
};

const NO_LISTS = Object.fromEntries(LISTS.map(([k]) => [k, []])) as unknown as Record<ListKey, string[]>;
export const ANY: Filters = {
  fit: "any",
  notice: "",
  gender: "",
  education: "",
  countries: [],
  where: [],
  minYears: null,
  maxYears: null,
  lists: NO_LISTS,
  sort: "fit",
  pending: {},
};
/** LinkedIn Job and Scoops start in arrival order, which their lists already have. */
export const NEWEST: Filters = { ...ANY, sort: "new" };

/** Level and Age are live from chip cards; English level and Add-ons remain hidden until wired. */
export const SHOW_PENDING = new Set<string>(["level", "age"]);
export const PENDING: { key: string; label: string; options?: readonly string[]; group: 1 | 2 | 3 }[] = [
  { key: "level", label: "Level", group: 1, options: CHIP_LEVELS },
  { key: "english", label: "English level", group: 2, options: ["Basic", "Good", "Fluent", "Native"] },
  { key: "age", label: "Age", group: 2, options: AGE_BANDS },
  { key: "addons", label: "Add-ons and backups", group: 3, options: ["Add-ons only", "Backups only"] },
];

const LEVEL_SET = new Set<string>(CHIP_LEVELS);
const AGE_SET = new Set<string>(AGE_BANDS);

/** Restores saved panel filters while dropping outdated Figma level labels and migrating legacy keys. */
export function readFilters(text: string): Filters {
  try {
    const saved = (text ? JSON.parse(text) : {}) as Partial<Filters>;
    const rawLists = (saved.lists ?? {}) as Partial<Record<ListKey, unknown>>;
    const lists = { ...NEWEST.lists };
    for (const [k] of LISTS) {
      const v = rawLists[k];
      lists[k] = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
    }
    // Migrate legacy single-select education or pending.languages into their unified LISTS keys.
    if (typeof saved.education === "string" && saved.education.trim() && !lists.qualifications.includes(saved.education.trim())) {
      lists.qualifications = [...lists.qualifications, saved.education.trim()];
    }
    const savedPending = saved.pending && typeof saved.pending === "object" ? { ...saved.pending } : {};
    if (Array.isArray(savedPending.languages)) {
      for (const lang of savedPending.languages) {
        if (typeof lang === "string" && lang.trim() && !lists.languages.includes(lang.trim())) {
          lists.languages = [...lists.languages, lang.trim()];
        }
      }
      delete savedPending.languages;
    }
    if (Array.isArray(savedPending.level)) {
      savedPending.level = savedPending.level.filter((x) => typeof x === "string" && LEVEL_SET.has(x));
      if (!savedPending.level.length) delete savedPending.level;
    }
    if (Array.isArray(savedPending.age)) {
      savedPending.age = savedPending.age
        .map((x) => (x === "35 – 45" ? "36 – 45" : x))
        .filter((x) => typeof x === "string" && AGE_SET.has(x));
      if (!savedPending.age.length) delete savedPending.age;
    }
    // Map old saved qualifications and industries through the canonical helpers (14 Dec 2026).
    lists.qualifications = distinct(lists.qualifications.map((q) => degreeGroup(q)).filter(Boolean));
    lists.industries = distinct(lists.industries.flatMap((i) => industryGroups(i)).filter(Boolean));
    lists.nationality = lists.nationality.filter((w) => typeof w === "string" && !!w.trim());
    const rawCountries = Array.isArray(saved.countries) ? saved.countries.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
    const rawWhere = Array.isArray(saved.where) ? saved.where.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
    // Migrate any saved country entries out of `where` into `countries` (9 Dec 2026).
    const countries = distinct([...rawCountries, ...rawWhere.filter((w) => isCountry(w))]);
    const where = rawWhere.filter((w) => !isCountry(w));
    return { ...NEWEST, ...saved, education: "", countries, where, lists, pending: savedPending };
  } catch {
    return NEWEST;
  }
}

export const noticeLabel = (band: string) => NOTICES.find((o) => o.value === band)?.label ?? band;

/** How many filters are active; shown on the Filters button and sheet header. */
export const countOf = (d: Filters) =>
  (d.fit !== "any" ? 1 : 0) +
  (d.notice ? 1 : 0) +
  (d.gender ? 1 : 0) +
  (d.education ? 1 : 0) +
  ((d.countries?.length ?? 0) ? 1 : 0) +
  (d.where.length ? 1 : 0) +
  (d.minYears !== null || d.maxYears !== null ? 1 : 0) +
  LISTS.filter(([k]) => d.lists[k]?.length).length +
  (d.pending.level?.length ? 1 : 0) +
  (d.pending.age?.length ? 1 : 0);

/** Lookup key on the facts map: `candidateId` for application rows (LinkedIn Job, Scoops), else `id`. */
export const factIdOf = (p: Pick<Person, "id" | "candidateId">) => p.candidateId || p.id;

const langCase = (s: string) =>
  s
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ""))
    .join(" ");

/** The values one person has for a pick-by-tag filter, reading their chip card when present. */
export const valuesOf = (k: ListKey, p: Person, chip?: ChipFacts): string[] =>
  k === "company" ? (p.company ? [p.company] : [])
  : k === "past" ? (p.career ?? []).map((c) => c.company).filter((c) => !!c && c !== p.company)
  : k === "companyTypes" ? (chip?.companyTypes ?? [])
  : k === "skills" ? distinct([...(chip?.skills ?? []), ...p.tags])
  : k === "schools" ? (p.school ? [p.school] : [])
  : k === "industries" ? (p.industries ?? [])
  : k === "qualifications" ? distinct([...(chip?.quals ?? []), ...(p.quals ?? [])])
  // Nationality only - never where they live (9 Dec 2026), as the nationality word ("Sri Lankan").
  : k === "nationality" ? distinct([nationalityOf(chip?.nationality ?? p.nationality)])
  : k === "workedIn" ? (chip?.workedIn ?? [])
  : k === "languages" ? distinct([...(chip?.languages ?? []), ...(p.languages ?? [])].map(langCase))
  : [];

const EXACT_TAG_LISTS = new Set<ListKey>(["companyTypes", "qualifications", "workedIn", "languages"]);

/** Returns a predicate keeping candidates who match all active filters, reading chip facts first. */
export const keep = (
  f: Filters,
  home: string = HOME,
  facts?: ReadonlyMap<string, ChipFacts>,
) => (p: Person): boolean => {
  const chip = facts?.get(factIdOf(p));

  const rawDays = p.noticeDays ?? p.notice * 30;
  const noticeDays = Number.isNaN(rawDays) ? (chip?.noticeDays ?? Number.NaN) : rawDays;
  const years = p.years > 0 ? p.years : (chip?.years ?? p.years);
  // 11 Dec 2026: what the TA saved on the record wins over a card guess.
  const gender = p.gender ?? chip?.gender;

  const chipCountry = chip?.where?.country ?? chip?.places.find((pl) => isCountry(pl)) ?? null;
  const local = localOf(
    { country: p.country ?? chipCountry, nationality: chip?.nationality ?? p.nationality, city: p.city },
    home,
  );
  // Local and Expat keep someone nothing is known about (as before); a named nationality needs that nationality.
  const nat = nationalityOf(chip?.nationality ?? p.nationality);
  const nationalityOk =
    !f.lists.nationality.length ||
    f.lists.nationality.some((w) =>
      w === "Local" ? local !== false : w === "Expat" ? local !== true : !!nat && low(nat) === low(nationalityOf(w) ?? w),
    );

  const levelNum = chip?.level ?? p.level;
  const levelLabel =
    levelNum != null && levelNum >= 0 && levelNum < CHIP_LEVELS.length - 1
      ? CHIP_LEVELS[levelNum]
      : "Level not known";
  const levelOk = !f.pending.level?.length || f.pending.level.includes(levelLabel);
  const age = p.age ?? chip?.age;
  const ageOk = !f.pending.age?.length || f.pending.age.some((band) => inAgeBand(age, band));

  const text: Record<Exclude<ListKey, "companyTypes" | "qualifications" | "nationality" | "workedIn" | "languages">, string> = {
    company: p.company.toLowerCase(),
    past: valuesOf("past", p, chip).join(" ").toLowerCase(),
    skills: [p.title, ...p.tags, ...(chip?.skills ?? [])].join(" ").toLowerCase(),
    schools: valuesOf("schools", p, chip).join(" ").toLowerCase(),
    industries: valuesOf("industries", p, chip).join(" ").toLowerCase(),
    titles: p.title.toLowerCase(),
  };

  const listsOk = LISTS.every(([k]) => {
    const wanted = f.lists[k];
    if (k === "nationality" || !wanted?.length) return true;
    if (k === "qualifications") {
      const have = valuesOf(k, p, chip).map(low);
      if (wanted.some((w) => have.includes(low(w)))) return true;
      const degs = distinct([...(p.quals ?? []), ...(chip?.quals ?? [])].map((q) => degreeGroup(q)).filter(Boolean));
      const groupSet = new Set<string>(DEGREE_GROUPS);
      if (degs.length && wanted.some((w) => groupSet.has(w) && degs.includes(w))) return true;
      const hasEdu = Boolean(p.quals?.length || p.education);
      return hasEdu && wanted.some((w) =>
        factsMatch({ qualification: p.quals?.[0], education: p.education, certifications: p.quals?.slice(1) }, { education: w }),
      );
    }
    if (k === "schools") {
      const key = collegeKey(p.school);
      if (!key) return false;
      return wanted.some((w) => {
        const wk = collegeKey(w);
        return (!!wk && key === wk) || low(p.school).includes(low(w));
      });
    }
    if (k === "industries") {
      const groups = distinct((p.industries ?? []).flatMap((i) => industryGroups(i)));
      if (!groups.length) return false;
      return wanted.some((w) => {
        const wg = industryGroups(w);
        return wg.some((g) => groups.includes(g)) || text.industries.includes(low(w));
      });
    }
    if (EXACT_TAG_LISTS.has(k)) {
      const have = valuesOf(k, p, chip).map(low);
      return wanted.some((w) => have.includes(low(w)));
    }
    const hay = text[k as keyof typeof text];
    return wanted.some((w) => hay.includes(low(w)));
  });

  return (
    (f.fit === "any" || fitBand(p.score) === f.fit) &&
    inBand(noticeDays, f.notice) &&
    factsMatch({ gender, qualification: p.quals?.[0], education: p.education, certifications: p.quals?.slice(1) }, { gender: f.gender, education: f.education }) &&
    (!f.countries?.length || f.countries.some((c) => chipCountryMatches(p, chip, c))) &&
    (!f.where.length || f.where.some((w) => chipPlaceMatches(p, chip, w))) &&
    (f.minYears === null || years >= f.minYears) &&
    (f.maxYears === null || years <= f.maxYears) &&
    levelOk &&
    ageOk &&
    nationalityOk &&
    listsOk
  );
};

/** The chosen sort. Not on file (NaN) goes last for both numeric sorts; "new" keeps the list's own order. */
export const bySort = (sort: Filters["sort"], facts?: ReadonlyMap<string, ChipFacts>) => (a: Person, b: Person) => {
  if (sort === "new") return 0;
  if (sort === "years") {
    const ya = a.years > 0 ? a.years : (facts?.get(factIdOf(a))?.years ?? 0);
    const yb = b.years > 0 ? b.years : (facts?.get(factIdOf(b))?.years ?? 0);
    return yb - ya;
  }
  if (sort === "notice") {
    const days = (p: Person) => {
      const raw = p.noticeDays ?? p.notice * 30;
      const d = Number.isNaN(raw) ? (facts?.get(factIdOf(p))?.noticeDays ?? Number.NaN) : raw;
      return Number.isNaN(d) ? 1e9 : d;
    };
    return days(a) - days(b);
  }
  return b.score - a.score;
};

export type FilterChip = { label: string; clear: () => void };
/** One chip per filter that is on. Each clears with a functional update, so "Clear the filters" can run them all. */
export function chipsOf(f: Filters, setF: (u: (x: Filters) => Filters) => void): FilterChip[] {
  const years =
    f.minYears !== null && f.maxYears !== null
      ? `${f.minYears}–${f.maxYears} years`
      : f.minYears !== null
        ? `${f.minYears}+ years`
        : `Up to ${f.maxYears} years`;
  return [
    f.fit !== "any" && { label: `Fit: ${fitLabel(f.fit)}`, clear: () => setF((x) => ({ ...x, fit: "any" })) },
    !!f.notice && { label: `Notice: ${noticeLabel(f.notice)}`, clear: () => setF((x) => ({ ...x, notice: "" })) },
    !!f.gender && { label: f.gender, clear: () => setF((x) => ({ ...x, gender: "" })) },
    !!f.education && { label: `Education: ${f.education}`, clear: () => setF((x) => ({ ...x, education: "" })) },
    ...(f.countries ?? []).map((c) => ({ label: `Country: ${c}`, clear: () => setF((x) => ({ ...x, countries: (x.countries ?? []).filter((v) => v !== c) })) })),
    ...f.where.map((w) => ({ label: w, clear: () => setF((x) => ({ ...x, where: x.where.filter((v) => v !== w) })) })),
    (f.minYears !== null || f.maxYears !== null) && { label: years, clear: () => setF((x) => ({ ...x, minYears: null, maxYears: null })) },
    ...(f.pending.level ?? []).map((w) => ({
      label: `Level: ${w}`,
      clear: () => setF((x) => ({ ...x, pending: { ...x.pending, level: (x.pending.level ?? []).filter((v) => v !== w) } })),
    })),
    ...(f.pending.age ?? []).map((w) => ({
      label: `Age: ${w}`,
      clear: () => setF((x) => ({ ...x, pending: { ...x.pending, age: (x.pending.age ?? []).filter((v) => v !== w) } })),
    })),
    ...LISTS.flatMap(([k, name]) =>
      (f.lists[k] ?? []).map((w) => ({
        label: `${name}: ${w}`,
        clear: () => setF((x) => ({ ...x, lists: { ...x.lists, [k]: (x.lists[k] ?? []).filter((v) => v !== w) } })),
      })),
    ),
  ].filter(Boolean) as FilterChip[];
}
