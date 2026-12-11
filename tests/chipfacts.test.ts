/**
 * Candidate chip facts for AURA's list filters (8 Dec 2026):
 * - factsOf derives place chains (with stripped district/emirate names and cvText town recovery),
 *   age from dob, qualification tags, company types, workedIn countries, languages and skills
 *   without leaking dob, names, contacts or CV text.
 * - /facts enforces the 200-id cap and reports missing ids.
 * - /api/ui/chip-facts enforces sign-in, opening sourcing seats (or database.read when openingId
 *   is omitted), and quiet fallback when chip-search is unreachable.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { User } from "../src/data/types";
import { can } from "../src/lib/auth";
import { answerFacts, factsOf, MAX_FACTS_IDS } from "../services/chip-search/facts";

let n = 0;
const ok = (l: string, f: () => void | Promise<void>) =>
  Promise.resolve(f()).then(() => {
    n++;
    console.log(`  ok   ${l}`);
  });

await ok("factsOf: place lineage includes stripped district/province, age from dob, quals, company types, workedIn, and zero PII", () => {
  const fixedNow = Date.parse("2026-12-08T00:00:00Z");
  const sampleCard = {
    id: "cand_123",
    fullName: "Secret Name",
    email: "secret@example.com",
    phone: "+94770000000",
    personKey: "secret-key",
    text: "raw cv words",
    gender: "f",
    place: "lk-nugegoda",
    country: "LK",
    nationality: "LK",
    level: 4,
    dob: "1995-06-01",
    years: 7.44,
    noticeDays: 30,
    languages: ["english", "sinhala", "English"],
    skills: ["SAP FICO", "IFRS", "Excel", "ifrs"],
    quals: [
      { id: "acca", status: "member" },
      { id: "cima", status: "finalist" },
      { id: "ca_sl", status: "part_qualified" },
      { id: "aat_sl", status: "studying" },
      { id: "mba", status: "holds" },
    ],
    companyTypesNow: ["bank"],
    companyTypesEver: ["bank"],
    workedCountries: ["AE"],
    jobs: [
      { title: "Finance Manager", company: "Commercial Bank of Ceylon", companyTypes: ["bank"], country: null, start: "2022-01", end: "present", internship: false },
      { title: "Audit Senior", company: "Deloitte", companyTypes: [], country: "AE", start: "2019-01", end: "2021-12", internship: false },
    ],
  };

  const f = factsOf(sampleCard, null, fixedNow);
  assert.equal(f.gender, "female");
  assert.equal(f.hasSubCountryPlace, true);
  assert.ok(f.places.includes("Nugegoda"));
  assert.ok(f.places.includes("Colombo District"));
  assert.ok(f.places.includes("Colombo"), "stripped district name included so UI 'Colombo' filter matches Nugegoda");
  assert.ok(f.places.includes("Western Province") && f.places.includes("Western"));
  assert.ok(f.places.includes("Sri Lanka"));
  assert.equal(f.level, 4);
  assert.equal(f.age, 31);
  assert.equal(f.years, 7.4);
  assert.equal(f.noticeDays, 30);
  assert.equal(f.nationality, "Sri Lanka");
  assert.deepEqual(f.languages, ["English", "Sinhala"]);
  assert.deepEqual(f.skills, ["SAP FICO", "IFRS", "Excel"]);
  assert.deepEqual(f.quals, [
    "ACCA (qualified)",
    "CIMA (qualified)",
    "CA Sri Lanka (ICASL) (part qualified)",
    "AAT Sri Lanka (part qualified)",
    "MBA",
  ]);
  assert.ok(f.companyTypes.includes("Bank") && f.companyTypes.includes("Big 4 audit firm"), "Deloitte enriched via empTypes");
  assert.deepEqual(f.workedIn, ["United Arab Emirates", "Sri Lanka"], "includes residence country for local non-internship jobs");

  const serialized = JSON.stringify(f);
  for (const forbidden of ["1995-06-01", "dob", "Secret Name", "secret@example.com", "+94770000000", "secret-key", "raw cv words"]) {
    assert.ok(!serialized.includes(forbidden), `output must not leak ${forbidden}`);
  }
});

await ok("factsOf: recovers Sri Lankan town and district from CV Location line when card.place is country-only (c-LK)", () => {
  const f = factsOf({ id: "cand_lk", place: "c-LK", country: "LK", jobs: [] }, "Location: Wattala, Sri Lanka\nSkills: Excel");
  assert.equal(f.hasSubCountryPlace, true);
  assert.ok(f.places.includes("Gampaha"), `expected Gampaha in ${JSON.stringify(f.places)}`);
  assert.ok(f.places.includes("Sri Lanka"));

  const bareCountry = factsOf({ id: "cand_lk2", place: "c-LK", country: "LK", jobs: [] }, null);
  assert.equal(bareCountry.hasSubCountryPlace, false);
  assert.deepEqual(bareCountry.places, ["Sri Lanka"]);

  const kotte = factsOf({ id: "cand_kotte", place: "lk-sri-jayawardenepura-kotte", country: "LK", jobs: [] }, null);
  assert.ok(kotte.places.includes("Kotte") && kotte.places.includes("Colombo"), "Kotte alias and Colombo district included");

  const mon = factsOf({ id: "cand_mon", place: "lk-wellawaya", country: "LK", jobs: [] }, null);
  assert.ok(mon.places.includes("Moneragala") && mon.places.includes("Monaragala"), "Moneragala spelling included");
});

await ok("factsOf: the CV's own district beats the card's when they disagree (9 Dec 2026: Kelaniya, Colombo)", () => {
  const colomboCard = { id: "c1", place: "lk-colombo", country: "LK", jobs: [] };
  // The short list read the last town written (Colombo); the CV says Kelaniya, which is Gampaha.
  const kel = factsOf(colomboCard, "Location: Kelaniya, Colombo\nSkills: Excel");
  assert.ok(kel.places.includes("Gampaha") && kel.places.includes("Kelaniya"), JSON.stringify(kel.places));
  assert.ok(!kel.places.includes("Colombo") && !kel.places.includes("Colombo District"), JSON.stringify(kel.places));
  // Agreeing, a street named Colombo Road, abroad and no CV text all leave the card alone.
  assert.ok(factsOf(colomboCard, "Location: Nugegoda, Colombo").places.includes("Colombo"));
  assert.ok(factsOf({ id: "c2", place: "lk-kadawatha", country: "LK", jobs: [] }, "Location: Colombo Road, Kadawatha").places.includes("Gampaha"));
  const dubai = factsOf({ id: "c3", place: "ae-dubai", country: "AE", jobs: [] }, "Location: Kelaniya, Colombo");
  assert.ok(dubai.places.includes("Dubai") && !dubai.places.includes("Gampaha"), JSON.stringify(dubai.places));
  assert.ok(factsOf(colomboCard, null).places.includes("Colombo"));
});

await ok("factsOf: where they live, one value per level (9 Dec 2026)", () => {
  const w = (card: any, cv?: string | null) => factsOf(card, cv).where;
  assert.deepEqual(w({ id: "a", place: "lk-colombo", country: "LK", jobs: [] }), { country: "Sri Lanka", district: "Colombo", town: "Colombo" });
  assert.deepEqual(w({ id: "b", place: "lk-colombo", country: "LK", jobs: [] }, "Location: Kelaniya, Colombo"), { country: "Sri Lanka", district: "Gampaha", town: "Kelaniya" });
  const dubai = w({ id: "c", place: "ae-dubai", country: "AE", jobs: [] });
  assert.equal(dubai.district, "Dubai");
  assert.equal(dubai.town, "Dubai");
  assert.ok(dubai.country && /emirates|uae/i.test(dubai.country), String(dubai.country));
  assert.deepEqual(w({ id: "d", place: null, country: "IN", jobs: [] }), { country: "India", district: null, town: null });
  // Smaller Sri Lankan towns outside places.ts and Colombo suburbs collapsed into lk-colombo recover where.town.
  assert.deepEqual(w({ id: "e", place: "lk-colombo", country: "LK", jobs: [] }, "Location: Dehiwala, Colombo"), { country: "Sri Lanka", district: "Colombo", town: "Dehiwala" });
  const wad = w({ id: "f", place: "lk-colombo", country: "LK", jobs: [] }, "Location: Wadduwa, Kalutara");
  assert.equal(wad.country, "Sri Lanka");
  assert.equal(wad.district, "Kalutara");
  assert.ok(wad.town && /wadduwa/i.test(wad.town), String(wad.town));
  // Monaragala / Moneragala normalizes to one district spelling in where.district.
  assert.equal(w({ id: "g", place: "lk-wellawaya", country: "LK", jobs: [] }).district, "Moneragala");
});

await ok("factsOf: deterministic school & bio gender fill missing gender and outrank name guesses (10 Dec 2026)", () => {
  assert.equal(factsOf({ id: "g1", gender: null, jobs: [] }, "Education and qualifications:\n- G.C.E. A/L | Visakha Vidyalaya").gender, "female");
  assert.equal(factsOf({ id: "g2", gender: null, jobs: [] }, "Executive Summary:\nDavid is a CEO. He has led 3 companies and his focus is growth.\nExperience:\nCEO").gender, "male");
  // School outranks a wrong name guess, but never overrides an explicit card gender.
  assert.equal(factsOf({ id: "g3", gender: "male", genderFrom: "name", jobs: [] }, "Education:\nDevi Balika Vidyalaya").gender, "female");
  assert.equal(factsOf({ id: "g4", gender: "male", genderSource: "nic", jobs: [] }, "Education:\nDevi Balika Vidyalaya").gender, "male");
  // Experience mention of a school does not classify a teacher.
  assert.equal(factsOf({ id: "g5", gender: null, jobs: [] }, "Experience:\n- Teacher | Visakha Vidyalaya").gender, null);
});

await ok("answerFacts: refuses > 200 unique ids, deduplicates repeats, and separates facts from missing", async () => {
  const bad = await answerFacts({}, async () => new Map());
  assert.equal(bad.code, 400);

  const tooMany = Array.from({ length: MAX_FACTS_IDS + 1 }, (_, i) => `id_${i}`);
  const over = await answerFacts({ ids: tooMany }, async () => new Map());
  assert.equal(over.code, 400);
  assert.ok(!over.body.ok && over.body.message.includes("200"));

  // 250 entries with only 2 unique ids pass the 200 unique-id limit.
  const duped = Array.from({ length: 250 }, (_, i) => (i % 2 === 0 ? "c1" : "c2"));
  const res = await answerFacts({ ids: duped }, async () => new Map([["c1", { card: { id: "c1", gender: "male", level: 2 } }]]));
  assert.equal(res.code, 200);
  assert.ok(res.body.ok);
  assert.equal(res.body.facts.c1.gender, "male");
  assert.equal(res.body.facts.c1.level, 2);
  assert.deepEqual(res.body.missing, ["c2"]);
});

await ok("factsOf: whole-word company types, current-job workedIn, and cvText languages (11 Dec 2026)", () => {
  // "mas" must not match "Hemas" as Apparel / garments.
  const hemas = factsOf({ id: "ct1", jobs: [{ company: "Hemas Holdings PLC", current: true }] });
  assert.ok(!hemas.companyTypes.includes("Apparel / garments"), `Hemas must not match Apparel / garments: ${hemas.companyTypes}`);
  const mas = factsOf({ id: "ct2", jobs: [{ company: "MAS Holdings", current: true }] });
  assert.ok(mas.companyTypes.includes("Apparel / garments"), `MAS Holdings must match Apparel / garments: ${mas.companyTypes}`);

  // Home country only joins workedIn when the latest non-intern job is current.
  const pastOnly = factsOf({ id: "w1", country: "LK", jobs: [{ company: "Emirates", country: "AE", from: "2019", to: "2022" }] });
  assert.deepEqual(pastOnly.workedIn, ["United Arab Emirates"]);
  const currentJob = factsOf({ id: "w2", country: "LK", jobs: [{ company: "Acme", from: "2023", current: true }] });
  assert.ok(currentJob.workedIn.includes("Sri Lanka"));

  // Known languages in cvText are picked up even when card.languages is empty.
  const langs = factsOf({ id: "l1", languages: ["english"], jobs: [] }, "Languages: Fluent in English, Sinhala and Tamil.");
  assert.deepEqual(langs.languages, ["English", "Sinhala", "Tamil"]);
});

await ok("chip-facts route & server wiring: auth gates, 200-id cap, cardById sync, and 503 on failure", () => {
  const route = fs.readFileSync("src/app/api/ui/chip-facts/route.ts", "utf8");
  const server = fs.readFileSync("services/chip-search/server.ts", "utf8");
  const client = fs.readFileSync("src/lib/chipSearchClient.ts", "utf8");

  const post = route.slice(route.indexOf("export async function POST"));
  assert.ok(post.indexOf("currentUser()") < post.indexOf("primeStore("), "checks sign-in before store access");
  assert.ok(route.includes('can(user, "opening.sourcing", { openingId, assignment, onStrategy })'), "checks sourcing seat when openingId is given");
  assert.ok(route.includes('can(user, "database.read")'), "checks database.read when openingId is omitted (Search See all)");
  assert.ok(route.includes("if (facts === null)") && route.includes("503"), "returns not-ok 503 when chip-search fails so browser can retry");
  assert.ok(route.includes("uiCors("), "applies UI CORS");

  // Verify the capability rules the route relies on:
  const unassignedTa: User = { id: "u_ta", name: "TA", email: "ta@c141.com", phone: "", routingEmail: "", initials: "TA", role: "ta", isActive: true };
  const clientUser: User = { id: "u_cl", name: "Client", email: "c@client.com", phone: "", routingEmail: "", initials: "CL", role: "client", isActive: true };
  const assignedTa: User = unassignedTa;
  assert.equal(can(unassignedTa, "opening.sourcing", { openingId: "op1", assignment: null, onStrategy: false }).ok, false, "unassigned TA refused on opening");
  assert.equal(can(clientUser, "opening.sourcing", { openingId: "op1", assignment: { id: "a1", openingId: "op1", userId: "u_cl", role: "client_contact" } as any }).ok, false, "client seat refused on opening");
  assert.equal(can(clientUser, "database.read").ok, false, "client refused without openingId");
  assert.equal(can(assignedTa, "opening.sourcing", { openingId: "op1", assignment: { id: "a2", openingId: "op1", userId: "u_ta", role: "primary_recruiter" } as any }).ok, true, "assigned TA allowed");

  // server.ts handles /facts before requiring body.turns, and keeps cardById updated on POST /cards.
  assert.ok(server.indexOf('req.url === "/facts"') < server.indexOf("body.turns"), "/facts handled before turns check");
  assert.ok(server.includes("cardById.set(String(id), c)"), "POST /cards updates in-memory cardById map");
  assert.ok(client.includes('"/facts"') && client.includes("FACTS_WAIT_MS"), "chipSearchClient calls /facts with fast timeout");
});

console.log(`\n${n} passed, 0 failed`);
