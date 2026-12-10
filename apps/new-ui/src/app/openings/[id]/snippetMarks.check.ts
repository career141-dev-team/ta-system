// node "src/app/openings/[id]/snippetMarks.check.ts"
import assert from "node:assert/strict";
import { mark, plain, replace, runs, has } from "./snippetMarks.ts";

const req = "Lead and oversee procurement and finance.";
const b = mark(req, "b", true, "lead and oversee");
assert.equal(b, "**Lead and oversee** procurement and finance.");
assert.equal(plain(b), req);
assert.equal(mark(b, "b", false, "Lead and oversee"), req); // click bold again: off
assert.equal(mark(b, "u", true, "oversee"), "**Lead and __oversee__** procurement and finance.");
assert.deepEqual(runs(mark(b, "u", true, "oversee")).map((r) => [r.t, r.b, r.u]), [["Lead and ", true, false], ["oversee", true, true], [" procurement and finance.", false, false]]);
assert.equal(mark("Apparel", "b", true), "**Apparel**");
assert.equal(replace(b, "oversee", "run"), "**Lead and run** procurement and finance.");
assert.ok(has(b, "OVERSEE") && !has(b, "sales"));
console.log("snippetMarks: ok");
