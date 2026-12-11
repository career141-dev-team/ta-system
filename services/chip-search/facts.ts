/**
 * Non-identifying candidate chip facts for AURA's list filters (8 Dec 2026).
 *
 * Returns only derived filter tags and ranks for a batch of candidate ids
 * (up to 200 per request) — never a name, date of birth, contact detail,
 * personKey or CV text.
 */
import { COMPANY_TYPES, EMPLOYERS } from "../../convex/lib/search/lists/companies";
import { COUNTRY_BY_CODE, PLACE_BY_ID, lineage } from "../../convex/lib/search/lists/places";
import { QUAL_BY_ID } from "../../convex/lib/search/lists/qualifications";
import { LANGUAGES } from "../../convex/lib/search/vocab";
import { genderFromBio, genderFromSchool } from "../../convex/lib/search/genderRules";
import { now } from "../../convex/lib/search/today";
import { placeFromText, placeIdOfCv } from "./table";

export const MAX_FACTS_IDS = 200;

export type ChipFacts = {
  gender: "female" | "male" | null;
  places: string[];
  hasSubCountryPlace: boolean;
  /** Where they live now, one value per level (9 Dec 2026), for exact Location filters and their offers. */
  where: { country: string | null; district: string | null; town: string | null };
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

const COMPANY_TYPE_LABEL = new Map<string, string>(COMPANY_TYPES.map((c) => [c.id, c.label]));

const TYPE_WORDS: [string, RegExp][] = [
  ["bank", /\b(bank|banking)\b/],
  ["insurance", /\b(insurance|assurance|insurers?|takaful|life plc|general plc)\b/],
  ["finance_company", /\b(leasing|finance plc|finance company|finance ltd|credit plc|capital plc|microfinance|lb finance|lolc|vallibel finance|people's leasing|citizens development|siyapatha)\b/],
  ["hotel", /\b(hotels?|resorts?|spa|hospitality|inn|villas?|cinnamon|jetwing|shangri|hilton|marriott|taj|heritance|aitken spence hotels|amaya|galadari|kingsbury|anantara|hyatt|movenpick)\b/],
  ["hospital", /\b(hospitals?|medical|healthcare|health care|nawaloka|asiri|durdans|lanka hospitals|hemas hospitals|clinic|laborator(y|ies)|channelling)\b/],
  ["apparel", /\b(garments?|apparel|clothing|textiles?|knit|knitting|fabrics?|brandix|mas holdings|mas intimates|mas active|hirdaramani|hela|teejay|bodyline|star garments|jay jay mills|ocean lanka)\b/],
  ["fmcg", /\b(unilever|nestle|nestl[eé]|cargills|ceylon biscuits|cbl|hemas consumer|maliban|elephant house|ceylon cold stores|coca[ -]?cola|pepsi|fonterra|munchee|prima|swadeshi|dilmah|keells food|lion brewery|distilleries|reckitt|p&g|procter|haleon|glaxo|bairaha|crysbro|fmcg)\b/],
  ["software", /\b(software|technolog(y|ies)|tech|digital|labs|virtusa|ifs|wso2|99x|sysco|it solutions|infotech|systems)\b/],
  ["logistics", /\b(logistics|freight|shipping|cargo|maritime|express|forwarding|container|transport)\b/],
  ["construction", /\b(construction|builders|contractors?|engineering|maga|access engineering|sierra|icc|tudawe|sanken)\b/],
  ["education", /\b(school|college|university|campus|academy|institute|education)\b/],
  ["telco", /\b(dialog|mobitel|slt|airtel|hutch|telecom)\b/],
  ["bpo", /\b(bpo|kpo|outsourcing|shared services?|global services|wns|hcl|teleperformance)\b/],
  ["retail", /\b(supermarkets?|retail|keells super|arpico|glomark|food city|spar)\b/],
];
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Whole-word matchers (11 Dec 2026): "mas" must not match "Hemas".
const EMP = EMPLOYERS.map((e) => ({
  words: [e.name, ...e.aliases]
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean)
    .map((w) => new RegExp(`(?:^|[^a-z0-9])${escRe(w)}(?:[^a-z0-9]|$)`)),
  types: e.types as string[],
}));

const LANG_PATTERNS = LANGUAGES.map((l) => ({
  name: l,
  re: new RegExp(`(?:^|[^a-z])${escRe(l)}(?:[^a-z]|$)`, "i"),
}));

/** Known spoken languages mentioned anywhere in the CV text (11 Dec 2026). */
function languagesFromText(cvText?: string | null): string[] {
  if (!cvText) return [];
  const out: string[] = [];
  for (const { name, re } of LANG_PATTERNS) {
    if (re.test(cvText)) out.push(name);
  }
  return out;
}

function empTypes(company: string | null | undefined): string[] {
  const c = (company ?? "").toLowerCase();
  if (!c) return [];
  const out = new Set<string>();
  for (const e of EMP) if (e.words.some((re) => re.test(c))) e.types.forEach((t) => out.add(t));
  for (const [t, re] of TYPE_WORDS) if (re.test(c)) out.add(t);
  return [...out];
}

function uniq(values: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const v = raw?.trim().replace(/\s+/g, " ");
    if (!v) continue;
    const k = v.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(v);
    }
  }
  return out;
}

