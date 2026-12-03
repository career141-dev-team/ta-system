/** The Master Sheet shows old lists without anyone's link or number. Made-up rows only. */
import assert from "node:assert/strict";
import { hide, matchOf } from "../convex/ui/masterSheetRules";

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

console.log("past sheet: ok");
