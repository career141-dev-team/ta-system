/**
 * Builds convex/lib/search/lists/lkPlacesData.ts - every populated place in
 * Sri Lanka with its map position and district - from the GeoNames dump
 * (29 Nov 2026, owner: radius search on New opening needs every town).
 *
 * Run (files from https://download.geonames.org/export/dump/: LK.zip unzipped,
 * admin2Codes.txt):
 *   node --experimental-strip-types --import ./tests/alias.mjs scripts/build-lk-places.ts <LK.txt> <admin2Codes.txt>
 *
 * GeoNames is CC-BY 4.0: the attribution line in the output must stay.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PLACES, PLACE_BY_ID } from "../convex/lib/search/lists/places";

const [lkFile, admin2File] = process.argv.slice(2);
if (!lkFile || !admin2File) throw new Error("usage: build-lk-places.ts <LK.txt> <admin2Codes.txt>");

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// The 25 districts in a fixed order; the data file stores the index.
const districts = fs.readFileSync(admin2File, "utf8").split("\n")
  .filter((l) => l.startsWith("LK."))
  .map((l) => { const [code, name] = l.split("\t"); return { code: code.slice(3), name }; })
  .sort((a, b) => a.name.localeCompare(b.name));
if (districts.length !== 25) throw new Error(`expected 25 districts, got ${districts.length}`);
const distIdx = new Map(districts.map((d, i) => [d.code, i]));

// Towns the hand list already knows (and their district) are the "main" ones:
// two places named Maharagama -> the one in the hand list's district wins.
const handMain = new Map<string, Set<string>>();
for (const p of PLACES) {
  if (p.country !== "LK" || p.kind !== "city") continue;
  const dist = PLACE_BY_ID.get(p.parent ?? "")?.name ?? "";
  for (const n of [p.name, ...(p.aliases ?? [])]) {
    const k = norm(n);
    if (!handMain.has(k)) handMain.set(k, new Set());
    handMain.get(k)!.add(norm(dist));
  }
}

// Each district's province, from the hand list (it already holds all 25).
const provinceOf = (district: string) => {
  const d = PLACES.find((p) => p.country === "LK" && p.kind === "region" && norm(p.name) === norm(district).replace("moneragala", "monaragala"));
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
  const hand = [key, ...alts.map(norm)].some((k) => handMain.get(k)?.has(distName));
  const main = hand || Number(c[14]) > 0 || c[7] === "PPLC" || c[7].startsWith("PPLA");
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
const seat = new Map(rows.filter((r) => r.main && r.d >= 0 && norm(r.name) === norm(districts[r.d].name.replace(/ District$/, ""))).map((r) => [r.d, r]));
const twins = new Map<string, Row[]>();
for (const r of rows) if (r.main) { const k = `${norm(r.name)}|${r.d}`; twins.set(k, [...(twins.get(k) ?? []), r]); }
for (const [k, list] of twins) {
  if (list.length < 2) continue;
  const at = KNOWN[k.split("|")[0]] ?? (seat.get(list[0].d) ? [seat.get(list[0].d)!.lat, seat.get(list[0].d)!.lng] : null);
  if (!at) continue;
  const keep = list.reduce((b, r) => ((r.lat - at[0]) ** 2 + (r.lng - at[1]) ** 2 < (b.lat - at[0]) ** 2 + (b.lng - at[1]) ** 2 ? r : b));
  for (const r of list) if (r !== keep) r.main = false;
}

rows.sort((a, b) => a.name.localeCompare(b.name));
const clean = (s: string) => s.replace(/[|;\n\\`$]/g, "");
const lines = rows.map((r) => [clean(r.name), r.alts.map(clean).join(";"), r.lat, r.lng, r.d, r.main ? 1 : 0].join("|"));

const out = `// GENERATED by scripts/build-lk-places.ts - do not edit by hand.
// Data: GeoNames (https://www.geonames.org), CC-BY 4.0. ${rows.length} populated places in Sri Lanka.
// Row: name|other spellings (;)|lat|lng|district index|1 = a main town
export const LK_DISTRICTS: string[] = ${JSON.stringify(districts.map((d) => d.name.replace(/ District$/, "")))};
export const LK_DISTRICT_PROVINCE: string[] = ${JSON.stringify(districts.map((d) => provinceOf(d.name)))};
export const LK_PLACE_ROWS = \`${lines.join("\n")}\`;
`;
const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(here, "../convex/lib/search/lists/lkPlacesData.ts");
fs.writeFileSync(target, out);
console.log(`${rows.length} places, ${rows.filter((r) => r.main).length} main, ${Math.round(out.length / 1024)} KB -> ${target}`);
