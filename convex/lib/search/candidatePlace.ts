/**
 * A candidate's place on the map, read from their record (30 Nov 2026). Shared
 * by candidates/place.ts (stores it) and reverse match (reads it, or works it
 * out when the stored one is older than the location). Imports the place
 * list - keep it out of shared modules.
 */
import { placeOfText, type CandidatePlace } from "./lkPlaces";
import { PLACE_BY_ID, lineage, resolvePlace as resolveWorld } from "./lists/places";
import type { JobPlace } from "../../cvs/cvScoring";

/** The address line near the top of a CV: "Address: 12, Temple Rd, Nugegoda". */
export function addressLine(rawText: string | null | undefined): string | null {
  const head = (rawText ?? "").slice(0, 2500);
  const m = head.match(/^[ \t•*-]*(?:permanent\s+|home\s+|residential\s+|current\s+)?(?:address|location|residence|lives\s+in|based\s+in|city)\s*[:\-–]\s*(.{3,160})$/im);
  return m ? m[1].trim() : null;
}

/** What we would store for this candidate now. */
export function placeFor(c: { location?: string | null; rawText?: string | null }): { place: CandidatePlace; source: string; from: string } {
  const loc = (c.location ?? "").trim();
  if (loc) {
    const place = placeOfText(loc);
    // A location that says only "Sri Lanka" (or nothing readable): the CV's
    // own address line may say the town.
    if (place.precision !== "none" && place.precision !== "country") return { place, source: "location", from: loc };
    const line = addressLine(c.rawText);
    if (line) {
      const fromCv = placeOfText(line);
      if (fromCv.precision !== "none" && fromCv.precision !== "country") return { place: fromCv, source: "cv_address", from: line };
    }
    return { place, source: "location", from: loc };
  }
  const line = addressLine(c.rawText);
  if (line) return { place: placeOfText(line), source: "cv_address", from: line };
  return { place: { precision: "none" }, source: "none", from: "" };
}

/** The stored place when it was read from the current location, else read now. */
export function currentPlace(c: { location?: string | null; rawText?: string | null; place?: (CandidatePlace & { from?: string; source?: string }) | null }): CandidatePlace {
  const loc = (c.location ?? "").trim();
  const held = c.place;
  if (held && (held.source === "location" ? held.from === loc : !loc)) return held;
  return placeFor(c).place;
}

const districtId = (name: string) => `lk-d-${name.toLowerCase().replace(/\s+/g, "-").replace(/^moneragala$/, "monaragala")}`;

/**
 * The world-list place a chip card should hold, checked against where the record and the CV address put the
 * person (9 Dec 2026, owner: a "Colombo" search brought people from Gampaha). The card's own place comes from a
 * short town list where the LAST town written wins, so "Kelaniya, Colombo" became Colombo; this full reader
 * says Kelaniya, Gampaha. Used when a card is built (card.ts), when its facts are read (chip-search/facts.ts)
 * and when the search table is built (chip-search/table.ts), so all three agree.
 *
 * The card's place stands unless the full reader finds a town or district AND that district differs from the
 * card's (or the card has none). Never touches a card placed abroad. Returns the card's place when nothing is
 * better.
 */
export function placeIdFor(cardPlace: string | null | undefined, c: { location?: string | null; rawText?: string | null }): string | null {
  const held = cardPlace ?? null;
  if (held && PLACE_BY_ID.get(held)?.country !== "LK") return held;
  const { place } = placeFor(c);
  if ((place.precision !== "town" && place.precision !== "district") || !place.district) return held;
  const want = districtId(place.district);
  if (!PLACE_BY_ID.has(want)) return held;
  if (held && lineage(held).find((id) => id.startsWith("lk-d-")) === want) return held;
  const town = place.precision === "town" && place.name ? resolveWorld(place.name) : null;
  return town && lineage(town).includes(want) ? town : want;
}

/**
 * Where the job is on the map (30 Nov 2026): its work locations with the
 * position and distance New opening saved; a location saved without one (an
 * old job, the old app) is read by name; the old single `location` last.
 * "Sri Lanka" alone is no place - the job then scores location as before.
 */
export function jobPlacesOf(job: { workLocations?: { name: string; archived?: boolean; lat?: number; lng?: number; radiusKm?: number }[]; taLocations?: string[]; location?: string }): JobPlace[] {
  const out: JobPlace[] = [];
  const add = (name: string, radiusKm?: number, lat?: number, lng?: number) => {
    const p = placeOfText(name);
    const la = lat ?? p.lat, ln = lng ?? p.lng;
    if (la === undefined || ln === undefined) return;
    if (out.some((o) => o.lat === la && o.lng === ln)) return;
    out.push({ name: p.name ?? name, lat: la, lng: ln, radiusKm, district: p.district });
  };
  const rows = (job.workLocations ?? []).filter((l) => !l.archived);
  for (const l of rows) add(l.name, l.radiusKm, l.lat, l.lng);
  if (!rows.length) for (const n of [...(job.taLocations ?? []), job.location ?? ""]) if (n) add(n);
  return out;
}
