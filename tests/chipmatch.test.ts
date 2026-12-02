/**
 * Database matches from the chip search (2 Dec 2026, step 2): the answer's
 * order kept, one 0-99 scale, one reason per row, nobody already on the
 * opening, nobody twice, and the read-only preview wired the safe way.
 */
import fs from "node:fs";
import { bandScore, chipMatchRows, chipScore, CHIP_MATCH_SHOWN } from "../convex/lib/search/chipMatch";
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
ok("saves nothing: no mutation, no db write", !/runMutation|internalMutation|ctx\.db\.(insert|patch|replace|delete)/.test(src));
ok("bounded reads", (src.match(/\.take\(MAX_ROWS\)/g) ?? []).length === 3 && !/\.collect\(\)/.test(src));
ok("a time limit on the call", /AbortController/.test(src) && /WAIT_MS/.test(src));
ok("the service address can be changed without a release", /C141_CHIP_SEARCH_URL/.test(src));
ok("compare only runs as a dry run (no backup, no writes)", /dryRun: v\.literal\(true\)/.test(src));
ok("compare reads at most 10 openings, a few at a time, no extra action slots", /COMPARE_MAX_OPENINGS = 10/.test(src) && /COMPARE_AT_ONCE = 3/.test(src) && !/runAction/.test(src));
ok("the comparison shows no names, phones or emails", !/fullName|\.phone|\.email/.test(src.slice(src.indexOf("peopleBrief"))));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
