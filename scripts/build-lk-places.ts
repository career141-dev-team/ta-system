/**
 * Builds every populated place in Sri Lanka with its map position and district
 * from the GeoNames dump (29 Nov 2026, owner: radius search on New opening
 * needs every town). Writes:
 *  - convex/lib/search/lists/lkPlacesData.ts   (the backend's copy)
 *  - apps/new-ui/public/lk-places.json         (the browser fetches it when New opening opens)
 *  - apps/new-ui/src/lib/lkPlacesCore.ts       (a copy of the shared logic; the UI builds from its own folder)
 *
 * Run (files from https://download.geonames.org/export/dump/: LK.zip unzipped,
 * admin2Codes.txt):
 *   node --experimental-strip-types --import ./tests/alias.mjs scripts/build-lk-places.ts <LK.txt> <admin2Codes.txt>
 * After changing convex/lib/search/lkPlacesCore.ts only:
 *   node --experimental-strip-types --import ./tests/alias.mjs scripts/build-lk-places.ts --copy
 *
 * GeoNames is CC-BY 4.0: the attribution lines in the output must stay.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PLACES, PLACE_BY_ID } from "../convex/lib/search/lists/places";
import { editDistance, normPlace as norm, placeIndex } from "../convex/lib/search/lkPlacesCore";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const write = (rel: string, text: string) => {
  fs.writeFileSync(path.join(root, rel), text);
  console.log(`${Math.round(text.length / 1024)} KB -> ${rel}`);
};
const CORE = "convex/lib/search/lkPlacesCore.ts";
const copyCore = () =>
  write("apps/new-ui/src/lib/lkPlacesCore.ts", `// COPY of ${CORE}, made by scripts/build-lk-places.ts - change that file, not this one.\n` + fs.readFileSync(path.join(root, CORE), "utf8"));

if (process.argv[2] === "--copy") {
  copyCore();
  process.exit(0);
}

const [lkFile, admin2File] = process.argv.slice(2);
if (!lkFile || !admin2File) throw new Error("usage: build-lk-places.ts <LK.txt> <admin2Codes.txt> | --copy");

// The 25 districts in a fixed order; the data stores the index.
const districts = fs.readFileSync(admin2File, "utf8").split("\n")
  .filter((l) => l.startsWith("LK."))
  .map((l) => { const [code, name] = l.split("\t"); return { code: code.slice(3), name: name.replace(/ District$/, "") }; })
  .sort((a, b) => a.name.localeCompare(b.name));
if (districts.length !== 25) throw new Error(`expected 25 districts, got ${districts.length}`);
const distIdx = new Map(districts.map((d, i) => [d.code, i]));
const handDistrict = (parent?: string) => norm((PLACE_BY_ID.get(parent ?? "")?.name ?? "").replace(/ district$/i, "")).replace("monaragala", "moneragala");

// Towns the hand list already knows (and their district) are the "main" ones:
// two places named Maharagama -> the one in the hand list's district wins.
const hand = PLACES.filter((p) => p.country === "LK" && p.kind === "city");
const handMain = new Map<string, Set<string>>();
for (const p of hand)
  for (const n of [p.name, ...(p.aliases ?? [])]) {
    const k = norm(n);
    if (!handMain.has(k)) handMain.set(k, new Set());
    handMain.get(k)!.add(handDistrict(p.parent));
  }

// Each district's province, from the hand list (it already holds all 25).
const provinceOf = (district: string) => {
  const d = PLACES.find((p) => p.country === "LK" && p.kind === "region" && norm(p.name.replace(/ District$/, "")).replace("monaragala", "moneragala") === norm(district));
  const p = d && PLACE_BY_ID.get(d.parent ?? "");
  if (!p) throw new Error(`no province for ${district}`);
  return p.name;
};

type Row = { name: string; alts: string[]; lat: number; lng: number; a1: string; d: number; main: boolean };
const rows: Row[] = [];
for (const line of fs.readFileSync(lkFile, "utf8").split("\n")) {
  const c = line.split("\t");
  if (c[6] !== "P") continue;
  const name = c[1];
  const key = norm(name);
  const alts = [...new Set((c[3] || "").split(",").filter((a) => /^[\x20-\x7e]+$/.test(a)).map((a) => a.trim()))]
    .filter((a) => a && norm(a) !== key)
    // Keep real spellings only: not airport/postal codes ("DWO"), not lower-case romanised Chinese ("ma ha la gu ma").
    .filter((a) => /^[A-Z][a-z]/.test(a))
    .slice(0, 4);
  const d = distIdx.get(`${c[10]}.${c[11]}`) ?? -1;
  const distName = d >= 0 ? norm(districts[d].name) : "";
  const inHand = [key, ...alts.map(norm)].some((k) => handMain.get(k)?.has(distName));
  const main = inHand || Number(c[14]) > 0 || c[7] === "PPLC" || c[7].startsWith("PPLA");
  rows.push({ name, alts, lat: +(+c[4]).toFixed(4), lng: +(+c[5]).toFixed(4), a1: c[10], d, main });
}

// A place GeoNames left without a district takes its nearest neighbour's.
const withD = rows.filter((r) => r.d >= 0);
for (const r of rows) {
  if (r.d >= 0) continue;
  let best = withD[0], bd = Infinity;
  for (const o of withD) {
    const dd = (o.lat - r.lat) ** 2 + (o.lng - r.lng) ** 2 + (o.a1 === r.a1 ? 0 : 1);
    if (dd < bd) (bd = dd), (best = o);
  }
  r.d = best.d;
}

// The hand list names one town, but GeoNames can hold that name several times
// in one district (three Pannalas in Kurunegala). Keep one main: a known
// position below, else the one nearest the district seat.
// ponytail: hand-checked positions; add a line here when a town picks the wrong twin.
const KNOWN: Record<string, [number, number]> = { pannala: [7.333, 80.033] };
const seat = new Map(rows.filter((r) => r.main && r.d >= 0 && norm(r.name) === norm(districts[r.d].name)).map((r) => [r.d, r]));
const twins = new Map<string, Row[]>();
for (const r of rows) if (r.main) { const k = `${norm(r.name)}|${r.d}`; twins.set(k, [...(twins.get(k) ?? []), r]); }
for (const [k, list] of twins) {
  if (list.length < 2) continue;
  const s = seat.get(list[0].d);
  const at = KNOWN[k.split("|")[0]] ?? (s ? [s.lat, s.lng] : null);
  if (!at) continue;
  const keep = list.reduce((b, r) => ((r.lat - at[0]) ** 2 + (r.lng - at[1]) ** 2 < (b.lat - at[0]) ** 2 + (b.lng - at[1]) ** 2 ? r : b));
  for (const r of list) if (r !== keep) r.main = false;
}

// The hand list's spellings ("mt lavinia", "colombo 05", "trinco") become other
// spellings of the same town in the same district. A spelling GeoNames already
// holds as a place of its own (Kollupitiya, Borella) keeps that place - nearer.
// Found by its own name, else a name holding it ("Dehiwala-Mount Lavinia"),
// else the closest spelling (Thalawathugoda = Talawatugoda), else the district
// seat (Karapitiya is not in GeoNames; it is a Galle suburb).
// ponytail: the district-seat fallback is a few km off; add the town to the data if it matters.
rows.sort((a, b) => a.name.localeCompare(b.name));
const own = new Set(rows.flatMap((r) => [r.name, ...r.alts].map(norm)));
for (const h of hand) {
  const dist = handDistrict(h.parent);
  const inDist = rows.filter((r) => norm(districts[r.d].name) === dist);
  const key = norm(h.name);
  const target =
    inDist.find((r) => norm(r.name) === key || r.alts.some((a) => norm(a) === key)) ??
    inDist.find((r) => norm(r.name).includes(key)) ??
    inDist.find((r) => editDistance(norm(r.name), key, 3) <= 3) ??
    inDist.find((r) => r.main && norm(r.name) === dist);
  if (!target) throw new Error(`hand town ${h.name} found no place in ${dist}`);
  for (const a of [h.name, ...(h.aliases ?? [])]) if (!own.has(norm(a))) target.alts.push(a), own.add(norm(a));
}

const clean = (s: string) => s.replace(/[|;\n\\`$]/g, "");
const data = {
  districts: districts.map((d) => d.name),
  provinces: districts.map((d) => provinceOf(d.name)),
  rows: rows.map((r) => [clean(r.name), r.alts.map(clean).join(";"), r.lat, r.lng, r.d, r.main ? 1 : 0].join("|")).join("\n"),
};
placeIndex(data); // throws here, not in the app, if the rows do not read back
const note = `GeoNames (https://www.geonames.org), CC-BY 4.0. ${rows.length} populated places in Sri Lanka. Generated by scripts/build-lk-places.ts.`;

write("convex/lib/search/lists/lkPlacesData.ts", `// GENERATED by scripts/build-lk-places.ts - do not edit by hand.
// Data: ${note}
// Row: name|other spellings (;)|lat|lng|district index|1 = a main town
export const LK_DISTRICTS: string[] = ${JSON.stringify(data.districts)};
export const LK_DISTRICT_PROVINCE: string[] = ${JSON.stringify(data.provinces)};
export const LK_PLACE_ROWS = \`${data.rows}\`;
`);
write("apps/new-ui/public/lk-places.json", JSON.stringify({ source: note, ...data }));
copyCore();
console.log(`${rows.length} places, ${rows.filter((r) => r.main).length} main`);
