/**
 * Every place in Sri Lanka, with distance (29 Nov 2026, owner: New opening must
 * know all places so a job can say "Colombo, within 15 km").
 *
 * The data is GeoNames (lists/lkPlacesData.ts, built by
 * scripts/build-lk-places.ts). The AI never invents a place or a position:
 * it only picks out words, and this file decides what they mean.
 *  - resolvePlace: one place, or "ask which" when the name is shared and no
 *    one of them is a main town, or "none" with close spellings.
 *  - placesWithin / km: straight-line distance (not road distance).
 */
import { LK_DISTRICTS, LK_DISTRICT_PROVINCE, LK_PLACE_ROWS } from "./lists/lkPlacesData";
import { PLACES, PLACE_BY_ID } from "./lists/places";

export interface LkPlace {
  /** Index in the list; stable for one build of the data file. */
  id: number;
  name: string;
  alts: string[];
  lat: number;
  lng: number;
  district: string;
  province: string;
  /** A town people name (in the hand list, a district or province seat). */
  main: boolean;
}

export type Resolved =
  | { kind: "one"; place: LkPlace }
  | { kind: "ask"; options: LkPlace[] }
  | { kind: "none"; suggest: LkPlace[] };

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

let loaded: { all: LkPlace[]; byKey: Map<string, LkPlace[]> } | null = null;
function load() {
  if (loaded) return loaded;
  const all: LkPlace[] = LK_PLACE_ROWS.split("\n").map((line, id) => {
    const [name, alts, lat, lng, d, main] = line.split("|");
    return { id, name, alts: alts ? alts.split(";") : [], lat: +lat, lng: +lng, district: LK_DISTRICTS[+d], province: LK_DISTRICT_PROVINCE[+d], main: main === "1" };
  });
  const byKey = new Map<string, LkPlace[]>();
  const add = (k: string, p: LkPlace) => {
    if (!k) return;
    const list = byKey.get(k) ?? [];
    if (!list.includes(p)) list.push(p), byKey.set(k, list);
  };
  for (const p of all) for (const n of [p.name, ...p.alts]) add(norm(n), p);
  // The hand list's spellings ("mt lavinia", "colombo 05", "trinco") point at
  // the same town in the same district. A spelling GeoNames already holds as a
  // place of its own (Kollupitiya, Borella) keeps that place - it is nearer.
  // Found by its own name, else a name holding it ("Dehiwala-Mount Lavinia"),
  // else the closest spelling (Thalawathugoda = Talawatugoda), else the
  // district seat (Karapitiya is not in GeoNames; it is a Galle suburb).
  // ponytail: the district-seat fallback is a few km off; add the town to the data if it matters.
  for (const h of PLACES) {
    if (h.country !== "LK" || h.kind !== "city") continue;
    const dist = norm((PLACE_BY_ID.get(h.parent ?? "")?.name ?? "").replace(/ district$/i, "")).replace("monaragala", "moneragala");
    const inDist = all.filter((p) => norm(p.district) === dist);
    const key = norm(h.name);
    const target =
      inDist.find((p) => norm(p.name) === key || p.alts.some((a) => norm(a) === key)) ??
      inDist.find((p) => norm(p.name).includes(key)) ??
      inDist.find((p) => editDistance(norm(p.name), key, 3) <= 3) ??
      inDist.find((p) => p.main && norm(p.name) === dist);
    if (target) for (const a of [h.name, ...(h.aliases ?? [])]) if (!byKey.has(norm(a))) add(norm(a), target);
  }
  return (loaded = { all, byKey });
}

export function allPlaces(): LkPlace[] {
  return load().all;
}

/** Straight-line kilometres between two places (haversine). */
export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const byMainThenName = (a: LkPlace, b: LkPlace) => Number(b.main) - Number(a.main) || a.name.length - b.name.length || a.name.localeCompare(b.name);

/** Places whose name or other spelling starts with what was typed, main towns first. */
export function searchPlaces(typed: string, limit = 8): LkPlace[] {
  const t = norm(typed);
  if (!t) return [];
  const hits = new Set<LkPlace>();
  for (const [k, list] of load().byKey) if (k.startsWith(t)) for (const p of list) hits.add(p);
  return [...hits].sort(byMainThenName).slice(0, limit);
}

function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** What a typed place name means. Never guesses between two real places. */
export function resolvePlace(text: string): Resolved {
  const t = norm(text);
  const { byKey } = load();
  const hits = t ? byKey.get(t) ?? [] : [];
  if (hits.length === 1) return { kind: "one", place: hits[0] };
  if (hits.length > 1) {
    // GeoNames often holds one town twice a few km apart (two Matugamas in
    // Kalutara): those are one place to a TA, so take the main / first one.
    const sorted = [...hits].sort(byMainThenName);
    const apart = sorted.filter((p, i) => sorted.slice(0, i).every((q) => km(p, q) > 8));
    const mains = apart.filter((p) => p.main);
    if (apart.length === 1) return { kind: "one", place: apart[0] };
    if (mains.length === 1) return { kind: "one", place: mains[0] };
    return { kind: "ask", options: (mains.length ? mains : apart).slice(0, 4) };
  }
  // Not found: close spellings (Kurunegla -> Kurunegala), main towns first.
  const max = t.length <= 5 ? 1 : 2;
  const near = new Set<LkPlace>();
  if (t.length >= 3) for (const [k, list] of byKey) if (editDistance(t, k, max) <= max) for (const p of list) near.add(p);
  return { kind: "none", suggest: [...near].sort(byMainThenName).slice(0, 3) };
}

/** How far around a place a job looks by default: a district seat 15 km, a
 *  main town 10 km, a village 20 km (few people live right there). */
export function defaultRadiusKm(p: LkPlace): number {
  if (p.main && LK_DISTRICTS.some((d) => norm(d) === norm(p.name))) return 15;
  return p.main ? 10 : 20;
}

/** Places inside the circle, nearest first. mainOnly keeps the towns people name. */
export function placesWithin(center: { lat: number; lng: number }, radiusKm: number, mainOnly = false): { place: LkPlace; km: number }[] {
  const out: { place: LkPlace; km: number }[] = [];
  for (const p of load().all) {
    if (mainOnly && !p.main) continue;
    const d = km(center, p);
    if (d <= radiusKm) out.push({ place: p, km: d });
  }
  return out.sort((a, b) => a.km - b.km);
}
