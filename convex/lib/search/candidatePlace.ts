/**
 * A candidate's place on the map, read from their record (30 Nov 2026). Shared
 * by candidates/place.ts (stores it) and reverse match (reads it, or works it
 * out when the stored one is older than the location). Imports the place
 * list - keep it out of shared modules.
 */
import { placeOfText, type CandidatePlace } from "./lkPlaces";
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
