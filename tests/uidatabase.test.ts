/**
 * The new UI's Database chat on the old server (Part 3 of Ask AURA, 20 Nov):
 * what the browser may send, how one person is shown, and that the route runs
 * the old search's engine and desk rules after sign-in and database.read.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { Candidate } from "../src/data/types";
import { limitAsked } from "../src/lib/chipSearchClient";
import { MAX_TURNS, moreOf, oneEach, readPage, byEducation, educationAsked, markCvs, personOf, readSearchBody, asNear, townOf, searchStart, countFits, cleanReply } from "../src/lib/uiDatabase";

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

ok("CV buttons follow what really opens, and stay as they were when that cannot be asked", () => {
  const rows = [{ id: "a", hasCv: false }, { id: "b", hasCv: true }];
  assert.deepEqual(markCvs(rows, new Set(["a"])), [{ id: "a", hasCv: true }, { id: "b", hasCv: false }]);
  assert.equal(markCvs(rows, null), rows);
  assert.equal(route.split("await withCvs(rows)").length - 1, 4, "every answer with people checks their CVs");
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
  assert.ok(page.length <= 60);
  const rows = oneEach([{ name: "Shashika K", company: "Little Lion" }, { name: "shashika k ", company: "Little Lion" }, { name: "Shashika K", company: "Other" }, { name: "", company: "" }, { name: "", company: "" }]);
  assert.equal(rows.length, 4);
  assert.equal((readSearchBody({ q: "x", chatId: "c_1" }) as { body: { chatId?: string } }).body.chatId, "c_1");
  assert.ok(route.includes("readPage(body)") && route.includes("chatId"));
});

ok("see all shows full result count; See more with remaining balance lives at the bottom of See all (7 Dec 2026)", () => {
  const dbView = fs.readFileSync("apps/new-ui/src/app/database/DatabaseView.tsx", "utf8");
  const cvsView = fs.readFileSync("apps/new-ui/src/app/openings/[id]/DatabaseCvsView.tsx", "utf8");
  assert.ok(!dbView.includes("not shown yet"), "chat preview no longer shows Show more under the 4 tiles");
  assert.ok(dbView.includes("{total.toLocaleString()}"), "see all tile displays the full search count");
  assert.ok(dbView.includes("total: turnTotal(allTurn)") && dbView.includes("more: allTurn.more?.length ?? 0"), "See all receives total and remaining count");
  assert.ok(cvsView.includes("remaining`") && cvsView.includes("onClick={search.onMore}"), "See all list renders See more with remaining count after the last result");
});

console.log(`\n${n} passed, 0 failed`);
