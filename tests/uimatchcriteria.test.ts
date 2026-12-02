/**
 * AURA's "What we match candidates on", edited by hand (1 Dec 2026, meeting 4.1):
 * what is shown, what is sent, and the door it goes through.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { changesOf, draftOf, realRequirements } from "../apps/new-ui/src/app/openings/[id]/jdCriteria";

let n = 0;
const ok = (l: string, f: () => void) => { f(); n++; console.log(`  ok   ${l}`); };
const fresh = { seniority: "mid_level", yearsMin: 2, requiredSkills: [], status: null, locked: [] };
const read = { seniority: "manager", yearsMin: 5, yearsMax: 8, requiredSkills: ["SAP"], niceToHave: ["CIMA"], status: "extracted", locked: [] };

ok("creation placeholders are not shown as criteria", () => {
  assert.deepEqual([realRequirements(fresh).seniority, realRequirements(fresh).yearsMin], [null, null]);
  const set = realRequirements({ ...fresh, locked: ["seniorityLevel"] });
  assert.deepEqual([set.seniority, set.yearsMin], ["mid_level", null]);
});
ok("only changed fields are sent", () => {
  const was = draftOf(read);
  assert.deepEqual(changesOf(was, was), { ok: true, changes: {} });
  assert.deepEqual(changesOf(was, { ...was, skills: ["SAP", "Excel"] }), { ok: true, changes: { requiredSkills: ["SAP", "Excel"] } });
  assert.deepEqual(changesOf(was, { ...was, nice: [], salaryMax: "300,000" }), { ok: true, changes: { niceToHaveSkills: [], salaryMin: null, salaryMax: 300000 } });
});
ok("bad values are said, not sent", () => {
  const was = draftOf(read);
  assert.equal(changesOf(was, { ...was, skills: [] }).ok, false);
  assert.equal(changesOf(was, { ...was, yearsMax: "3" }).ok, false);
  assert.equal(changesOf(was, { ...was, salaryMin: "lots" }).ok, false);
});
ok("the door saves through the old panel's write, then matches again", () => {
  const s = fs.readFileSync("convex/ui/opening.ts", "utf8").split("export const saveRequirements")[1].split("export const saveJd")[0];
  assert.ok(s.indexOf("openFor(") < s.indexOf("internal.ta.requirements.save") && s.includes("triggerReverseMatch"));
});

console.log(`\n${n} passed, 0 failed`);
