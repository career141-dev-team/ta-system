/**
 * AURA's Today fixes (meeting, 1 Dec 2026): taking a position off, a suggested plan
 * update that waits for the TA, the bell without sample alerts, and Scoops.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { preview } from "../convex/ui/planRules";

let n = 0;
const ok = (l: string, f: () => void) => { f(); n++; console.log(`  ok   ${l}`); };
const read = (f: string) => fs.readFileSync(f, "utf8");
const tasks = [
  { key: "t1", title: "Chase replies", startMin: 540, minutes: 60, state: "done" as const },
  { key: "t2", title: "Source", startMin: 600, minutes: 60, state: "planned" as const },
];

ok("a suggested update never changes finished work", () => {
  const p = preview(tasks, [{ op: "move", key: "t1", atMin: 900 }, { op: "add", title: "Review new Scoops", minutes: 30 }], 1020, 610);
  assert.deepEqual(p.tasks.find((t) => t.key === "t1"), { ...p.tasks.find((t) => t.key === "t1")!, startMin: 540, state: "done" });
  assert.ok(p.tasks.some((t) => t.title === "Review new Scoops"));
  assert.equal(p.lines.length, 1);
});
ok("a position comes off only with no email gone and another left", () => {
  const s = read("convex/ta/workdays.ts").split("export const removePosition")[1].split("export const setWorkType")[0];
  assert.ok(s.includes("ownedActive") && s.includes("day.jobs.length === 1") && s.includes('r.status !== "failed"'));
});
ok("signed in, the bell starts empty", () => assert.ok(read("apps/new-ui/src/app/alerts/data.ts").includes("SIGNED_IN ? [] : SAMPLE")));
ok("a TA Lead uploads scoops anywhere; the opening's TAs are told once and offered a plan update", () => {
  const s = read("convex/ta/scoopUpload.ts");
  assert.ok(s.includes('role !== "ta_lead") await assertJobAccess') && s.includes('type: "scoop_received"') && s.includes("!app.scoopReceivedAt && patch") && s.includes("ui.plan.suggestScoop"));
});

console.log(`\n${n} passed, 0 failed`);
