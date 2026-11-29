"use client";
/**
 * Every place in Sri Lanka for the browser (29 Nov 2026, radius search on New
 * opening). The list (public/lk-places.json, ~200 KB zipped) is fetched once,
 * the first time a screen asks, never with the first page. The logic is the
 * backend's own (lkPlacesCore.ts, a copy).
 */
import { useEffect, useState } from "react";
import { placeIndex, type LkData, type PlaceIndex } from "./lkPlacesCore";

export type { LkPlace, Resolved } from "./lkPlacesCore";
export { km } from "./lkPlacesCore";

let loading: Promise<PlaceIndex | null> | null = null;
let ready: PlaceIndex | null = null;

export function loadPlaces(): Promise<PlaceIndex | null> {
  loading ??= fetch("/lk-places.json")
    .then((r) => (r.ok ? (r.json() as Promise<LkData>) : null))
    .then((d) => (ready = d ? placeIndex(d) : null))
    // Offline or blocked: the sheet works as before, with typed city names only.
    .catch(() => ((loading = null), null));
  return loading;
}

/** The place list once it has arrived (null until then, and if it never does). */
export function usePlaces(): PlaceIndex | null {
  const [p, setP] = useState(ready);
  useEffect(() => {
    if (!p) void loadPlaces().then(setP);
  }, [p]);
  return p;
}

/** Distances a TA picks from; null = anywhere in the place, no circle. */
export const RADII = [5, 10, 15, 25, 50] as const;

/** "Within 20 km", "max 20km", "20 km radius" in the brief or a correction. */
export function radiusSaid(text: string): number | null {
  const m = text.match(/\b(?:within|max(?:imum)?|up to|around|radius(?: of)?)\s*(\d{1,3})\s*(?:km|kms|kilomet(?:er|re)s?)\b|\b(\d{1,3})\s*(?:km|kms|kilomet(?:er|re)s?)\s*(?:radius|around|range|from)\b/i);
  const n = m ? Number(m[1] ?? m[2]) : 0;
  return n >= 1 && n <= 300 ? n : null;
}