const titleCase = (s: string) =>
  s
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ""))
    .join(" ");

const validLevel = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 8 ? Math.round(v) : null;

export function qualTag(id: string, status: unknown): string | null {
  const q = QUAL_BY_ID.get(id);
  if (!q) return null;
  if (status === "member" || status === "finalist") return `${q.label} (qualified)`;
  if (status === "part_qualified" || status === "studying") return `${q.label} (part qualified)`;
  return q.label;
}

/** Derived filter facts for one candidate's chip card. Never emits PII or raw DOB. */
export function factsOf(card: any, cvText?: string | null, atMs = now().getTime()): ChipFacts {
  const gRaw = typeof card?.gender === "string" ? card.gender.toLowerCase() : "";
  let gender: ChipFacts["gender"] =
    gRaw === "female" || gRaw === "f" ? "female" : gRaw === "male" || gRaw === "m" ? "male" : null;
  // Deterministic single-sex school / executive-bio pronouns fill missing gender and outrank name guesses (10 Dec 2026).
  if ((!gender || card?.genderFrom === "name") && typeof cvText === "string" && cvText) {
    const inferred = genderFromSchool(cvText) ?? genderFromBio(cvText);
    if (inferred) gender = inferred === "Female" ? "female" : "male";
  }

  const rawPlaces: string[] = [];
  let hasSubCountryPlace = false;
  const where: ChipFacts["where"] = { country: null, district: null, town: null };
  const bare = (name: string) => name.replace(/\s+(District|Province|Emirate|Region)$/i, "").trim();
  const normLkDistrict = (name: string) => (/^monaragala$/i.test(name) ? "Moneragala" : name);
  // The CV's own Location line wins when it puts the person in another district than the card (9 Dec 2026).
  const cardPlace = placeIdOfCv(typeof card?.place === "string" ? card.place : null, cvText);
  if (cardPlace) {
    for (const id of lineage(cardPlace)) {
      const p = PLACE_BY_ID.get(id);
      if (!p) continue;
      rawPlaces.push(p.name);
      // Town = the city itself; district = a Sri Lankan district, or abroad the first region above the city.
      if (p.kind === "city" && !where.town) where.town = p.name;
      else if (p.kind === "region" && !where.district && (p.country !== "LK" || id.startsWith("lk-d-"))) {
        where.district = p.country === "LK" ? normLkDistrict(bare(p.name)) : bare(p.name);
      }
      if (p.country && !where.country) where.country = COUNTRY_BY_CODE.get(p.country)?.name ?? null;
      if (p.kind !== "country" && p.kind !== "group") hasSubCountryPlace = true;
      if (p.kind === "region") {
        const stripped = p.name.replace(/\s+(District|Province|Emirate|Region)$/i, "").trim();
        if (stripped && stripped !== p.name) rawPlaces.push(stripped);
        if (/^monaragala\b/i.test(p.name)) rawPlaces.push("Moneragala", "Moneragala District");
      } else if (p.kind === "city" && id !== "lk-colombo" && id !== "ph-manila") {
        // Non-Composite cities store alternate spellings in aliases ("Kotte", "Ja Ela", "Moneragala", "Bangalore");
        // lk-colombo and ph-manila put distinct neighbourhoods in aliases, so those are not added to every city card.
        for (const alias of p.aliases ?? []) {
          if (alias.length >= 3) rawPlaces.push(titleCase(alias));
        }
      }
      if (p.country) {
        const cn = COUNTRY_BY_CODE.get(p.country)?.name;
        if (cn) rawPlaces.push(cn);
      }
    }
  }
  // 29% of cards built against the short place list resolved only "c-LK" or null;
  // recover town, district and province from the CV's Location/Address line just like table.ts.
  if (!hasSubCountryPlace && typeof cvText === "string" && cvText) {
    const rec = placeFromText(cvText);
    if (rec) {
      hasSubCountryPlace = true;
      const dist = rec.district ? normLkDistrict(rec.district) : null;
      Object.assign(where, { country: "Sri Lanka", district: dist, town: rec.precision === "town" ? rec.name ?? null : null });
      if (rec.precision === "town" && rec.name) rawPlaces.push(rec.name);
      if (dist) rawPlaces.push(dist, `${dist} District`);
      if (rec.province) {
        const stripped = rec.province.replace(/\s+Province$/i, "").trim();
        rawPlaces.push(rec.province, stripped);
      }
      rawPlaces.push("Sri Lanka");
    }
  } else if (
    where.country === "Sri Lanka" &&
    where.district &&
    (!where.town || where.town.toLowerCase() === where.district.toLowerCase()) &&
    typeof cvText === "string" &&
    cvText
  ) {
    // Recover smaller Sri Lankan towns outside the ~150-town world list (e.g. Wadduwa, Bandaragama)
    // and suburbs collapsed into generic "Colombo" (e.g. "Dehiwala, Colombo") when the district agrees.
    const rec = placeFromText(cvText);
    if (rec?.precision === "town" && rec.name && rec.district && normLkDistrict(rec.district).toLowerCase() === where.district.toLowerCase()) {
      where.town = rec.name;
      rawPlaces.push(rec.name);
    }
  }
  if (!rawPlaces.length && typeof card?.country === "string") {
    const cn = COUNTRY_BY_CODE.get(card.country.toUpperCase())?.name;
    if (cn) rawPlaces.push(cn);
    where.country = cn ?? null;
  }
  const places = uniq(rawPlaces);

  const jobs: any[] = Array.isArray(card?.jobs) ? card.jobs : [];
  const level = validLevel(card?.level) ?? validLevel(jobs[0]?.level);

  const dobMs = typeof card?.dob === "string" && /^\d{4}-\d{2}-\d{2}/.test(card.dob) ? Date.parse(card.dob) : Number.NaN;
  const rawAge = Number.isFinite(dobMs) ? Math.floor((atMs - dobMs) / (365.25 * 864e5)) : null;
  const age = rawAge != null && rawAge >= 14 && rawAge <= 90 ? rawAge : null;

  const years =
    typeof card?.years === "number" && Number.isFinite(card.years) && card.years >= 0
      ? Math.round(card.years * 10) / 10
      : null;

  const noticeDays =
    typeof card?.noticeDays === "number" && Number.isFinite(card.noticeDays) && card.noticeDays >= 0
      ? Math.round(card.noticeDays)
      : null;

  const nationality =
    typeof card?.nationality === "string"
      ? (COUNTRY_BY_CODE.get(card.nationality.toUpperCase())?.name ?? null)
      : null;

  const languages = uniq([
    ...(Array.isArray(card?.languages) ? card.languages : []),
    ...languagesFromText(cvText),
  ].map((l: unknown) => titleCase(String(l ?? ""))));
  const skills = uniq((Array.isArray(card?.skills) ? card.skills : []).map((s: unknown) => String(s ?? ""))).slice(0, 15);

  const quals = uniq(
    (Array.isArray(card?.quals) ? card.quals : []).map((q: any) =>
      typeof q === "string" ? qualTag(q, "holds") : q && typeof q.id === "string" ? qualTag(q.id, q.status) : null,
    ),
  );

  const typeIds = [
    ...(Array.isArray(card?.companyTypesNow) ? card.companyTypesNow : []),
    ...(Array.isArray(card?.companyTypesEver) ? card.companyTypesEver : []),
    ...jobs.flatMap((j) => [
      ...(Array.isArray(j?.companyTypes) ? j.companyTypes : []),
      ...empTypes(typeof j?.company === "string" ? j.company : null),
    ]),
  ];
  const companyTypes = uniq(typeIds.map((id) => COMPANY_TYPE_LABEL.get(String(id)) ?? null));

  const nonInternJobs = jobs.filter((j) => !j?.internship);
  const resCountry =
    (typeof card?.country === "string" && card.country) ||
    (cardPlace ? PLACE_BY_ID.get(cardPlace)?.country : null) ||
    null;
  // 11 Dec 2026: only count the home country as "worked in" when the latest non-intern job is current.
  const latestJob = nonInternJobs[0];
  const latestIsCurrent = Boolean(latestJob && (latestJob.current === true || !latestJob.to));
  const workedCodes = [
    ...(Array.isArray(card?.workedCountries) ? card.workedCountries : []),
    ...nonInternJobs.map((j) => (typeof j?.country === "string" ? j.country : null)),
    ...(latestIsCurrent && resCountry ? [resCountry] : []),
  ];
  const workedIn = uniq(workedCodes.map((c) => (c ? COUNTRY_BY_CODE.get(String(c).toUpperCase())?.name ?? null : null)));

  return {
    gender,
    places,
    where,
    hasSubCountryPlace,
    level,
    age,
    years,
    noticeDays,
    nationality,
    languages,
    skills,
    quals,
    companyTypes,
    workedIn,
  };
}

