/**
 * Reverse match by distance (30 Nov 2026, owner: "we can't miss even one solid
 * candidate"): place orders people, it never removes them - except "only in X",
 * and then only people we know are outside.
 */
import { evaluateLocationMatch, scorePlace, type JobPlace } from "../convex/cvs/cvScoring";
import { placeOfText } from "../convex/lib/search/lkPlaces";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); }
  else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};
const at = (s: string) => placeOfText(s);
const job = (s: string, radiusKm?: number): JobPlace => {
  const p = at(s);
  return { name: p.name!, lat: p.lat!, lng: p.lng!, radiusKm, district: p.district };
};
const kandy15 = [job("Kandy", 15)];

console.log("distance");
const pera = scorePlace(kandy15, at("Peradeniya"));
ok("Peradeniya is inside Kandy 15 km", pera.gate === "pass" && pera.penalty === 0 && (pera.distanceKm ?? 99) < 15, JSON.stringify(pera));
ok("...and says how far, from where", pera.nearPlace === "Kandy" && typeof pera.distanceKm === "number");
const col = scorePlace(kandy15, at("Colombo"));
ok("Colombo for a Kandy 15 km job: lower, kept", col.gate === "far_pass" && col.penalty < 0 && col.penalty >= -20, JSON.stringify(col));
const mat = scorePlace(kandy15, at("Matale"));
ok("Matale (just outside) costs less than Colombo", mat.penalty > col.penalty, `${mat.penalty} vs ${col.penalty}`);
ok("never more than -20 for distance", scorePlace(kandy15, at("Jaffna")).penalty === -20);
ok("place not on file: neutral, kept", scorePlace(kandy15, at("")).gate === "unspecified_pass" && scorePlace(kandy15, at("")).penalty === 0);
ok("only \"Sri Lanka\" on file: neutral", scorePlace(kandy15, at("Sri Lanka")).gate === "unspecified_pass");
ok("abroad: -30 but kept", scorePlace(kandy15, at("Dubai, UAE")).gate === "far_pass" && scorePlace(kandy15, at("Dubai, UAE")).penalty === -30);
ok("two job places: the nearer one counts", scorePlace([job("Colombo", 15), job("Kandy", 15)], at("Peradeniya")).gate === "pass");
const district = scorePlace([job("Gampaha", 10)], at("Gampaha District"));
ok("known only to its district: given the benefit of the doubt", district.gate === "pass", JSON.stringify(district));
ok("\"anywhere in Kandy\" (no radius): the whole district is inside", scorePlace([job("Kandy")], at("Akurana")).gate === "pass");
const anyCol = scorePlace([job("Kandy")], at("Colombo"));
ok("no radius set (old job): far shows its distance, nothing taken off", anyCol.penalty === 0 && (anyCol.distanceKm ?? 0) > 80, JSON.stringify(anyCol));

console.log("only in X (strict)");
ok("strict: known and outside -> excluded", scorePlace(kandy15, at("Colombo"), true).gate === "excluded_mismatch");
ok("strict: inside stays", scorePlace(kandy15, at("Peradeniya"), true).gate === "pass");
ok("strict: place not on file stays", scorePlace(kandy15, at(""), true).gate === "unspecified_pass");
ok("strict: abroad excluded", scorePlace(kandy15, at("Doha, Qatar"), true).gate === "excluded_mismatch");

console.log("the name rule (jobs with no place on the map)");
const e = (j: string, c: string, strict = false) => evaluateLocationMatch(j, c, strict);
ok("Wattala for a \"Sri Lanka\" job is no longer excluded", e("Sri Lanka", "Wattala").gate !== "excluded_mismatch", JSON.stringify(e("Sri Lanka", "Wattala")));
ok("Peradeniya for a Kandy job is no longer excluded", e("Kandy", "Peradeniya").gate !== "excluded_mismatch");
ok("Ukuwela is not the United Kingdom", e("Sri Lanka", "Ukuwela").gate !== "excluded_mismatch");
ok("strict with no place on file is not excluded", e("Kandy", "", true).gate === "unspecified_pass");
ok("another country is still another country", e("Colombo", "Dubai, UAE").gate === "excluded_mismatch");
ok("Colombo metro still matches", e("Colombo", "Nugegoda").gate === "pass");

console.log("switch off = exactly as before (legacy)");
const old = (j: string, c: string, strict = false) => evaluateLocationMatch(j, c, strict, true);
ok("legacy still excludes Wattala for a Sri Lanka job (the old fault, kept while the switch is off)", old("Sri Lanka", "Wattala").gate === "excluded_mismatch");
ok("legacy still reads Ukuwela as the UK", old("Sri Lanka", "Ukuwela").gate === "excluded_mismatch");
ok("legacy strict with no place excludes", old("Kandy", "", true).gate === "excluded_mismatch");
ok("legacy and new agree on a known city", old("Colombo", "Kandy").gate === e("Colombo", "Kandy").gate);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
