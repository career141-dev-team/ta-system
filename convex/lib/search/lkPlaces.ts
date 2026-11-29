/**
 * Every place in Sri Lanka for the backend: the shared logic
 * (lkPlacesCore.ts) over the built-in data (lists/lkPlacesData.ts). See the
 * core for what each function promises.
 */
import { LK_DISTRICTS, LK_DISTRICT_PROVINCE, LK_PLACE_ROWS } from "./lists/lkPlacesData";
import { placeIndex, type LkPlace, type PlaceIndex, type Resolved } from "./lkPlacesCore";

export { km } from "./lkPlacesCore";
export type { LkPlace, Resolved };

let index: PlaceIndex | null = null;
const places = () => (index ??= placeIndex({ districts: LK_DISTRICTS, provinces: LK_DISTRICT_PROVINCE, rows: LK_PLACE_ROWS }));

export const allPlaces = () => places().all;
export const searchPlaces = (typed: string, limit?: number) => places().searchPlaces(typed, limit);
export const resolvePlace = (text: string) => places().resolvePlace(text);
export const defaultRadiusKm = (p: LkPlace) => places().defaultRadiusKm(p);
export const placesWithin = (center: { lat: number; lng: number }, radiusKm: number, mainOnly?: boolean) => places().placesWithin(center, radiusKm, mainOnly);
