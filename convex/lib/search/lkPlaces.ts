/**
 * Every place in Sri Lanka for the backend: the shared logic
 * (lkPlacesCore.ts) over the built-in data (lists/lkPlacesData.ts). See the
 * core for what each function promises.
 *
 * Imported only by the modules that need a map position (candidate places,
 * reverse match), never by shared code: the data is ~600 KB.
 */
import { LK_DISTRICTS, LK_DISTRICT_PROVINCE, LK_PLACE_ROWS } from "./lists/lkPlacesData";
import { editDistance, normPlace, placeIndex, type LkPlace, type PlaceIndex, type Resolved } from "./lkPlacesCore";
import { countryOf, resolvePlace as resolveWorld } from "./lists/places";

export { km } from "./lkPlacesCore";
export type { LkPlace, Resolved };

// Hand fixes to the GeoNames rows (4 Dec 2026): its only Kiribathgoda sits in
// Colombo District, south of the city, so the well-known town on the Kandy road
// (Kelaniya, Gampaha District) read as Colombo and a "Gampaha" search missed it.
const FIXES: [string, string][] = [
  ["Kiribathgoda||6.7998|79.8843|4|0", "Kiribathgoda||6.9781|79.9283|6|1"],
];
const rows = () => FIXES.reduce((r, [from, to]) => r.replace(from, to), LK_PLACE_ROWS);

let index: PlaceIndex | null = null;
const places = () => (index ??= placeIndex({ districts: LK_DISTRICTS, provinces: LK_DISTRICT_PROVINCE, rows: rows() }));

export const allPlaces = () => places().all;
export const searchPlaces = (typed: string, limit?: number) => places().searchPlaces(typed, limit);
export const resolvePlace = (text: string) => places().resolvePlace(text);
export const defaultRadiusKm = (p: LkPlace) => places().defaultRadiusKm(p);
export const placesWithin = (center: { lat: number; lng: number }, radiusKm: number, mainOnly?: boolean) => places().placesWithin(center, radiusKm, mainOnly);

/**
 * Where a person is, read from free text ("No 5, Temple Rd, Nugegoda",
 * "Kandy, Sri Lanka", "Colombo 03", "Dubai, UAE") - 30 Nov 2026, so reverse
 * match can rank by distance. Code only, no AI, and it never guesses between
 * two real places: an unclear name stays at district level or "none".
 *  - town:     a place on the map (lat/lng).
 *  - district: only the district is known (lat/lng = its seat).
 *  - province / country: only that much is known (no position).
 *  - abroad:   outside Sri Lanka (country code).
 *  - none:     nothing readable - treated as "not on file", never as far away.
 */
export type CandidatePlace = {
  precision: "town" | "district" | "province" | "country" | "abroad" | "none";
  lat?: number;
  lng?: number;
  name?: string;
  district?: string;
  province?: string;
  /** ISO code: "LK", "AE"... */
  country?: string;
};

const ROAD = /\b(road|rd|street|st|mawatha|mw|lane|ln|avenue|ave|place|pl|cross|junction|jn|estate|building|bldg|floor|apartment|apt|flat|house|garden|gardens|terrace|drive|watta)\b/;
const PROVINCES = ["western", "central", "southern", "northern", "eastern", "north western", "north central", "uva", "sabaragamuwa"];

/** A part of the text cleaned to the words that can name a place. */
function cleanPart(p: string): string {
  return normPlace(p)
    .replace(/^(no|number)\s*[\d/a-z-]*\s+/, "") // "No 12/A"
    .replace(/^\d+[\d/a-z-]*\s+/, "") // "45/2 Temple"
    .replace(/^col\s+0?(\d{1,2})$/, "colombo $1") // "Col-04" (place backfill dry run, 30 Nov 2026)
    .replace(/\b\d{3,}\b/g, "") // postal codes, any country ("Dhaka -1212", "Delhi-110006")
    .replace(/\b(district|city|town|province|division|ds|gn)\b/g, "")
    .replace(/\s+/g, " ")
    .replace(/(.)\s(sri lanka|srilanka)\s*$/, "$1") // "Boralesgamuwa 10290 Sri Lanka"
    .trim()
    .replace(/^[a-z ]+$/, (w) => SPELLINGS[w] ?? w);
}

/** Spellings the 30 Nov 2026 dry run could not read; add more from the next report. */
const SPELLINGS: Record<string, string> = {
  gothatuwa: "kolonnawa", // not in the place list; Gothatuwa sits in Kolonnawa
  boralasgamuwa: "boralesgamuwa",
  battharamulla: "battaramulla", // owner, 1 Dec 2026: a record spelled it so; the AI said "no town on file"
  // CV import, first 200 (16 Dec 2026): towns written so on CVs the list holds under another spelling.
  thambuththegama: "tambuttegama",
  thambuttegama: "tambuttegama",
  pittakotte: "pita kotte",
  "mount lavania": "mount lavinia",
  hokandara: "hokandara south", // North and South are both Colombo District
  addalaichenai: "addalachenai",
  akuregoda: "battaramulla", // not in the place list; Akuregoda sits in Battaramulla
};

