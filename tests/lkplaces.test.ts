/**
 * Every place in Sri Lanka (convex/lib/search/lkPlaces.ts, 29 Nov 2026): the
 * list is whole, distances are right, a shared name is never guessed.
 */
import fs from "node:fs";
import { PLACES } from "../convex/lib/search/lists/places";
import { allPlaces, km, resolvePlace, searchPlaces, placesWithin, defaultRadiusKm } from "../convex/lib/search/lkPlaces";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); }
  else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};
const one = (t: string) => { const r = resolvePlace(t); return r.kind === "one" ? r.place : null; };

console.log("the list");
const all = allPlaces();
ok("over 15,000 places", all.length > 15000, String(all.length));
ok("all 25 districts used", new Set(all.map((p) => p.district)).size === 25);
ok("all 9 provinces", new Set(all.map((p) => p.province)).size === 9);
ok("every place inside Sri Lanka", all.every((p) => p.lat > 5.8 && p.lat < 10 && p.lng > 79.4 && p.lng < 82));
ok("every place has a district", all.every((p) => !!p.district && !!p.province));

console.log("finding a place");
const colombo = one("Colombo")!, kandy = one("kandy")!;
ok("Colombo in Colombo district, Western", colombo?.district === "Colombo" && colombo.province === "Western Province");
ok("Kandy in Central", kandy?.province === "Central Province");
ok("Maharagama = the Colombo one, not Gampaha's", one("Maharagama")?.district === "Colombo");
ok("Homagama = the Colombo one", one("homagama")?.district === "Colombo");
ok("kotte -> Sri Jayewardenepura Kotte", /Kotte/.test(one("kotte")?.name ?? ""), JSON.stringify(resolvePlace("kotte")).slice(0, 200));
ok("Colombo 05 -> Colombo (hand spelling)", one("Colombo 05")?.name === "Colombo");
ok("trinco -> Trincomalee", one("trinco")?.name === "Trincomalee");
ok("case and dashes ignored: ja-ela / JA ELA", !!one("ja-ela") && one("JA ELA")?.id === one("ja-ela")?.id);

const misspelt = resolvePlace("Kurunegla");
ok("a misspelling is not guessed", misspelt.kind === "none");
ok("...but Kurunegala is offered", misspelt.kind === "none" && misspelt.suggest.some((p) => p.name === "Kurunegala"));
ok("nonsense finds nothing", resolvePlace("Xyzzyville").kind === "none");

const shared = all.filter((p) => !p.main).map((p) => p.name).find((n) => all.filter((p) => p.name === n).length > 1 && !all.some((p) => p.name === n && p.main));
const s = shared ? resolvePlace(shared) : null;
ok(`a name shared by villages asks which (${shared})`, s?.kind === "ask" && s.options.length > 1);
ok("...each option names a district", s?.kind === "ask" && s.options.every((p) => !!p.district));

const handMiss = PLACES.filter((p) => p.country === "LK" && p.kind === "city")
  .flatMap((p) => [p.name, ...(p.aliases ?? [])])
  .filter((n) => resolvePlace(n).kind !== "one");
ok("every town and spelling in the hand list finds one place", handMiss.length === 0, handMiss.join(", "));
ok("Kollupitiya keeps its own place, not Colombo", one("kollupitiya")?.name === "Kollupitiya");
ok("Mount Lavinia -> Dehiwala-Mount Lavinia", one("Mount Lavinia")?.name === "Dehiwala-Mount Lavinia");
ok("two Matugamas a few km apart are one", one("Matugama")?.district === "Kalutara");

console.log("typing");
const kur = searchPlaces("Kur");
ok("Kur -> Kurunegala first", kur[0]?.name === "Kurunegala", kur.map((p) => p.name).join(", "));
ok("at most 8", searchPlaces("a").length === 8);
ok("mah -> Maharagama first, not Kandy (old spelling Mahanuwara)", searchPlaces("mah")[0]?.name === "Maharagama", searchPlaces("mah").map((p) => p.name).join(", "));
ok("nothing typed, nothing offered", searchPlaces("  ").length === 0);

