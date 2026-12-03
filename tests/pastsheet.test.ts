/** The Master Sheet shows old lists without anyone's link or number. Made-up rows only. */
import assert from "node:assert/strict";
import { hide, matchOf, overviewOf, pageOf } from "../convex/ui/masterSheetRules";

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

console.log("past sheet: ok");
