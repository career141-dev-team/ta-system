/** Fingerprint rules for the copied CV library (8 Dec 2026). Made-up names only. */
import assert from "node:assert/strict";
import { kindOf, placeOf, tally } from "../convex/lib/sharePointFiles";

assert.deepEqual(placeOf("sharepoint/CVUploads/ORIGINAL/2025/SAMPLE CO/ROLE A/Sample Person.pdf"),
  { year: "2025", client: "SAMPLE CO", position: "ROLE A", name: "Sample Person.pdf" });
// A file straight in a client folder has no position.
assert.deepEqual(placeOf("sharepoint/CVUploads/ORIGINAL/2023/SAMPLE CO/list.xlsx"),
  { year: "2023", client: "SAMPLE CO", position: undefined, name: "list.xlsx" });
assert.equal(placeOf("sharepoint/CVUploads/ORIGINAL/OLD DATA/backup/ROLE/x.doc").year, "OLD DATA");

assert.equal(kindOf("a.PDF"), "cv");
assert.equal(kindOf("a.docx"), "cv");
assert.equal(kindOf("scan.jpeg"), "cv");
assert.equal(kindOf("L1.xlsx"), "sheet");
assert.equal(kindOf("notes.zip"), "other");

// Two copies of one held CV, one new CV twice, one new CV once, one sheet.
const t = tally([
  { sha256: "a", kind: "cv", held: true },
  { sha256: "a", kind: "cv", held: true },
  { sha256: "b", kind: "cv", held: false },
  { sha256: "b", kind: "cv", held: false },
  { sha256: "c", kind: "cv", held: false },
  { sha256: "s", kind: "sheet", held: false },
]);
assert.deepEqual(t, { files: 6, cvFiles: 5, sheets: 1, other: 0, uniqueCvs: 3, repeats: 2, held: 1, newUnique: 2 });

console.log("sharepointfiles ok");
