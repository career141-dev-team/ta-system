/**
 * A card built at CV extraction (8 Dec 2026): POST /cards adds it to the search
 * in memory, so the person is found at once, and a rebuilt card replaces the old
 * one. The backend sends it only after the embedding, never for a kept copy or a
 * bulk batch, behind its own switch, and never with an email or phone.
 */
import fs from "node:fs";
import { createSearch } from "../convex/lib/search/chipSearch";
import { card, contactFlags } from "../convex/lib/search/card";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); }
  else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};

const person = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id, searchable: true, title, roles: ["accountant"], family: "Finance & Accounting", level: 1, years: 4, place: null, gender: null,
  jobs: [{ title, company: "Firm", companyTypes: [], country: "LK", level: 1, start: "2020", end: "present" }], quals: [], skills: [], languages: [],
  companyTypesNow: [], companyTypesEver: [], employers: ["Firm"], workedCountries: [], cvDate: "2026-11-01", text: title.toLowerCase(), ...extra,
});

console.log("added to the search in memory");
const search = createSearch([person("a1", "Accountant"), person("a2", "Accountant")], async () => null);
const ids = async (q: string) => ((await search([q], { inspect: false })).all as any[]).map((h) => h.card.id).sort().join(",");
ok("before: the two accountants", (await ids("accountant")) === "a1,a2", await ids("accountant"));
search.add(person("n1", "Accountant"));
ok("a new card is found at once", (await ids("accountant")) === "a1,a2,n1", await ids("accountant"));
search.add(person("n1", "Accountant", { years: 9 }));
ok("a rebuilt card replaces the old one, not a second copy", (await ids("accountant")) === "a1,a2,n1");
search.add(person("n1", "Accountant", { searchable: false }));
ok("a card no longer searchable (merged) leaves", (await ids("accountant")) === "a1,a2");

console.log("one card, built the same way at night and at extraction");
const rec = { gender: "Female", genderSource: "cv", fileHash: "h1", hasEmail: true, hasPhone: false };
const answer = JSON.stringify({ roles: ["accountant"], level: 1, title: "Accountant", jobs: [{ role: "accountant", level: 1, title: "Accountant", company: "Firm", companyTypes: [], start: "2020", end: "present" }] });
const a = card({ id: "x1", text: "Accountant at Firm", date: "2026-12-08", c: rec }, answer);
const build = fs.readFileSync("services/chip-search/build.ts", "utf8");
ok("build.ts uses the shared card, not a copy of its own", build.includes(`import { card, contactFlags, correctGender, correctPlace, merged } from "../../convex/lib/search/card";`) && !build.includes("function card("));
ok("the record's gender fills the card", a.gender === "female" && a.personKey === "h1" && a.hasEmail === true && a.hasPhone === false);
ok("contact flags only say yes or no", JSON.stringify(contactFlags({ hasEmail: true, hasPhone: "x" })) === '{"hasEmail":true,"hasPhone":false}');

console.log("the backend's side");
const ext = fs.readFileSync("convex/cvs/cvExtraction.ts", "utf8");
const at = (s: string) => ext.indexOf(s);
const send = at("chipCardRef, { candidateId, rawText: cappedRawText }");
ok("sent after the embedding is scheduled", send > at("internal.matching.agent2.generateAndStoreEmbedding") && at("internal.matching.agent2.generateAndStoreEmbedding") > 0);
const guarded = ext.slice(ext.lastIndexOf("if (!keptAsIs && !historyCv) {", send), send);
ok("inside the kept-as-is guard", guarded.split("{").length - guarded.split("}").length >= 1, guarded.slice(0, 200));
ok("a bulk batch is left to the night", /if \(!cvUpload\.batchId\) await ctx\.scheduler\.runAfter\(0, chipCardRef/.test(ext));
const cc = fs.readFileSync("convex/search/chipCard.ts", "utf8");
ok("off unless switched on", /C141_CHIP_CARDS_AT_EXTRACTION \?\? ""\)\.trim\(\)\.toLowerCase\(\) !== "on"\) return/.test(cc));
const fields = /const FIELDS = \[([\s\S]*?)\] as const/.exec(cc)?.[1] ?? "";
ok("no email, phone or link is sent", fields.length > 0 && !/email|phone|linkedin/i.test(fields), fields);
const server = fs.readFileSync("services/chip-search/server.ts", "utf8");
console.log("the card's place: the full Sri Lanka reader settles a district the short list got wrong (9 Dec 2026)");
{
  const placeOf = (location: string, said: string | null, country = "LK") => card({ id: "p1", text: "Accountant at Firm", date: "2026-12-09", c: { location } }, JSON.stringify({ ...JSON.parse(answer), residence: said ? { place: said, country } : null })).place;
  ok("'Kelaniya, Colombo' is Kelaniya (Gampaha), not Colombo", placeOf("Kelaniya, Colombo", "Kelaniya, Colombo") === "lk-kelaniya", String(placeOf("Kelaniya, Colombo", "Kelaniya, Colombo")));
  ok("'Nugegoda, Colombo' stays in Colombo (the same district, the card is left as it was)", placeOf("Nugegoda, Colombo", "Nugegoda, Colombo") === "lk-colombo");
  ok("'Colombo Road, Kadawatha' is Kadawatha", placeOf("Colombo Road, Kadawatha", "Colombo Road, Kadawatha") === "lk-kadawatha");
  ok("a country-only card takes the town the location names", placeOf("Wattala, Sri Lanka", null) === "lk-wattala");
  ok("a card placed abroad is left alone", placeOf("Kelaniya, Colombo", "Dubai, UAE", "AE") === "ae-dubai");
  ok("no location, no change", placeOf("", "Kelaniya") === "lk-kelaniya");
}

{
  // Every kept card's place is checked each night, and "plan" only counts (9 Dec 2026).
  const b = fs.readFileSync("services/chip-search/build.ts", "utf8");
  const planExit = b.indexOf('if (mode === "plan") process.exit(0)');
  ok("the nightly run corrects the place and gender of kept cards, file and extraction ones", b.includes("replaced(o, cv)") && b.includes("correctGender(o, cv)") && b.includes("genders filled on kept cards"));
  ok("'plan' counts the places it would change and writes nothing", b.indexOf("places corrected on kept cards") < planExit && b.indexOf("fs.writeFileSync(tmp") > planExit && b.indexOf("upsertCards(pg, fixedExtraction") > planExit);
}

const nc = server.slice(server.indexOf("async function newCard"));
ok("/cards checks the secret before anything else", nc.indexOf("CARD_SECRET.length < 16 || secret !== CARD_SECRET") > 0 && nc.indexOf("CARD_SECRET.length < 16") < nc.indexOf("await"));
ok("/cards builds with Haiku only", /ask\(PROFILE_SYSTEM, profileUser\(text, date\), \{ claudeOnly: true \}\)/.test(nc));

// chip-search tarball only packages services/chip-search + convex/lib/search (deploy-production.yml).
for (const f of ["services/chip-search/facts.ts", "services/chip-search/gender.ts", "convex/lib/search/card.ts"]) {
  const src = fs.readFileSync(f, "utf8");
  ok(`${f} stays inside chip-search tarball (no convex/cvs import)`, !/convex\/cvs\/|\.\.\/cvs\//.test(src));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
