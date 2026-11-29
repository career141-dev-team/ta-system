// COPY of convex/lib/search/lkPlacesCore.ts, made by scripts/build-lk-places.ts - change that file, not this one.
/**
 * Every place in Sri Lanka, with distance (29 Nov 2026, owner: New opening must
 * know all places so a job can say "Colombo, within 15 km").
 *
 * No imports on purpose: scripts/build-lk-places.ts copies this file into the
 * new UI (apps/new-ui/src/lib/lkPlacesCore.ts), which builds from its own
 * folder. Change it here, then run the script with --copy; a test fails while
 * the two differ. The data comes from GeoNames, built by the same script.
 *
 * The AI never invents a place or a position: it only picks out words, and
 * this file decides what they mean.
 *  - resolvePlace: one place, or "ask which" when the name is shared by places
 *    far apart and no one of them is a main town, or "none" with close spellings.
 *  - placesWithin / km: straight-line distance (not road distance).
 */

export interface LkPlace {
  /** Index in the list; stable for one build of the data. */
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

/** The data as shipped: districts by index, each district's province, and one
 *  row per place: name|other spellings (;)|lat|lng|district index|1 = main. */
export interface LkData {
  districts: string[];
  provinces: string[];
  rows: string;
}

export const normPlace = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** Straight-line kilometres between two places (haversine). */
export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const byMainThenName = (a: LkPlace, b: LkPlace) => Number(b.main) - Number(a.main) || a.name.length - b.name.length || a.name.localeCompare(b.name);

export function placeIndex(data: LkData) {
  const all: LkPlace[] = data.rows.split("\n").map((line, id) => {
    const [name, alts, lat, lng, d, main] = line.split("|");
    return { id, name, alts: alts ? alts.split(";") : [], lat: +lat, lng: +lng, district: data.districts[+d], province: data.provinces[+d], main: main === "1" };
  });
  const byKey = new Map<string, LkPlace[]>();
  for (const p of all)
    for (const n of [p.name, ...p.alts]) {
      const k = normPlace(n);
      const list = byKey.get(k) ?? [];
      if (!k || list.includes(p)) continue;
      list.push(p);
      byKey.set(k, list);
    }
  const seats = new Set(data.districts.map(normPlace));

  /** Places whose name or other spelling starts with what was typed, main towns first. */
  function searchPlaces(typed: string, limit = 8): LkPlace[] {
    const t = normPlace(typed);
    if (!t) return [];
    const hits = new Set<LkPlace>();
    for (const [k, list] of byKey) if (k.startsWith(t)) for (const p of list) hits.add(p);
    // A town whose own name starts with the letters before one matched by an
    // old spelling ("mah": Maharagama, not Kandy's "Mahanuwara").
    const own = (p: LkPlace) => Number(normPlace(p.name).startsWith(t));
    return [...hits].sort((a, b) => own(b) - own(a) || byMainThenName(a, b)).slice(0, limit);
  }

  /** What a typed place name means. Never guesses between two real places. */
  function resolvePlace(text: string): Resolved {
    const t = normPlace(text);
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
  function defaultRadiusKm(p: LkPlace): number {
    if (p.main && seats.has(normPlace(p.name))) return 15;
    return p.main ? 10 : 20;
  }

  /** Places inside the circle, nearest first. mainOnly keeps the towns people name. */
  function placesWithin(center: { lat: number; lng: number }, radiusKm: number, mainOnly = false): { place: LkPlace; km: number }[] {
    const out: { place: LkPlace; km: number }[] = [];
    for (const p of all) {
      if (mainOnly && !p.main) continue;
      const d = km(center, p);
      if (d <= radiusKm) out.push({ place: p, km: d });
    }
    return out.sort((a, b) => a.km - b.km);
  }

  return { all, byKey, searchPlaces, resolvePlace, defaultRadiusKm, placesWithin };
}

export type PlaceIndex = ReturnType<typeof placeIndex>;
