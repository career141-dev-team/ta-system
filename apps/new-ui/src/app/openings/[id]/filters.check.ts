// The shared filter kit (meeting 26 Nov 2026). Run from apps/new-ui:
// node --import ../../tests/alias.mjs "src/app/openings/[id]/filters.check.ts"
import assert from "node:assert/strict";
import { ANY, NOTICES, collegeKey, countryChoices, countryIn, degreeGroup, educationChoices, educationText, factsMatch, inBand, industryGroup, industryGroups, isCountry, keep, locationChoices, localOf, nationalityOf, placeMatches, readFilters, type ChipFacts } from "./filters.ts";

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
// A country can be typed in the same Location box and matches the record or its location text.
assert.ok(isCountry("India") && !isCountry("Colombo") && countryChoices("ind").includes("India"));
assert.ok(placeMatches("Colombo, Sri Lanka", "Sri Lanka") && placeMatches("Colombo", "Sri Lanka"));
assert.ok(placeMatches("Pettah", "Sri Lanka") && placeMatches("Dubai", "India", "India"));
assert.ok(!placeMatches("Colombo", "India") && !placeMatches("Dubai", "Sri Lanka"));
assert.ok(placeMatches("Nugegoda", "Colombo") && !placeMatches("Kandy", "Colombo"));
// A street or a bracket is not where the person lives (9 Dec 2026): "Colombo Road, Kurunegala" is not Colombo.
assert.ok(!placeMatches("No 5, Colombo Road, Kurunegala", "Colombo") && placeMatches("No 5, Colombo Road, Kurunegala", "Kurunegala"));
assert.ok(!placeMatches("Kandy (willing to work in Colombo)", "Colombo") && placeMatches("Kandy (willing to work in Colombo)", "Kandy"));
assert.ok(placeMatches("Colombo 03", "Colombo") && placeMatches("12, Galle Road, Colombo 03", "Colombo") && !placeMatches("12, Galle Road, Dehiwala", "Galle"));
// Nationality tags from the result rows: the record's word, then its country, then the location's country.
assert.equal(countryIn("Colombo, Sri Lanka"), "Sri Lanka");
assert.equal(countryIn("Nugegoda"), "Sri Lanka");
assert.equal(countryIn("Dubai, United Arab Emirates"), "United Arab Emirates");
assert.equal(countryIn(""), undefined);
// One spelling per nationality: a country and its demonym are the same thing.
assert.equal(nationalityOf("Sri Lanka"), "Sri Lankan");
assert.equal(nationalityOf("sri lankan"), "Sri Lankan");
assert.equal(nationalityOf("British"), "British");
assert.equal(nationalityOf("Unknownland"), "Unknownland");
// Local / Expat are against the job's country; nothing on file is not classified.
assert.equal(localOf({ country: "Sri Lanka" }, "Sri Lanka"), true);
assert.equal(localOf({ nationality: "Sri Lankan" }, "Sri Lanka"), true);
assert.equal(localOf({ country: "India" }, "Sri Lanka"), false);
assert.equal(localOf({ city: "Nugegoda" }, "Sri Lanka"), true);
assert.equal(localOf({}, "Sri Lanka"), null);
// Nationality decides when it is on file (9 Dec 2026): an Indian in Colombo is not local, a Sri Lankan in Dubai is.
assert.equal(localOf({ nationality: "Indian", country: "Sri Lanka" }, "Sri Lanka"), false);
assert.equal(localOf({ nationality: "Sri Lankan", country: "United Arab Emirates" }, "Sri Lanka"), true);

// 11 Dec 2026: Excel Tables / Pipeline location pill uses placeMatches ("Colombo" includes "Nugegoda", excludes "Colombo Road, Kurunegala").
assert.ok(factsMatch({ location: "Nugegoda" }, { location: "Colombo" }));
assert.ok(!factsMatch({ location: "No 5, Colombo Road, Kurunegala" }, { location: "Colombo" }));

// 11 Dec 2026: keep() gender precedence (record wins over card), plus level/age/language fallbacks without a chip card.
const basePerson = { id: "c1", name: "Nimal", title: "Manager", company: "Acme", city: "Colombo", years: 6, notice: 1, tags: [], score: 80 };
const cardGuess: ChipFacts = {
  gender: "male", places: [], hasSubCountryPlace: false, level: null, age: 40, years: null, noticeDays: null,
  nationality: null, languages: ["English"], skills: [], quals: [], companyTypes: [], workedIn: [],
};
const factsMap = new Map([["c1", cardGuess]]);
assert.ok(keep({ ...ANY, gender: "Female" }, "Sri Lanka", factsMap)({ ...basePerson, gender: "Female" }));
assert.ok(!keep({ ...ANY, gender: "Male" }, "Sri Lanka", factsMap)({ ...basePerson, gender: "Female" }));
assert.ok(keep({ ...ANY, pending: { level: ["Manager"] } })({ ...basePerson, level: 4 }));
assert.ok(keep({ ...ANY, pending: { age: ["25 – 35"] } }, "Sri Lanka", factsMap)({ ...basePerson, age: 30 }));
assert.ok(keep({ ...ANY, lists: { ...ANY.lists, languages: ["Tamil"] } }, "Sri Lanka", factsMap)({ ...basePerson, languages: ["tamil"] }));

