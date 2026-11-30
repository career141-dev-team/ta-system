/**
 * The new UI's "Export to Excel" for ticked people (PR 3, 30 Nov 2026): built from
 * the record on the server, at most 100, another TA's claim left out, every export
 * recorded in the activity log before anything is sent.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { EXPORT_COLUMNS, MAX_EXPORT, exportNote, exportRows, readExportBody } from "../src/lib/uiExport";

let n = 0;
const ok = (l: string, f: () => void) => { f(); n++; console.log(`  ok   ${l}`); };
const route = fs.readFileSync("src/app/api/ui/export/route.ts", "utf8");
const record = fs.readFileSync("convex/ta/exports.ts", "utf8");

ok("the body: where from, the opening, at most 100 people", () => {
  const r = readExportBody({ from: "scoops", openingId: "o", candidateIds: ["a", "b", "a"] });
  assert.ok(r.ok && r.value.candidateIds.length === 2);
  const over = readExportBody({ from: "database", candidateIds: Array.from({ length: MAX_EXPORT + 1 }, (_, i) => "c" + i) });
  assert.ok(!over.ok && /At most 100/.test(over.message));
  assert.equal(readExportBody({ from: "scoops", candidateIds: ["a"] }).ok, false, "an opening screen names its opening");
  assert.equal(readExportBody({ from: "database", candidateIds: ["a"] }).ok, true);
  assert.equal(readExportBody({ from: "elsewhere", candidateIds: ["a"] }).ok, false);
  assert.equal(readExportBody({ from: "database", candidateIds: [] }).ok, false);
  assert.equal(readExportBody({ from: "database", candidateIds: [5] }).ok, false);
});

ok("six columns from the record; another TA's claim left out for a TA, kept for a lead", () => {
  assert.deepEqual(EXPORT_COLUMNS, ["Name", "Phone", "Email", "LinkedIn", "Current designation", "Current company"]);
  const people: Record<string, { id: string; fullName: string; phone: string; email: string; linkedinUrl: string; currentTitle: string; currentEmployer: string }> = {
    a: { id: "a", fullName: "Nimal", phone: "+94 77", email: "n@x", linkedinUrl: "li/n", currentTitle: "Accountant", currentEmployer: "Hayleys" },
    b: { id: "b", fullName: "Kasun", phone: "", email: "", linkedinUrl: "", currentTitle: "", currentEmployer: "" },
  };
  const holder = (id: string) => (id === "b" ? "other-ta" : id === "a" ? "me" : null);
  const ta = exportRows(["a", "b", "gone"], (id) => people[id], { me: "me", deskWide: false, holder });
  assert.deepEqual(ta.rows, [["Nimal", "+94 77", "n@x", "li/n", "Accountant", "Hayleys"]]);
  assert.equal(ta.lockedOut, 1);
  assert.equal(ta.missing, 1);
  assert.match(exportNote(ta) ?? "", /1 left out: claimed by another TA · 1 no longer on record/);
  const lead = exportRows(["a", "b"], (id) => people[id], { me: "lead", deskWide: true, holder });
  assert.equal(lead.rows.length, 2);
  assert.equal(exportNote(lead), null);
});

ok("the route: signed in, opening seat or database.read, recorded before it answers", () => {
  const post = route.slice(route.indexOf("export async function POST"));
  assert.ok(post.indexOf('startsWith("Bearer ")') < post.indexOf("currentUser()"));
  assert.ok(post.includes("canSeeSourcing") && post.includes('can(user, "database.read")'));
  assert.ok(post.indexOf('convexMutation("ta/exports:record"') < post.indexOf("rows: result.rows"), "logged before the rows go out");
  assert.ok(/could not be recorded, so nothing was exported/.test(post), "not recorded = not sent");
  assert.ok(route.includes("uiCors("));
  assert.ok(record.includes("internalMutation") && record.includes('action: "people_exported"') && record.includes("count: args.count"));
});

console.log(`\n${n} passed, 0 failed`);
