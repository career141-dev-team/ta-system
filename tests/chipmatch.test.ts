/**
 * Database matches from the chip search (2 Dec 2026, step 2): the answer's
 * order kept, one 0-99 scale, one reason per row, nobody already on the
 * opening, nobody twice, and the read-only preview wired the safe way.
 */
import fs from "node:fs";
import { bandScore, chipMatchRows, chipScore, deskFlag, CHIP_MATCH_SHOWN, DESK_WINDOW_MS } from "../convex/lib/search/chipMatch";
import { needsRefill, stillRunning, RUN_FRESH_MS } from "../convex/matching/startMatch";
import { chipScore as chatScore } from "../src/lib/chipSearchClient";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); }
  else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};

console.log("the score");
ok("rank 0-450 as 1-99", chipScore(0) === 1 && chipScore(200) === 50 && chipScore(396) === 99 && chipScore(450) === 99);
ok("the Database chat uses the same rule", chatScore(300) === chipScore(300));

console.log("the rows");
const hits = [
  { id: "a", score: 380, why: ["Finance Manager now", "Kandy"], ai: 2, aiWhy: "Finance manager at an apparel firm in Kandy" },
  { id: "b", score: 390, why: ["Accountant now"], ai: 1, aiWhy: "" },
  { id: "c", score: 300, why: [], ai: 2, aiWhy: "" },
  { id: "a", score: 380, why: [], ai: 2, aiWhy: "again" },
  { id: "d", score: 290, why: ["Head of Finance"], ai: null },
  { id: "x", score: 400, why: [], ai: 0, aiWhy: "wrong job" },
  { id: "", score: 100 },
];
const rows = chipMatchRows(hits, new Set(["d"]));
ok("order kept as the search gave it (b scores higher but stays second)", rows.map((r) => r.cvId).join(",") === "a,b,c", rows.map((r) => r.cvId).join(","));
ok("excluded, repeated, removed and empty ids left out", !rows.some((r) => ["d", "x", ""].includes(r.cvId)) && rows.filter((r) => r.cvId === "a").length === 1);
ok("AI reason first", rows[0].reason === "Finance manager at an apparel firm in Kandy");
ok("else the search's why", rows[1].reason === "Accountant now");
ok("else a plain fallback", rows[2].reason === "Matched by job title");
ok("verdicts", rows[0].verdict === "call" && rows[1].verdict === "maybe");
ok("unchecked when the AI did not read them", chipMatchRows([{ id: "d", score: 290, ai: null }])[0].verdict === "unchecked");
ok("scores by verdict, never higher than the row above", rows[0].overallScore === 98 && rows[1].overallScore === 69 && rows[2].overallScore === 69, rows.map((r) => r.overallScore).join(","));
ok("bands: call 70-99, maybe 50-69, unchecked 1-49", bandScore("call", 0) === 70 && bandScore("call", 450) === 99 && bandScore("maybe", 0) === 50 && bandScore("maybe", 450) === 69 && bandScore("unchecked", 0) === 1 && bandScore("unchecked", 450) === 49);
ok("a call with a missed title still reads 70+, not 1 (Head of Technical & Product Development, 2 Dec)", chipMatchRows([{ id: "t1", score: 4, ai: 2 }, { id: "t2", score: 2, ai: 2 }]).every((r) => r.overallScore >= 70));
ok("every call above every maybe", (() => { const r = chipMatchRows([{ id: "c", score: 10, ai: 2 }, { id: "m", score: 440, ai: 1 }]); return r[0].overallScore >= 70 && r[1].overallScore < 70; })());
ok("numbers never go up down the list", chipMatchRows(Array.from({ length: 40 }, (_, i) => ({ id: `q${i}`, score: (i * 37) % 400, ai: i % 3 ? 1 : 2 }))).every((r, i, a) => i === 0 || r.overallScore <= a[i - 1].overallScore));
const many = Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, score: 300 - i, ai: 1 }));
ok("30 kept by default", chipMatchRows(many).length === CHIP_MATCH_SHOWN && CHIP_MATCH_SHOWN === 30);
ok("max respected", chipMatchRows(many, new Set(), 5).length === 5);
ok("nothing found = empty", chipMatchRows([]).length === 0);

