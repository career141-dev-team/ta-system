// The shared filter kit (meeting 26 Nov 2026). Run: node "src/app/openings/[id]/filters.check.ts"
import assert from "node:assert/strict";
import { NOTICES, educationChoices, educationText, factsMatch, inBand, locationChoices } from "./filters.ts";

// The owner's notice list, "Can start now" first.
assert.deepEqual(NOTICES.map((o) => o.label), ["Any notice", "Can start now", "1 week", "2 weeks", "1 month", "2 months", "3 months"]);
// At most; not on file passes, never read as 0.
assert.ok(inBand(0, "0-0") && !inBand(7, "0-0"));
assert.ok(inBand(14, "0-14") && !inBand(15, "0-14"));
assert.ok(inBand(null, "0-7") && inBand(Number.NaN, "0-7") && inBand(undefined, "0-7"));
assert.ok(inBand(200, ""));
// Education reads degree, school and certificates together.
const p = { qualification: "BSc Physics", education: "University of Colombo", certifications: ["NDT Level 2"] };
assert.equal(educationText(p), "BSc Physics · University of Colombo · NDT Level 2");
assert.ok(factsMatch(p, { education: "ndt" }) && !factsMatch(p, { education: "CIMA" }));
assert.deepEqual(educationChoices([p, { qualification: "bsc physics" }]).map((o) => o.label), ["Any education", "Doctorate (PhD)", "Master's degree", "Bachelor's degree", "Diploma", "Professional qualification", "BSc Physics", "NDT Level 2"]);
// A level finds the ways CVs write it, and only that level.
const holds = (qualification: string, education: string) => factsMatch({ qualification }, { education });
assert.ok(holds("B.Sc (Hons) in IT", "Bachelor's degree") && holds("MBA", "Master's degree") && holds("M.Sc Finance", "Master's degree"));
assert.ok(holds("PhD", "Doctorate (PhD)") && holds("Higher National Diploma", "Diploma") && holds("CIMA passed finalist", "Professional qualification"));
assert.ok(!holds("Diploma in Planning", "Master's degree") && !holds("MBA", "Bachelor's degree") && !holds("Scrum Master", "Master's degree"));
// Nothing on file passes every filter.
assert.ok(factsMatch({}, { gender: "Female", education: "NDT", location: "Kandy" }));
assert.ok(!factsMatch({ gender: "Male" }, { gender: "Female" }) && factsMatch({ gender: "female" }, { gender: "Female" }));
assert.ok(factsMatch({ location: "Colombo 03" }, { location: "colombo" }) && !factsMatch({ location: "Galle" }, { location: "Kandy" }));
// The location list is never empty, and holds each place once.
const places = locationChoices(["colombo", "Dubai", null]).map((o) => o.label);
assert.ok(locationChoices([]).length === 26 && places.length === 27 && places.includes("Dubai"));
console.log("filters check: ok");
