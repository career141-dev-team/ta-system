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
ok("build.ts uses the shared card, not a copy of its own", build.includes(`import { card, contactFlags, merged } from "../../convex/lib/search/card";`) && !build.includes("function card("));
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
const nc = server.slice(server.indexOf("async function newCard"));
ok("/cards checks the secret before anything else", nc.indexOf("CARD_SECRET.length < 16 || secret !== CARD_SECRET") > 0 && nc.indexOf("CARD_SECRET.length < 16") < nc.indexOf("await"));
ok("/cards builds with Haiku only", /ask\(PROFILE_SYSTEM, profileUser\(text, date\), \{ claudeOnly: true \}\)/.test(nc));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