console.log("the preview action");
const src = fs.readFileSync(new URL("../convex/matching/chipMatch.ts", import.meta.url), "utf8");
ok("internal only (nothing public)", !/\b(query|mutation|action)\(\{/.test(src.replace(/internal(Query|Mutation|Action)\(\{/g, "")));
ok("only the run writes, and only through saveReverseMatchResults", (src.match(/runMutation\(/g) ?? []).length === 2 && (src.match(/runMutation\(internal\.jobs\.jobs\.saveReverseMatchResults/g) ?? []).length === 2 && !/internalMutation|ctx\.db\.(insert|patch|replace|delete)/.test(src));
ok("a failed run keeps the last good list (status error, old results)", /results: job\?\.reverseMatchResults \?\? \[\], status: "error"/.test(src));
ok("bounded reads", (src.match(/\.take\(MAX_ROWS\)/g) ?? []).length === 3 && !/\.collect\(\)/.test(src));
ok("a time limit on the call", /AbortController/.test(src) && /WAIT_MS/.test(src));
ok("the service address can be changed without a release", /C141_CHIP_SEARCH_URL/.test(src));
ok("compare only runs as a dry run (no backup, no writes)", /dryRun: v\.literal\(true\)/.test(src));
ok("compare reads at most 10 openings, a few at a time, no extra action slots", /COMPARE_MAX_OPENINGS = 10/.test(src) && /COMPARE_AT_ONCE = 3/.test(src) && !/runAction/.test(src));
ok("the comparison shows no names, phones or emails", !/fullName|\.phone|\.email/.test(src.slice(src.indexOf("export const peopleBrief"), src.indexOf("const compareInputsRef"))));

console.log("the desk's warnings (kept on the list, tagged - owner, 2 Dec 2026)");
const NOW = Date.UTC(2026, 11, 2);
const ago = (days: number) => NOW - days * 86_400_000;
ok("no applications, no warning", deskFlag([], "c1", NOW) === null);
ok("an offer out anywhere", deskFlag([{ stage: "offer", at: ago(400), client: "c9", jobTitle: "CFO" }], "c1", NOW) === "Offer out on CFO");
ok("rejected by THIS client lately", /^Rejected by this client on /.test(deskFlag([{ stage: "rejected", at: ago(30), client: "c1", jobTitle: "Accountant" }], "c1", NOW) ?? ""));
ok("rejected by another client: no warning", deskFlag([{ stage: "rejected", at: ago(30), client: "c2", jobTitle: "Accountant" }], "c1", NOW) === null);
ok("rejected by this client over six months ago: no warning", deskFlag([{ stage: "rejected", at: NOW - DESK_WINDOW_MS - 1, client: "c1", jobTitle: "x" }], "c1", NOW) === null);
ok("placed lately", /^Placed on Manager on /.test(deskFlag([{ stage: "placed", at: ago(10), client: "c3", jobTitle: "Manager" }], "c1", NOW) ?? ""));
ok("an offer outranks the rest", deskFlag([{ stage: "placed", at: ago(10), client: "c3", jobTitle: "A" }, { stage: "offer", at: ago(1), client: "c4", jobTitle: "B" }], "c1", NOW) === "Offer out on B");
ok("no client on the opening: no rejected warning", deskFlag([{ stage: "rejected", at: ago(5), client: null, jobTitle: "x" }], null, NOW) === null);

console.log("one run at a time, every trigger through one start");
const T = Date.parse("2026-12-02T07:00:00Z");
ok("a fresh run is left to finish", stillRunning({ reverseMatchStatus: "running", reverseMatchedAt: new Date(T - 60_000).toISOString() }, T));
ok("a run older than the watchdog limit is not waited for", !stillRunning({ reverseMatchStatus: "running", reverseMatchedAt: new Date(T - RUN_FRESH_MS - 1).toISOString() }, T));
ok("done or error is not running", !stillRunning({ reverseMatchStatus: "done", reverseMatchedAt: new Date(T).toISOString() }, T) && !stillRunning({ reverseMatchStatus: "error" }, T));
const jobsSrc = fs.readFileSync(new URL("../convex/jobs/jobs.ts", import.meta.url), "utf8");
const reqSrc = fs.readFileSync(new URL("../convex/ta/requirements.ts", import.meta.url), "utf8");
const startSrc = fs.readFileSync(new URL("../convex/matching/startMatch.ts", import.meta.url), "utf8");
const dbMatchSrc = fs.readFileSync(new URL("../src/lib/dbMatch.ts", import.meta.url), "utf8");
ok("refill: approved and empty", needsRefill({ jdStatus: "approved", reverseMatchResults: [] }, T) && needsRefill({ jdStatus: "approved" }, T));
ok("refill: approved, last run failed, even with an old list", needsRefill({ jdStatus: "approved", reverseMatchStatus: "error", reverseMatchResults: [1] }, T));
ok("refill: not a JD in draft, not a running one, not a done list", !needsRefill({ jdStatus: "draft" }, T) && !needsRefill({ jdStatus: "approved", reverseMatchStatus: "running", reverseMatchedAt: new Date(T - 1000).toISOString() }, T) && !needsRefill({ jdStatus: "approved", reverseMatchStatus: "done", reverseMatchResults: [1] }, T));
ok("refill is a dry run unless told, spaced, at most 40", /if \(!dryRun\)/.test(startSrc) && /REFILL_MAX = 40/.test(startSrc) && /REFILL_GAP_MS = 20_000/.test(startSrc));
ok("jobs.ts starts no engine itself (publish + trigger go through startMatch)", !/runAfter\(0, internal\.matching\.agent2\.runReverseMatch/.test(jobsSrc) && (jobsSrc.match(/startMatch\(ctx/g) ?? []).length === 2);
ok("the backend starts matching after an approved JD's details are read, and when reading fails", (reqSrc.match(/jdStatus === "approved"\) await startMatch/g) ?? []).length === 2);
ok("the chip search is the default engine, the old one only by setting", /row\?\.value === "old" \? "old" : "chip"/.test(startSrc));
ok("the old app keeps the three tagged kinds", /TAGGED_NOT_DROPPED = new Set\(\["client_rejected", "offer_out", "recently_placed"\]\)/.test(dbMatchSrc) && (dbMatchSrc.match(/!TAGGED_NOT_DROPPED\.has\(why\)/g) ?? []).length === 2);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
