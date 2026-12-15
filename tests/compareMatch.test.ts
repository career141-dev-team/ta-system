// QA 15 Dec 2026: "May be X" on an Excel row gave TAs only a name, so Same person /
// Not this person was a guess. The row now carries what AURA holds on X and a Compare panel.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { sameField } from "../apps/new-ui/src/app/openings/[id]/excelRules";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

assert.equal(sameField("Finance Manager", "finance manager"), "same");
assert.equal(sameField("MAS Holdings", "MAS Holdings (Pvt) Ltd"), "same");
assert.equal(sameField("Brandix", "Hirdaramani"), "differs");
assert.equal(sameField("", "Colombo"), "missing");
assert.equal(sameField("Colombo", null), "missing");

const route = read("src/app/api/ui/links/route.ts");
assert.match(route, /candidateId: r\.cvMatch\.candidateId, held: heldOf\(/, "links route sends the matched person and what AURA holds");
assert.match(route, /r\.cvMatch && !r\.cvMatch\.decided \? r\.cvMatch\.candidateId/, "matched people are loaded in the one batch");

const view = read("apps/new-ui/src/app/openings/[id]/ExcelTablesView.tsx");
for (const s of ["Compare", "Is this the same person?", "Open LinkedIn profile", "Same person", "Not this person", "Only the link is saved"])
  assert.ok(view.includes(s), `panel shows "${s}"`);
assert.match(view, /cvUrl\(\{ candidate: x\.matches\[0\]\.candidateId \}\)/, "View CV opens the matched person's CV");

console.log("compareMatch: all checks passed");