// 14 Dec 2026: degreeGroup, collegeKey, industryGroup/industryGroups, saved-filter migration, and keep().
assert.equal(degreeGroup("Bachelor of Engineering (B.E.)"), "B.Tech / B.E");
assert.equal(degreeGroup("B.E. Mechanical Engineering"), "B.Tech / B.E");
assert.equal(degreeGroup("b.tech"), "B.Tech / B.E");
assert.equal(degreeGroup("Master of Business Administration - MBA"), "MBA");
assert.equal(degreeGroup("M.B.A."), "MBA");
assert.equal(degreeGroup("Doctor of Business Administration"), "PhD");
assert.equal(degreeGroup("G.C.E. Advanced Level"), "A/L");
assert.equal(degreeGroup("B.Sc (Hons) in Computer Science"), "B.Sc");
assert.equal(degreeGroup("CIMA Passed Finalist"), "Professional");
assert.equal(degreeGroup("Higher National Diploma in IT"), "HND");
assert.equal(degreeGroup(""), "");
// Review additions (96,684 live texts):
assert.equal(degreeGroup("G.C.E Advance Level"), "A/L");
assert.equal(degreeGroup("GCE A/L"), "A/L");
assert.equal(degreeGroup("HSC"), "School");
assert.equal(degreeGroup("12th Standard"), "School");
assert.equal(degreeGroup("PGDM"), "Master's (general)");
assert.equal(degreeGroup("Post Graduate Diploma in Marketing"), "Master's (general)");
assert.equal(degreeGroup("EMBA"), "MBA");
assert.equal(degreeGroup("Executive MBA"), "MBA");
assert.equal(degreeGroup("M.S."), "M.Sc");
assert.equal(degreeGroup("B.S."), "B.Sc");
assert.equal(degreeGroup("FCA"), "Professional");
assert.equal(degreeGroup("CQHRM"), "Professional");
assert.equal(degreeGroup("Attorney-at-Law"), "LLB");
assert.equal(degreeGroup("Bachelor of Mechanical Engineering"), "B.Tech / B.E");
assert.equal(degreeGroup("Bachelor of Computer Science"), "B.Sc");
assert.equal(degreeGroup("CIMA Dip MA"), "Professional");
assert.equal(degreeGroup("MA Economics"), "MA");

assert.equal(collegeKey("SLIIT"), "sliit");
assert.equal(collegeKey("Sri Lanka Institute of Information Technology (SLIIT)"), "sliit");
assert.equal(collegeKey("University of Kelaniya, Sri Lanka"), collegeKey("University of Kelaniya"));
assert.equal(collegeKey("National School of Business Management (NSBM)"), "nsbm");
assert.equal(collegeKey("Postgraduate Institute of Management"), "pim");

assert.equal(industryGroup("Banking & Financial Services"), "Banking & Finance");
assert.equal(industryGroup("BFSI"), "Banking & Finance");
assert.deepEqual(
  industryGroups("Banking Financial Services Insurance Technology Healthcare"),
  ["Banking & Finance", "Insurance", "IT & Software", "Healthcare"],
);
assert.deepEqual(industryGroups("Apparel / Manufacturing"), ["Apparel & Textile", "Manufacturing"]);
assert.equal(industryGroup("Unknown Niche Sector"), "Other");
// Review additions (industry groups):
assert.deepEqual(industryGroups("Software Engineering"), ["IT & Software"]);
assert.deepEqual(industryGroups("Software Development"), ["IT & Software"]);
assert.deepEqual(industryGroups("Civil Engineering"), ["Construction & Real Estate"]);
assert.deepEqual(industryGroups("Digital Marketing"), ["Media & Marketing"]);
assert.deepEqual(industryGroups("IT Infrastructure"), ["IT & Software"]);
assert.deepEqual(industryGroups("Auditing"), ["Banking & Finance"]);
assert.deepEqual(industryGroups("Beverages"), ["Food & Beverage"]);
assert.deepEqual(industryGroups("Human Resources & Recruitment"), ["HR & Recruitment"]);
assert.deepEqual(industryGroups("Procurement"), ["Logistics & Supply Chain"]);
assert.deepEqual(industryGroups("Tobacco"), ["FMCG"]);
assert.deepEqual(industryGroups("Cosmetics"), ["Beauty & Cosmetics"]);
assert.deepEqual(industryGroups("Printing & Packaging"), ["Printing & Packaging"]);
assert.deepEqual(industryGroups("Legal"), ["Legal"]);
assert.deepEqual(industryGroups("Mining"), ["Mining"]);
assert.deepEqual(industryGroups("Security & Defence"), ["Security & Defence"]);
assert.deepEqual(industryGroups("Sales & Customer Service"), ["Sales & Customer Service"]);

// Legacy saved filters map through canonical helpers on read.
const migrated = readFilters(JSON.stringify({ lists: { qualifications: ["b.tech", "M.B.A."], industries: ["bfsi", "Banking & Finance"] } }));
assert.deepEqual(migrated.lists.qualifications, ["B.Tech / B.E", "MBA"]);
assert.deepEqual(migrated.lists.industries, ["Banking & Finance"]);

// keep() matches degree groups, normalized colleges, and grouped industries.
assert.ok(keep({ ...ANY, lists: { ...ANY.lists, qualifications: ["B.Tech / B.E"] } })({ ...basePerson, quals: ["Bachelor of Engineering (B.E.)"] }));
assert.ok(keep({ ...ANY, lists: { ...ANY.lists, schools: ["SLIIT"] } })({ ...basePerson, school: "Sri Lanka Institute of Information Technology" }));
assert.ok(keep({ ...ANY, lists: { ...ANY.lists, industries: ["Banking & Finance"] } })({ ...basePerson, industries: ["BFSI"] }));
console.log("filters check: ok");