/** Validates a `/facts` request body and builds `{ ok, facts, missing }`. */
export async function answerFacts(
  body: unknown,
  lookup: (ids: string[]) => Promise<Map<string, { card: any; cvText?: string | null }>>,
): Promise<{ code: number; body: { ok: true; facts: Record<string, ChipFacts>; missing: string[] } | { ok: false; message: string } }> {
  const raw = (body as { ids?: unknown } | null)?.ids;
  if (!Array.isArray(raw)) return { code: 400, body: { ok: false, message: "An ids list is needed." } };
  const ids = [...new Set(raw.map((x) => (typeof x === "string" ? x.trim() : "")).filter((x) => x.length > 0 && x.length <= 80))];
  if (ids.length > MAX_FACTS_IDS) {
    return { code: 400, body: { ok: false, message: `At most ${MAX_FACTS_IDS} candidate ids at a time.` } };
  }
  if (!ids.length) return { code: 200, body: { ok: true, facts: {}, missing: [] } };
  const found = await lookup(ids);
  const facts: Record<string, ChipFacts> = {};
  const missing: string[] = [];
  for (const id of ids) {
    const hit = found.get(id);
    if (hit?.card) facts[id] = factsOf(hit.card, hit.cvText);
    else missing.push(id);
  }
  return { code: 200, body: { ok: true, facts, missing } };
}