console.log("distance");
const ck = km(colombo, kandy);
ok("Colombo to Kandy about 94 km", ck > 85 && ck < 105, ck.toFixed(1));
ok("a place is 0 km from itself", km(colombo, colombo) === 0);
const near = placesWithin(colombo, 15, true).map((x) => x.place.name);
ok("15 km of Colombo holds Nugegoda and Dehiwala", near.includes("Nugegoda") && near.includes("Dehiwala"), near.join(", "));
ok("...not Kandy or Negombo", !near.includes("Kandy") && !near.includes("Negombo"));
const w = placesWithin(colombo, 15);
ok("nearest first", w.every((x, i) => i === 0 || w[i - 1].km <= x.km));

console.log("default distance");
ok("Colombo (district seat) 15 km", defaultRadiusKm(colombo) === 15);
ok("Nugegoda (main town) 10 km", defaultRadiusKm(one("Nugegoda")!) === 10);
const village = all.find((p) => !p.main)!;
ok("a village 20 km", defaultRadiusKm(village) === 20);

console.log("the new UI's copies");
const core = fs.readFileSync("convex/lib/search/lkPlacesCore.ts", "utf8");
const copy = fs.readFileSync("apps/new-ui/src/lib/lkPlacesCore.ts", "utf8");
ok("apps/new-ui lkPlacesCore.ts = the backend's (run build-lk-places.ts --copy)", copy.slice(copy.indexOf("\n") + 1) === core);
const json = JSON.parse(fs.readFileSync("apps/new-ui/public/lk-places.json", "utf8"));
ok("the browser's list = the backend's", json.rows.split("\n").length === all.length && json.districts.length === 25);

// 30 Nov 2026: a candidate's place read from free text (placeOfText).
{
  const { placeOfText } = await import("../convex/lib/search/lkPlaces");
  const t = (s: string) => placeOfText(s);
  const c: [string, string, string?][] = [
    ["Kandy, Sri Lanka", "town", "Kandy"],
    ["Colombo 03", "town", "Colombo"],
    ["No 5, Temple Rd, Nugegoda", "town", "Nugegoda"],
    ["Kandy Road, Kadawatha", "town", "Kadawatha"],
    ["Peradeniya, Kandy", "town", "Peradeniya"],
    ["Wattala", "town", "Wattala"],
    ["Ukuwela", "town", "Ukuwela"],
    ["No. 45/2, Main Street, Matara 81000", "town", "Matara"],
    ["Colombo, Western Province, Sri Lanka", "town", "Colombo"],
    ["Kurunegla", "town", "Kurunegala"],
    ["Gampaha District", "district", "Gampaha"],
    ["Western Province", "province"],
    ["Sri Lanka", "country"],
    ["Dubai, UAE", "abroad"],
    ["London, UK", "abroad"],
    ["", "none"],
    ["asdfgh qwerty", "none"],
    // Unread in the 30 Nov dry run.
    ["Col-04", "town"],
    ["Gothatuwa", "town", "Kolonnawa"],
    ["werahera, boralasgamuwa 10290 sri lanka", "town"],
    ["Dhaka -1212", "abroad"],
    ["Delhi-110006", "abroad"],
    // CV import spellings (16 Dec 2026).
    ["Thambuththegama, Sri Lanka", "town", "Tambuttegama"],
    ["Pittakotte, Sri Lanka", "town", "Pita Kotte"],
    ["Mount Lavania, Sri Lanka", "town", "Dehiwala-Mount Lavinia"],
    ["Addalaichenai", "town", "Addalachenai"],
  ];
  console.log("candidate places from text");
  for (const [s, precision, name] of c) {
    const p = t(s);
    ok(`"${s}" -> ${precision}${name ? ` ${name}` : ""}`, p.precision === precision && (!name || p.name === name), JSON.stringify(p));
  }
  ok("Dubai is AE, not a Sri Lankan village", t("Dubai, UAE").country === "AE");
  ok("a town has a position", typeof t("Wattala").lat === "number");
}

console.log(`
${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
