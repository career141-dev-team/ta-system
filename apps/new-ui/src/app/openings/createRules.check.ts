// node src/app/openings/createRules.check.ts
import assert from "node:assert/strict";
import { clientOf, COUNTRIES, countryOf, createFields, teamIds } from "./createRules.ts";

const clients = [{ id: "c1", name: "PGP Glass" }, { id: "c2", name: "Hemas" }];
const tas = [{ id: "t1", name: "Hasini Fernando" }, { id: "t2", name: "Nipuna Silva" }];
assert.equal(clientOf("pgp glass ", clients)?.id, "c1");
assert.equal(clientOf("New Co", clients), null);
assert.deepEqual(teamIds(["Hasini", "Nipuna Silva", "Nobody", "hasini"], tas), ["t1", "t2"]);

const f = createFields(
  { role: " SAP Lead ", client: "PGP Glass", locations: [{ city: "Colombo", people: 2 }, { city: "Kandy", people: 1 }], team: ["Hasini"], musts: "S/4", hiringFor: "Expat", gender: "Any", autoFollowUp: true },
  "We need an SAP lead.", "c1", tas,
);
assert.equal(f.title, "SAP Lead");
assert.equal(f.hiringFor, "");
assert.equal(f.country, "Sri Lanka");
assert.equal(f.targetGender, "");
assert.equal(f.autoFollowUp, "on");
assert.ok(f.notes.includes("Must have: S/4") && f.notes.includes("expat"));
assert.deepEqual(JSON.parse(f.workLocations!), [{ id: "loc-1", name: "Colombo", vacancies: 2 }, { id: "loc-2", name: "Kandy", vacancies: 1 }]);
assert.deepEqual(f.assignedTaIds, ["t1"]);
const g = createFields({ role: "X", client: "", locations: [], team: [], musts: "", hiringFor: "Local", gender: "Female", autoFollowUp: false }, "", "c2", tas);
assert.equal(g.targetGender, "Female");
assert.equal("workLocations" in g, false);
assert.equal("autoFollowUp" in g, false);
// 28 Nov 2026: nice-to-haves, the salary and the opening's own details go into the notes.
const h = createFields({ role: "X", client: "", locations: [], team: [], musts: "", hiringFor: "Local", gender: "Any", autoFollowUp: false, nice: "SAP", salary: "LKR 300k", extra: [{ label: "Reports to", value: "CFO" }, { label: "Empty", value: " " }] }, "", "c2", tas);
assert.ok(h.notes.includes("Nice to have: SAP") && h.notes.includes("Salary / package: LKR 300k") && h.notes.includes("Reports to: CFO") && !h.notes.includes("Empty"));
// 29 Nov 2026: a city found on the map carries its place and distance; "anywhere" (no km) just the place.
const m = createFields({ role: "X", client: "", locations: [{ city: "Colombo", people: 1, lat: 6.9355, lng: 79.8487, km: 15 }, { city: "Kandy", people: 1, lat: 7.29, lng: 80.63 }, { city: "Dubai", people: 1 }], team: [], musts: "", hiringFor: "Local", gender: "Any", autoFollowUp: false }, "", "c2", tas);
assert.deepEqual(JSON.parse(m.workLocations!), [
  { id: "loc-1", name: "Colombo", vacancies: 1, lat: 6.9355, lng: 79.8487, radiusKm: 15 },
  { id: "loc-2", name: "Kandy", vacancies: 1, lat: 7.29, lng: 80.63 },
  { id: "loc-3", name: "Dubai", vacancies: 1 },
]);
// A job abroad: its country, no city - one row for the country.
const abroad = createFields({ role: "X", client: "", country: "United Arab Emirates", locations: [], headcount: 3, team: [], musts: "", hiringFor: "Expat", gender: "Any", autoFollowUp: false }, "", "c2", tas);
assert.equal(abroad.country, "United Arab Emirates");
assert.equal(abroad.hiringFor, "");
assert.deepEqual(JSON.parse(abroad.workLocations!), [{ id: "loc-1", name: "United Arab Emirates", vacancies: 3 }]);
// The same Sri Lankan city twice is one row.
const twice = createFields({ role: "X", client: "", locations: [{ city: "Kandy", people: 2 }, { city: "kandy ", people: 1 }], team: [], musts: "", hiringFor: "Local", gender: "Any", autoFollowUp: false }, "", "c2", tas);
assert.deepEqual(JSON.parse(twice.workLocations!), [{ id: "loc-1", name: "Kandy", vacancies: 3 }]);
assert.equal(g.hiringFor, "local");
assert.equal(COUNTRIES[0], "Sri Lanka");
assert.equal(new Set(COUNTRIES).size, COUNTRIES.length);
assert.equal(countryOf(" japan "), "Japan");
assert.equal(countryOf("Jap"), null);
console.log("createRules: all checks passed");
