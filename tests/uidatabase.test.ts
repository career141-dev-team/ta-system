/**
 * The new UI's Database chat on the old server (Part 3 of Ask AURA, 20 Nov):
 * what the browser may send, how one person is shown, and that the route runs
 * the old search's engine and desk rules after sign-in and database.read.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { Candidate } from "../src/data/types";
import { limitAsked } from "../src/lib/chipSearchClient";
import { READ_LANES, everyone, nextBatches } from "../apps/new-ui/src/app/openings/[id]/wholeList";
import { MAX_TURNS, moreOf, oneEach, readPage, byEducation, educationAsked, markCvs, personOf, readSearchBody, asNear, townOf, searchStart, countFits, cleanReply } from "../src/lib/uiDatabase";
import { AGE_BANDS, ANY, CHIP_LEVELS, chipsOf, countOf, chipPlaceMatches, keep, readFilters, valuesOf, whereOfPerson, type ChipFacts, type Filters } from "../apps/new-ui/src/app/openings/[id]/filters";
import type { Person } from "../apps/new-ui/src/app/database/aura";

let n = 0;
const ok = (l: string, f: () => void) => { f(); n++; console.log(`  ok   ${l}`); };
const route = fs.readFileSync("src/app/api/ui/database/route.ts", "utf8");
const searches = fs.readFileSync("convex/ui/searches.ts", "utf8");
const myDay = fs.readFileSync("convex/ui/myDay.ts", "utf8");

ok("the body: words needed, the last 12 messages, two modes only", () => {
  assert.equal(readSearchBody({}).ok, false);
  assert.equal(readSearchBody({ q: "  \n " }).ok, false);
  assert.equal(readSearchBody({ q: "x", mode: "meaning" }).ok, false);
  assert.equal(readSearchBody({ q: "x".repeat(2001) }).ok, false);
  // A project's guidelines ride beside the words (28 Nov 2026), trimmed and capped, never required.
  const g = readSearchBody({ q: "accountant", guide: "  Colombo only, CIMA a must  " });
  assert.ok(g.ok && g.body.guide === "Colombo only, CIMA a must");
  const ng = readSearchBody({ q: "accountant", guide: 5 });
  assert.ok(ng.ok && ng.body.guide === undefined);
  const lg = readSearchBody({ q: "accountant", guide: "x".repeat(5000) });
  assert.ok(lg.ok && lg.body.guide?.length === 2000);
  const many = readSearchBody({ q: Array.from({ length: 20 }, (_, i) => `turn ${i}`).join("\n") });
  assert.ok(many.ok && many.body.q.split("\n").length === MAX_TURNS && many.body.q.endsWith("turn 19"));
  const b = readSearchBody({ q: "SAP consultants\n\nin Colombo", mode: "boolean", full: true });
  assert.deepEqual(b, { ok: true, body: { q: "SAP consultants\nin Colombo", mode: "boolean", full: true } });
  assert.equal((readSearchBody({ q: "x", full: "yes" }) as { body: { full: boolean } }).body.full, false);
});

ok("one person: their CV counts only when the file is there", () => {
  const c = { id: "c1", fullName: "Nimal Perera", currentTitle: "Accountant", currentEmployer: "Hayleys", location: "Colombo", totalExperienceYears: 6, noticePeriodDays: 0, cvFileName: "a.pdf" } as Candidate;
  const p = personOf(c, 81.6, "Six years in audit");
  assert.deepEqual(p, { id: "c1", name: "Nimal Perera", title: "Accountant", company: "Hayleys", city: "Colombo", years: 6, notice: "Immediate", score: 82, why: "Six years in audit", hasCv: true, gender: null, qualification: null, noticeDays: 0 });
  assert.equal(personOf({ ...c, cvFileMissing: true }, null, "").hasCv, false);
  assert.equal(personOf({ ...c, noticePeriodDays: 30, noticePeriod: null }, null, "").notice, "30 days");
});

ok("filter tags ride on a row only when the record holds them", () => {
  const p = personOf({ id: "c2", fullName: "A", industries: ["Banking"], educationInstitution: " University of Colombo ", nationality: "Sri Lankan" } as Candidate, null, "");
  assert.deepEqual([p.industries, p.school, p.nationality], [["Banking"], "University of Colombo", "Sri Lankan"]);
  const bare = personOf({ id: "c3", fullName: "B", industries: [] as string[] } as Candidate, null, "");
  assert.ok(!("industries" in bare) && !("school" in bare) && !("nationality" in bare));
});

ok("a whole address shows as its town, and a near match never scores like a match", () => {
  assert.equal(townOf("No. 39, Isipathana Mawatha, Colombo 05"), "Colombo 05");
  assert.equal(townOf("18/1/4, Karunathilake Road, Nugegoda, Sri Lanka"), "Nugegoda, Sri Lanka");
  assert.equal(townOf("Batticaloa"), "Batticaloa");
  assert.equal(townOf(null), "");
  assert.deepEqual(asNear({ score: 88 }), { score: 39, unsure: true });
  assert.deepEqual(asNear({ score: null }), { score: 20, unsure: true });
});

ok("a new job in the chat starts a new search; a change without a job keeps the old one", () => {
  const titles = (s: string) => (/finance/i.test(s) ? ["head of finance"] : /doctor/i.test(s) ? ["doctor"] : []);
  assert.equal(searchStart(["head of finance, hospital", "only female", "top 10"], titles), 0);
  assert.equal(searchStart(["head of finance, hospital", "only female", "doctors"], titles), 2);
  assert.equal(searchStart(["head of finance", "doctors", "in Kandy"], titles), 1);
  assert.equal(searchStart(["head of finance", "doctors", "head of finance again"], titles), 2);
  assert.ok(route.includes("searchStart(all,"), "the route uses it");
});

ok("the first line never promises more people than the list shows", () => {
  assert.equal(countFits("Here are the top 10 IT Directors.\n- x", 6), "Here are the top 6 IT Directors.\n- x");
  assert.equal(countFits("15 accountants in Jaffna.", 13), "13 accountants in Jaffna.");
  assert.equal(countFits("Only 1 meets everything.", 3), "Only 1 meets everything.");
  assert.equal(countFits("Top 10.", 0), "Top 10.");
  assert.equal(countFits("154 civil engineers with 8+ years.", 60, 154), "154 civil engineers with 8+ years.", "the search's own total stays");
  assert.equal(cleanReply("6 Sales Executives in Kandy. Here are the best 10 by title."), "6 Sales Executives in Kandy.");
  assert.equal(limitAsked("give me all 154 candidates", 200), 154);
  assert.equal(limitAsked("show all of them", 200), 200);
  assert.equal(limitAsked("top 10 accountants", 200), 10);
  // 1 Dec 2026: script edits had turned "\b" into a backspace character, so two word patterns never matched.
  for (const f of ["src/app/api/ui/database/route.ts", "src/lib/chipSearchClient.ts", "src/lib/uiDatabase.ts", "services/chip-search/agent2.ts", "services/chip-search/table.ts"])
    assert.ok(!fs.readFileSync(f, "utf8").includes(String.fromCharCode(8)), `${f} holds a backspace character`);
});

ok("the reply never lists the people the list shows", () => {
  const r = cleanReply("Found 6 operations heads.\n- Here are the top 10 matching profiles:\n1. Director - Browns - 15 yrs\n2. Head of Ops - Outpost\n- 4 have no degree on file\n**Note:** none in Kandy");
  assert.equal(r, "Found 6 operations heads.\n- 4 have no degree on file\nNote: none in Kandy");
  assert.ok(route.includes("const plain = cleanReply;"));
  assert.ok(route.includes("Math.max(askedLimit, 20)") && route.includes("Math.max(askedLimit ?? 0, 20) - rows.length"), "at least 20 shown");
});

ok("narrowing See all stays inside the list and on the page (9 Dec 2026)", () => {
  const read = readSearchBody({ q: "accountants\nonly Colombo", within: ["a", " b ", 3, ""] });
  assert.ok(read.ok && JSON.stringify(read.body.within) === JSON.stringify(["a", "b"]));
  assert.ok(route.includes("keep.has(c.id)") && route.includes("keep.has(h.id)"), "only people already in the list come back");
  const dbView = fs.readFileSync("apps/new-ui/src/app/database/DatabaseView.tsx", "utf8");
  assert.ok(!dbView.includes("setOpenNext"), "the page no longer goes back to the chat");
  assert.ok(dbView.includes("onAsk: live ? (t) => void narrow(seeAll, t)"));
});

ok("CV buttons follow what really opens, and stay as they were when that cannot be asked", () => {
  const rows = [{ id: "a", hasCv: false }, { id: "b", hasCv: true }];
  assert.deepEqual(markCvs(rows, new Set(["a"])), [{ id: "a", hasCv: true }, { id: "b", hasCv: false }]);
  assert.equal(markCvs(rows, null), rows);
  assert.equal(route.split("await withCvs(rows)").length - 1, 5, "every answer with people checks their CVs");
});

ok("the route: sign-in and database.read first, the old engine and desk rules", () => {
  const post = route.slice(route.indexOf("export async function POST"));
  assert.ok(post.indexOf("currentUser()") < post.indexOf('can(user, "database.read")'));
  assert.ok(post.indexOf('can(user, "database.read")') < post.indexOf("primeStore("));
  assert.ok(route.includes("cachedEngineSearch(") && route.includes("quickEngineSearch(") && route.includes("deskCriteria(criteria)"));
  assert.ok(route.includes("keywordRetrieve(booleanTerms(q), 1200)"), "boolean reads every CV holding its words, as the old page");
  assert.ok(route.includes("uiCors(") && !/insert|repo\.(save|add|update)/.test(route), "read only");
});

ok("searches: own rows only, and today's count in my day", () => {
  assert.equal((searches.match(/await who\(ctx\)/g) ?? []).length, 8); // record, remove, recent, turns + projects, saveProject, removeProject, moveChat
  assert.ok(searches.includes('q.eq("userId", w.user._id)'));
  assert.ok(myDay.includes('withIndex("by_user", (q) => q.eq("userId", me).gte("_creationTime", dayStart))'));
  assert.ok(myDay.includes("searchesToday: searches.length"));
});

ok("education chip: read from the words, applied for every role, said on screen", () => {
  assert.equal(educationAsked("Filters: Colombo, female only, Education: NDT"), "NDT");
  assert.equal(educationAsked("Education: CIMA\nFilters: Education: BSc, strong fit"), "BSc");
  assert.equal(educationAsked("Education: any"), null);
  assert.equal(educationAsked("accountants in Kandy"), null);
  const base = { id: "x", name: "A", title: "", company: "", city: "", years: null, notice: null, score: null, why: "", hasCv: true };
  const rows = [
    { ...base, id: "a", qualification: "BSc · NDT Level 2" },
    { ...base, id: "b", qualification: "CIMA" },
    { ...base, id: "c", qualification: null },
  ];
  const got = byEducation(rows, "ndt");
  assert.deepEqual(got.rows.map((r) => r.id), ["a", "c"], "match + nothing on file stay, the rest go");
  assert.match(got.note ?? "", /1 of these have no education on file/);
  assert.equal(byEducation([rows[1]], "NDT").rows.length, 0);
  assert.match(byEducation([rows[1]], "NDT").note ?? "", /Nobody found/);
  assert.match(byEducation([rows[2]], "NDT").note ?? "", /could not be checked/);
  assert.deepEqual(byEducation(rows, null), { rows, note: null });
  // The route narrows on every path a TA's search can take (the query agent is admin-only).
  assert.equal((route.match(/byEducation\(/g) ?? []).length, 4, "agent, chip search, its near matches, old engine");
  assert.ok(route.includes("problem: ed.note"), "the reason reaches the screen");
  assert.ok(route.includes("const want = genderAsked(said);"), "gender words read for every role");
  assert.ok(route.includes("if (want && found.length) {") && !route.includes("agentAns.agent !== 2)"), "the name check runs for both agents");
});

ok("Excel Tables rows read their linked people in one batch", () => {
  const r = fs.readFileSync("src/app/api/ui/links/route.ts", "utf8");
  assert.ok(r.includes("primeStore({ openingId, candidateIds: linked })"));
  assert.equal((r.match(/primeStore\(/g) ?? []).length, 2, "the opening, then one batch for every row's person");
  for (const k of ["gender:", "qualification:", "home:", "noticeDays:"]) assert.ok(r.includes(k), k);
});

ok("every match a page at a time, one row per person, the chat id kept (2 Dec 2026)", () => {
  assert.deepEqual(moreOf([{ id: "a", fit: 80, reason: "r" }, { id: "b", fit: 30, tier: "unconfirmed" }]), [["a", 80, 0, "r"], ["b", 30, 1, ""]]);
  assert.equal(readPage({ q: "x" }), null);
  const page = readPage({ page: [["a", 200, 1, "why"], [5, 1, 0, ""], ["", 1, 0, ""], ...Array.from({ length: 80 }, (_, i) => [`p${i}`, 50, 0, ""])] })!;
  assert.deepEqual(page[0], ["a", 99, 1, "why"]);
  assert.equal(page.length, 81, "82 entries, two of them unusable");
  assert.equal(readPage({ page: Array.from({ length: 300 }, (_, i) => [`p${i}`, 50, 0, ""]) })!.length, 200, "never more than 200 in one request");
  const rows = oneEach([{ name: "Shashika K", company: "Little Lion" }, { name: "shashika k ", company: "Little Lion" }, { name: "Shashika K", company: "Other" }, { name: "", company: "" }, { name: "", company: "" }]);
  assert.equal(rows.length, 4);
  assert.equal((readSearchBody({ q: "x", chatId: "c_1" }) as { body: { chatId?: string } }).body.chatId, "c_1");
  assert.ok(route.includes("readPage(body)") && route.includes("chatId"));
});

ok("See all filters cover everyone found, not the 60 loaded (24 Dec 2026)", () => {
  const someone = (i: number, over: Partial<Person> = {}): Person => ({ id: `c${i}`, name: `Person ${i}`, title: "Executive", company: `Firm ${i}`, city: "Colombo, Sri Lanka", years: 12, notice: Number.NaN, tags: [], score: 99 - (i % 60), why: "", ...over }) as Person;
  const found = Array.from({ length: 1390 }, (_, i) => someone(i, i === 900 ? { city: "Nuwara Eliya, Sri Lanka", years: 5 } : i % 10 === 0 ? { city: "Kandy, Sri Lanka" } : {}));
  const loaded = found.slice(0, 60);
  const rest = moreOf(found.slice(60).map((p) => ({ id: p.id, fit: p.score })));
  // Read the way the page does: batch after batch until none is left.
  const asked = new Set<string>();
  const read: Person[] = [];
  let rounds = 0, requests = 0;
  for (let got = nextBatches(rest, asked); got.length; got = nextBatches(rest, asked)) {
    assert.ok(got.length <= READ_LANES);
    for (const batch of got) {
      assert.equal(readPage({ page: batch })!.length, batch.length, "the server reads the whole batch");
      for (const [id] of batch) { asked.add(id); read.push(found[Number(id.slice(1))]); }
      requests++;
    }
    rounds++;
  }
  assert.deepEqual([requests, rounds], [7, 4], "1,330 people: 7 requests, two at a time");
  const all = everyone(loaded, read, []);
  assert.deepEqual(all.map((p) => p.id), found.map((p) => p.id), "the search's own order, everyone once");
  const eliya = keep({ ...ANY, where: ["Nuwara Eliya"], minYears: 2, maxYears: 8 });
  assert.equal(loaded.filter(eliya).length, 0, "the old fault: nobody in the first 60");
  assert.deepEqual(all.filter(eliya).map((p) => p.id), ["c900"]);
  const kandy = all.filter(keep({ ...ANY, where: ["Kandy"] }));
  assert.equal(kandy.length, 138);
  assert.deepEqual(kandy.map((p) => p.id), found.filter((p) => p.city.startsWith("Kandy")).map((p) => p.id), "filtering never reorders");
  // Repeats, a person already shortlisted, a page loaded by See more after it was read, and unnamed people.
  const twice = everyone(loaded, [found[59], someone(5000, { name: "person 1 ", company: "firm 1" }), found[60], found[61], someone(1, { id: "n1", name: "Unnamed candidate" }), someone(1, { id: "n2", name: "Unnamed candidate" })], ["c61"]);
  assert.deepEqual(twice.slice(60).map((p) => p.id), ["c60", "n1", "n2"]);
});

ok("the number beside a place is what picking it gives (24 Dec 2026)", () => {
  const card = (where: ChipFacts["where"], places: string[]) => ({ gender: null, places, hasSubCountryPlace: !!where?.district, where, level: null, age: null, years: null, noticeDays: null, nationality: null, languages: [], skills: [], quals: [], companyTypes: [], workedIn: [] }) as ChipFacts;
  const p = (city: string) => ({ city, country: null });
  // Live: the card knew only "Sri Lanka", the record said the town. Picked by the filter, missing from the menu.
  const onlyCountry = card({ country: "Sri Lanka", district: null, town: null }, ["Sri Lanka"]);
  assert.deepEqual(whereOfPerson(p("Hatton"), onlyCountry), { country: "Sri Lanka", district: "Nuwara Eliya", town: "Hatton" });
  assert.equal(chipPlaceMatches(p("Hatton"), onlyCountry, "Nuwara Eliya"), true);
  // A card that names the district still wins over the record's words, in both.
  const kandy = card({ country: "Sri Lanka", district: "Kandy", town: null }, ["Kandy", "Sri Lanka"]);
  assert.equal(whereOfPerson(p("Colombo"), kandy).district, "Kandy");
  assert.equal(chipPlaceMatches(p("Colombo"), kandy, "Colombo"), false);
  const view = fs.readFileSync("apps/new-ui/src/app/openings/[id]/DatabaseCvsView.tsx", "utf8");
  assert.ok(view.includes("countOf={(place) => scoped.filter(({ p }) => chipPlaceMatches("), "the menu counts by the filter's own rule");
});

ok("reading everyone for the filters is not a new search and is never saved into the chat (24 Dec 2026)", () => {
  const dbView = fs.readFileSync("apps/new-ui/src/app/database/DatabaseView.tsx", "utf8");
  const fn = dbView.slice(dbView.indexOf("const readRest ="), dbView.indexOf("/** What to ask next"));
  assert.ok(fn.includes("searchLive({ page: rows }, signal)"));
  assert.ok(!/record\(|setThreads|begin\(/.test(fn), "no chat history, and not the chat's Stop button");
});

ok("see all shows full result count; See more with remaining balance lives at the bottom of See all (7 Dec 2026)", () => {
  const dbView = fs.readFileSync("apps/new-ui/src/app/database/DatabaseView.tsx", "utf8");
  const cvsView = fs.readFileSync("apps/new-ui/src/app/openings/[id]/DatabaseCvsView.tsx", "utf8");
  assert.ok(!dbView.includes("not shown yet"), "chat preview no longer shows Show more under the 4 tiles");
  assert.ok(dbView.includes("{total.toLocaleString()}"), "see all tile displays the full search count");
  assert.ok(dbView.includes("total: step ? step.total : turnTotal(allTurn)") && dbView.includes("more: (step ? step.more : allTurn.more)?.length ?? 0"), "See all receives total and remaining count");
  assert.ok(cvsView.includes("remaining`") && cvsView.includes("onClick={search.onMore}"), "See all list renders See more with remaining count after the last result");
});

ok("Database CVs & shared list filters: read candidate chip facts first and fall back cleanly when absent (8 Dec 2026)", () => {
  const basePerson: Person = {
    id: "cand_1",
    name: "Nimali Perera",
    title: "Finance Lead",
    company: "Hayleys",
    city: "Kandy Road, Nugegoda",
    years: 0,
    notice: Number.NaN,
    noticeDays: Number.NaN,
    gender: "Male", // TA-saved record gender wins over chip guess (11 Dec 2026)
    quals: ["Diploma"],
    tags: [],
    score: 84,
  };
  const chip1: ChipFacts = {
    gender: "female",
    places: ["Nugegoda", "Colombo District", "Colombo", "Western Province", "Western", "Sri Lanka"],
    hasSubCountryPlace: true,
    level: 4, // Manager
    age: 31,
    years: 8,
    noticeDays: 14,
    nationality: "Sri Lanka",
    languages: ["English", "Tamil"],
    skills: ["SAP FICO", "IFRS"],
    quals: ["ACCA (qualified)", "MBA"],
    companyTypes: ["Conglomerate", "Big 4 audit firm"],
    workedIn: ["Sri Lanka", "United Arab Emirates"],
  };
  const facts = new Map<string, ChipFacts>([["cand_1", chip1]]);
  const withF = (patch: Partial<Filters>, listsPatch: Partial<Filters["lists"]> = {}): Filters => ({
    ...ANY,
    ...patch,
    lists: { ...ANY.lists, ...listsPatch },
  });

  // District pick "Colombo" matches Nugegoda via chip.places; "Kandy" does NOT match "Kandy Road, Nugegoda"!
  assert.equal(keep(withF({ where: ["Colombo"] }), "Sri Lanka", facts)(basePerson), true);
  assert.equal(keep(withF({ where: ["Nugegoda"] }), "Sri Lanka", facts)(basePerson), true);
  assert.equal(keep(withF({ where: ["Kandy"] }), "Sri Lanka", facts)(basePerson), false);

  // Colombo neighbourhood pick ("Bambalapitiya") matches someone whose card resolved lk-colombo ("Colombo") when their record city names Bambalapitiya, and excludes Colombo 07.
  const colomboCardFacts = new Map<string, ChipFacts>([[
    "cand_1",
    { ...chip1, places: ["Colombo", "Colombo District", "Western Province", "Western", "Sri Lanka"], hasSubCountryPlace: true },
  ]]);
  assert.equal(keep(withF({ where: ["Bambalapitiya"] }), "Sri Lanka", colomboCardFacts)({ ...basePerson, city: "Bambalapitiya, Colombo 04" }), true);
  assert.equal(keep(withF({ where: ["Bambalapitiya"] }), "Sri Lanka", colomboCardFacts)({ ...basePerson, city: "Colombo 07" }), false);

  // useChipFacts tracks inFlight + done separately so StrictMode or See-more idKey growth never drops an in-flight batch.
  const cvsView = fs.readFileSync("apps/new-ui/src/app/openings/[id]/DatabaseCvsView.tsx", "utf8");
  assert.ok(cvsView.includes("inFlight: new Set()") && cvsView.includes("done: new Set()") && !cvsView.includes("let cancelled = false"), "useChipFacts preserves in-flight batches across StrictMode and pagination");

  // Country-only chip ("c-LK" -> hasSubCountryPlace: false) falls back to placeMatches on record city.
  const countryOnlyFacts = new Map<string, ChipFacts>([[
    "cand_1",
    { ...chip1, places: ["Sri Lanka"], hasSubCountryPlace: false },
  ]]);
  assert.equal(keep(withF({ where: ["Colombo"] }), "Sri Lanka", countryOnlyFacts)({ ...basePerson, city: "Nugegoda, Sri Lanka" }), true);
  // ...but a street named Colombo Road in another district is not Colombo (9 Dec 2026).
  assert.equal(keep(withF({ where: ["Colombo"] }), "Sri Lanka", countryOnlyFacts)({ ...basePerson, city: "No 5, Colombo Road, Kurunegala" }), false);

  // Record gender wins over chip guess; chip fills in when record gender is missing (11 Dec 2026).
  assert.equal(keep(withF({ gender: "Male" }), "Sri Lanka", facts)(basePerson), true);
  assert.equal(keep(withF({ gender: "Female" }), "Sri Lanka", facts)(basePerson), false);
  assert.equal(keep(withF({ gender: "Female" }), "Sri Lanka", facts)({ ...basePerson, gender: undefined }), true);
  assert.equal(keep(withF({ gender: "Male" }), "Sri Lanka", facts)({ ...basePerson, gender: undefined }), false);

  // Level matches 9-step CHIP_LEVELS + "Level not known".
  assert.equal(CHIP_LEVELS.length, 10);
  assert.equal(keep(withF({ pending: { level: ["Manager"] } }), "Sri Lanka", facts)(basePerson), true);
  assert.equal(keep(withF({ pending: { level: ["Senior Manager"] } }), "Sri Lanka", facts)(basePerson), false);
  assert.equal(keep(withF({ pending: { level: ["Level not known"] } }), "Sri Lanka", new Map())(basePerson), true);

  // Age bands: multi-select + "Age not known" (null age stays out unless "Age not known" is ticked).
  assert.equal(AGE_BANDS.length, 5);
  assert.equal(keep(withF({ pending: { age: ["25 – 35"] } }), "Sri Lanka", facts)(basePerson), true);
  assert.equal(keep(withF({ pending: { age: ["36 – 45"] } }), "Sri Lanka", facts)(basePerson), false);
  const noAgeFacts = new Map<string, ChipFacts>([["cand_1", { ...chip1, age: null }]]);
  assert.equal(keep(withF({ pending: { age: ["25 – 35"] } }), "Sri Lanka", noAgeFacts)(basePerson), false);
  assert.equal(keep(withF({ pending: { age: ["25 – 35", "Age not known"] } }), "Sri Lanka", noAgeFacts)(basePerson), true);

  // Languages, Qualifications, Company type, Worked in, Skills, Experience & Notice from chip.
  assert.equal(keep(withF({}, { languages: ["Tamil"] }), "Sri Lanka", facts)(basePerson), true);
  assert.equal(keep(withF({}, { languages: ["French"] }), "Sri Lanka", facts)(basePerson), false);
  assert.equal(keep(withF({}, { qualifications: ["ACCA (qualified)"] }), "Sri Lanka", facts)(basePerson), true);
  assert.equal(keep(withF({}, { qualifications: ["ACCA (part qualified)"] }), "Sri Lanka", facts)(basePerson), false);
  assert.equal(keep(withF({}, { companyTypes: ["Big 4 audit firm"] }), "Sri Lanka", facts)(basePerson), true);
  assert.equal(keep(withF({}, { companyTypes: ["Hotel / hospitality group"] }), "Sri Lanka", facts)(basePerson), false);
  assert.equal(keep(withF({}, { workedIn: ["United Arab Emirates"] }), "Sri Lanka", facts)(basePerson), true);
  assert.equal(keep(withF({}, { workedIn: ["Qatar"] }), "Sri Lanka", facts)(basePerson), false);
  assert.equal(keep(withF({}, { skills: ["sap fico"] }), "Sri Lanka", facts)(basePerson), true);
  assert.equal(keep(withF({ minYears: 6 }), "Sri Lanka", facts)(basePerson), true);
  assert.equal(keep(withF({ notice: "0-14" }), "Sri Lanka", facts)(basePerson), true);
  assert.equal(keep(withF({ notice: "0-7" }), "Sri Lanka", facts)(basePerson), false);

  // LinkedIn Job & Scoops application rows resolve chip facts via candidateId.
  const appRow: Person = { ...basePerson, id: "app_99", candidateId: "cand_1" };
  assert.equal(keep(withF({}, { companyTypes: ["Big 4 audit firm"] }), "Sri Lanka", facts)(appRow), true);

  // Without chip facts, gender, location and qualifications fall back cleanly to the record.
  assert.equal(keep(withF({ gender: "Male", where: ["Colombo"] }, { qualifications: ["Diploma"] }), "Sri Lanka", new Map())(basePerson), true);

  // Bookkeeping: readFilters drops old Figma level labels and migrates legacy education & 35-45 age band; countOf & chipsOf include new keys.
  const migrated = readFilters(JSON.stringify({
    education: "MBA",
    pending: { level: ["Mid-level", "Manager"], age: ["35 – 45"], languages: ["Sinhala"] },
  }));
  assert.deepEqual(migrated.pending.level, ["Manager"]);
  assert.deepEqual(migrated.pending.age, ["36 – 45"]);
  assert.deepEqual(migrated.lists.qualifications, ["MBA"]);
  assert.deepEqual(migrated.lists.languages, ["Sinhala"]);
  assert.equal(countOf(migrated), 4);
  const chipLabels = chipsOf(migrated, () => {}).map((c) => c.label);
  assert.ok(chipLabels.includes("Level: Manager") && chipLabels.includes("Age: 36 – 45") && chipLabels.includes("Qualifications: MBA") && chipLabels.includes("Languages: Sinhala"));
  assert.deepEqual(valuesOf("companyTypes", basePerson, chip1), ["Conglomerate", "Big 4 audit firm"]);
});

ok("Location and Nationality: one value per level, nationality decides Local / Expat (9 Dec 2026)", () => {
  const person = { id: "c1", name: "A", title: "Accountant", company: "Firm", city: "Kelaniya, Colombo", years: 3, notice: 1, noticeDays: 30, gender: "", tags: [], score: 70 } as unknown as Person;
  const chip = (where: ChipFacts["where"], nationality: string | null, places: string[] = []): ChipFacts =>
    ({ gender: null, places, hasSubCountryPlace: true, where, level: null, age: null, years: null, noticeDays: null, nationality, languages: [], skills: [], quals: [], companyTypes: [], workedIn: [] });
  const one = (c: ChipFacts) => new Map([["c1", c]]);
  const f = (patch: Partial<Filters>, lists: Partial<Filters["lists"]> = {}): Filters => ({ ...ANY, ...patch, lists: { ...ANY.lists, ...lists } });
  const gampaha = chip({ country: "Sri Lanka", district: "Gampaha", town: "Kelaniya" }, "Sri Lanka", ["Kelaniya", "Gampaha", "Colombo"]);
  const nugegoda = chip({ country: "Sri Lanka", district: "Colombo", town: "Nugegoda" }, "India");
  // A Colombo pick is the district field, exactly: a Gampaha person whose old place words said Colombo stays out.
  assert.equal(keep(f({ where: ["Colombo"] }), "Sri Lanka", one(gampaha))(person), false);
  assert.equal(keep(f({ where: ["Gampaha"] }), "Sri Lanka", one(gampaha))(person), true);
  assert.equal(keep(f({ where: ["Colombo"] }), "Sri Lanka", one(nugegoda))(person), true);
  assert.equal(keep(f({ where: ["Nugegoda"] }), "Sri Lanka", one(nugegoda))(person), true);
  assert.equal(keep(f({ where: ["Sri Lanka"] }), "Sri Lanka", one(nugegoda))(person), true);
  assert.equal(keep(f({ where: ["India"] }), "Sri Lanka", one(nugegoda))(person), false);
  // An Indian living in Colombo is an expat for a Sri Lanka job; a Sri Lankan in Dubai is local.
  assert.equal(keep(f({}, { nationality: ["Expat"] }), "Sri Lanka", one(nugegoda))(person), true);
  assert.equal(keep(f({}, { nationality: ["Local"] }), "Sri Lanka", one(nugegoda))(person), false);
  const dubaiLankan = chip({ country: "United Arab Emirates", district: "Dubai", town: "Dubai" }, "Sri Lanka");
  assert.equal(keep(f({}, { nationality: ["Local"] }), "Sri Lanka", one(dubaiLankan))(person), true);
  // No nationality on file: where they live stands in.
  const unknown = chip({ country: "Sri Lanka", district: "Colombo", town: null }, null);
  assert.equal(keep(f({}, { nationality: ["Local"] }), "Sri Lanka", one(unknown))(person), true);
  // A named nationality needs that nationality; the tags are nationalities only, never where they live.
  assert.equal(keep(f({}, { nationality: ["Indian"] }), "Sri Lanka", one(nugegoda))(person), true);
  assert.equal(keep(f({}, { nationality: ["Indian"] }), "Sri Lanka", one(unknown))(person), false);
  assert.deepEqual(valuesOf("nationality", person, nugegoda), ["Indian"]);
  assert.deepEqual(valuesOf("nationality", { ...person, country: "Sri Lanka" } as Person, unknown), []);
  // Saved filters keep several nationality picks and migrate legacy country picks out of `where` into `countries`.
  assert.deepEqual(readFilters(JSON.stringify({ lists: { nationality: ["Expat", "Indian"] } })).lists.nationality, ["Expat", "Indian"]);
  const split = readFilters(JSON.stringify({ where: ["Sri Lanka", "Colombo"] }));
  assert.deepEqual(split.countries, ["Sri Lanka"]);
  assert.deepEqual(split.where, ["Colombo"]);
  assert.equal(countOf(split), 2);
  assert.ok(chipsOf(split, () => {}).some((c) => c.label === "Country: Sri Lanka"));
  // Country AND District/City: Country = Sri Lanka keeps country-only c-LK; adding Colombo excludes Kalutara and c-LK.
  const countryOnlyLk = chip({ country: "Sri Lanka", district: null, town: null }, "Sri Lanka");
  const barePerson = { ...person, city: "Sri Lanka", country: "Sri Lanka" } as Person;
  assert.equal(keep(f({ countries: ["Sri Lanka"] }), "Sri Lanka", one(countryOnlyLk))(barePerson), true);
  assert.equal(keep(f({ countries: ["Sri Lanka"], where: ["Colombo"] }), "Sri Lanka", one(countryOnlyLk))(barePerson), false);
  assert.equal(keep(f({ countries: ["Sri Lanka"], where: ["Colombo"] }), "Sri Lanka", one(gampaha))(person), false);
  assert.equal(keep(f({ countries: ["Sri Lanka"], where: ["Colombo"] }), "Sri Lanka", one(nugegoda))(person), true);
  assert.equal(keep(f({ countries: ["United Arab Emirates"], where: ["Dubai"] }), "Sri Lanka", one(dubaiLankan))(person), true);
  assert.equal(keep(f({ countries: ["United Arab Emirates"], where: ["Colombo"] }), "Sri Lanka", one(nugegoda))(person), false);
});

console.log(`\n${n} passed, 0 failed`);