export function placeOfText(raw: string | null | undefined): CandidatePlace {
  const text = (raw ?? "").trim();
  if (!text) return { precision: "none" };
  const P = places();
  const parts = text.split(/[,\n;/|()]+|\s[-–]\s/).map((p) => p.trim()).filter(Boolean);

  // Town hits, in the order written, and district hints from every part.
  const towns: { r: Resolved; part: string }[] = [];
  const districts = new Set<string>();
  let province: string | undefined;
  let abroad: string | undefined;
  let saidLk = false;
  for (const part of parts) {
    const c = cleanPart(part);
    if (!c) continue;
    if (/^(sri lanka|srilanka|lanka|ceylon)$/.test(c)) { saidLk = true; continue; }
    const asDistrict = LK_DISTRICTS.find((d) => normPlace(d) === c || normPlace(d) === c.replace(/^moneragala$/, "monaragala"));
    if (asDistrict) {
      districts.add(asDistrict);
      // "Gampaha District" says only the district; plain "Gampaha" is the town.
      if (/\bdistrict\b/i.test(part)) continue;
    }
    const prov = PROVINCES.find((x) => c === x || c === `${x} province`);
    if (prov) { province = prov; continue; }
    // A street is not a place ("Kandy Road, Kadawatha"), except "Colombo 05".
    if (ROAD.test(c) && !/^colombo \d/.test(c)) continue;
    const r = P.resolvePlace(c);
    if (r.kind !== "none") { towns.push({ r, part: c }); continue; }
    // Another country: whole words only ("Dubai", "UAE"; never "uk" inside "Ukuwela").
    const w = resolveWorld(c);
    const code = w ? countryOf(w) : null;
    if (code && code !== "LK") abroad ??= code;
  }

  // Words run together ("Kiribathgoda Kelaniya"): main towns only, whole words,
  // so ordinary words that happen to be village names never count.
  if (!towns.length && !districts.size) {
    for (const part of parts) {
      const words = cleanPart(part).split(" ").filter(Boolean);
      for (let len = Math.min(3, words.length); len >= 1 && !towns.length; len--)
        for (let i = 0; i + len <= words.length; i++) {
          const k = words.slice(i, i + len).join(" ");
          const hit = P.byKey.get(k)?.filter((p) => p.main);
          if (hit?.length) { towns.push({ r: hit.length === 1 ? { kind: "one", place: hit[0] } : { kind: "ask", options: hit }, part: k }); break; }
        }
    }
  }

  // One letter off a main town ("Kurunegla"), when only one main town is that close.
  if (!towns.length && !districts.size) {
    for (const part of parts) {
      const c = cleanPart(part);
      if (c.length < 6 || ROAD.test(c)) continue;
      const near = P.all.filter((p) => p.main && Math.abs(normPlace(p.name).length - c.length) <= 1 && editDistance(normPlace(p.name), c, 1) <= 1);
      if (near.length === 1) { towns.push({ r: { kind: "one", place: near[0] }, part: c }); break; }
    }
  }

  // Districts named by the towns themselves help settle a shared name.
  for (const t of towns) if (t.r.kind === "one") districts.add(t.r.place.district);
  const pick = (t: { r: Resolved }): LkPlace | null => {
    if (t.r.kind === "one") return t.r.place;
    if (t.r.kind !== "ask") return null;
    const inHint = t.r.options.filter((o) => districts.has(o.district));
    return inHint.length === 1 ? inHint[0] : null;
  };
  // The most specific readable town: the first one written that is not a district seat
  // standing only for its district ("Peradeniya, Kandy" -> Peradeniya).
  const picked = towns.map(pick).filter((p): p is LkPlace => !!p);
  const nonSeat = picked.find((p) => !LK_DISTRICTS.some((d) => normPlace(d) === normPlace(p.name)));
  const town = nonSeat ?? picked[0];
  if (town) return { precision: "town", lat: town.lat, lng: town.lng, name: town.name, district: town.district, province: town.province, country: "LK" };

  // A shared name nothing settles: keep its district when every option agrees.
  for (const t of towns)
    if (t.r.kind === "ask" && new Set(t.r.options.map((o) => o.district)).size === 1) districts.add(t.r.options[0].district);
  const district = [...districts][0];
  if (district) {
    const seat = P.all.find((p) => p.main && normPlace(p.name) === normPlace(district)) ?? P.all.find((p) => p.district === district && p.main);
    return { precision: "district", lat: seat?.lat, lng: seat?.lng, name: district, district, province: seat?.province, country: "LK" };
  }
  if (abroad && !saidLk) return { precision: "abroad", country: abroad };
  if (province) return { precision: "province", province: `${province.replace(/\b\w/g, (m) => m.toUpperCase())} Province`, country: "LK" };
  if (saidLk) return { precision: "country", country: "LK" };
  return { precision: "none" };
}

/** Districts any part of a circle touches - for finding people near a job. */
export function districtsWithin(center: { lat: number; lng: number }, radiusKm: number): string[] {
  return [...new Set(placesWithin(center, radiusKm).map((x) => x.place.district))];
}
