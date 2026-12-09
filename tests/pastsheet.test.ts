/** The Master Sheet shows old lists without anyone's link or number. Made-up rows only. */
import assert from "node:assert/strict";
import { cleanDetails, colomboDayStart, hide, matchOf, outcomeOf, overviewOf, pageOf, whyOf } from "../convex/ui/masterSheetRules";

for (const secret of ["077 123 4567", "+94-77-1234567", "(011) 234 5678", "someone@example.com", "https://www.linkedin.com/in/a-b", "lk.linkedin.com/in/a-b"]) {
  const out = hide(`Call ${secret} later`) ?? "";
  assert.ok(!/\d{3}|@|linkedin/i.test(out) && out.startsWith("Call") && out.endsWith("later"), `${secret} -> ${out}`);
}
assert.equal(hide("Notice 1 month, 5-6 years, salary 250,000 in 2023"), "Notice 1 month, 5-6 years, salary 250,000 in 2023", "ordinary numbers stay");
assert.equal(hide("  "), undefined);
assert.equal(hide(undefined), undefined);

assert.equal(matchOf("finance manager", "Senior Finance Manager", "Acme"), 2);
assert.equal(matchOf("acme finance", "Finance Manager", "Acme"), 2);
assert.equal(matchOf("finance manager", "Finance Executive", "Acme"), 1, "similar work");
assert.equal(matchOf("finance manager", "HR Manager", "Acme"), 0, "'manager' alone is not similar");
assert.equal(matchOf("", "Anything", undefined), 2, "no words: every list");

for (const kept of ["03/01/2023", "03/01/2023 04/01/2023", "2019 - 2023", "2023-01-05"]) assert.equal(hide(`Called ${kept}`), `Called ${kept}`, "dates stay");

assert.deepEqual(pageOf([1, 2, 3, 4, 5], 2, 2), { rows: [3, 4], page: 2, pages: 3, total: 5 });
assert.equal(pageOf([1, 2, 3], 99, 2).page, 2, "never past the last page");
assert.deepEqual(pageOf([], undefined, 10), { rows: [], page: 1, pages: 1, total: 0 });

const seen = overviewOf([
  { client: "Acme", position: "Finance Manager", year: 2023, peopleCount: 10, status: "ok" },
  { client: "acme", position: "HR Manager", year: 2025, peopleCount: 4, status: "check" },
  { peopleCount: 1, status: "ok" },
]);
assert.deepEqual([seen.lists, seen.people, seen.clients, seen.check], [3, 15, 1, 1]);
assert.deepEqual(seen.byYear.map((y) => y.name), ["2023", "2025", "No year"]);
assert.deepEqual(seen.topClients[0], { name: "Acme", lists: 2, people: 14 });

// Why a list matched, in words.
assert.deepEqual(whyOf("finance manager", "Finance Manager", "Acme").why, "Same position");
const near = whyOf("finance manager", "Finance Executive", "Acme");
assert.equal(near.match, 1);
assert.equal(near.why, "Similar: finance");
assert.ok(whyOf("financial controller finance", "Finance Controller", undefined).rank >= 1);
assert.equal(whyOf("finance manager", "HR Manager", "Acme").match, 0);

// What happened, read from old comments. Unclear is never guessed.
assert.equal(outcomeOf("Not interested, happy where he is"), "not");
assert.equal(outcomeOf("Interested, asked to call after 5"), "interested");
assert.equal(outcomeOf("No answer x3"), "noAnswer");
assert.equal(outcomeOf("Switched off"), "noAnswer");
assert.equal(outcomeOf("CV received 03/01/2023"), "cv");
assert.equal(outcomeOf(undefined, [{ v: "sent the CV" }]), "cv", "other cells count too");
assert.equal(outcomeOf("Called"), "unknown");
assert.equal(outcomeOf(undefined), "unknown");

// The old cells shown: junk columns and ticks gone, numbers hidden, dates kept.
assert.deepEqual(
  cleanDetails([
    { tab: "L1", k: "Linkedin-1", v: "Yes" },
    { tab: "L1", k: "S/No", v: "4" },
    { tab: "L1", k: "calls_1", v: "03/01/2023" },
    { tab: "L1", k: "Mutuals", v: "077 123 4567" },
    { tab: "L1", k: "Notice", v: "1 month" },
    { tab: "L1", k: "Profile", v: "https://www.linkedin.com/in/a" },
  ]),
  [
    { tab: "L1", k: "Calls 1", v: "03/01/2023" },
    { tab: "L1", k: "Notice", v: "1 month" },
  ],
);

// The day starts at midnight in Colombo.
assert.equal(colomboDayStart(Date.parse("2026-12-03T18:29:00Z")), Date.parse("2026-12-02T18:30:00Z"));
assert.equal(colomboDayStart(Date.parse("2026-12-03T18:31:00Z")), Date.parse("2026-12-03T18:30:00Z"));

console.log("past sheet: ok");

// The Master sheet file view (9 Dec): one tab as a table, empty columns dropped. Made-up rows.
import { sheetRows } from "../convex/ui/masterSheetRules";
const t1 = sheetRows([
  { name: "Sample One", url: "https://linkedin.com/in/sample-one", comment: "interested", extra: [{ tab: "L1", k: "Call 1", v: "12 Mar" }, { tab: "L2", k: "Other tab", v: "x" }] },
  { name: "Sample Two", extra: [{ tab: "L1", k: "Call 1", v: "13 Mar" }, { tab: "L1", k: "Call 2", v: "14 Mar" }] },
], "L1");
assert.deepEqual(t1.columns, ["Name", "LinkedIn", "Call 1", "Call 2", "Comment"]);
assert.deepEqual(t1.rows[1], ["Sample Two", "", "13 Mar", "14 Mar", ""]);
console.log("sheetRows ok");
