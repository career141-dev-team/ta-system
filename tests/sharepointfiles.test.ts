/** Fingerprint rules for the copied CV library (8 Dec 2026). Made-up names only. */
import assert from "node:assert/strict";
import { batch002, kindOf, placeOf, tally, type ListedFile } from "../convex/lib/sharePointFiles";

assert.deepEqual(placeOf("sharepoint/CVUploads/ORIGINAL/2025/SAMPLE CO/ROLE A/Sample Person.pdf"),
  { year: "2025", client: "SAMPLE CO", position: "ROLE A", name: "Sample Person.pdf" });
// A file straight in a client folder has no position.
assert.deepEqual(placeOf("sharepoint/CVUploads/ORIGINAL/2023/SAMPLE CO/list.xlsx"),
  { year: "2023", client: "SAMPLE CO", position: undefined, name: "list.xlsx" });
assert.equal(placeOf("sharepoint/CVUploads/ORIGINAL/OLD DATA/backup/ROLE/x.doc").year, "OLD DATA");
// OLD DATA: holder folders skipped, "CLIENT - POSITION" split (9 Dec). Made-up names.
assert.deepEqual(placeOf("sharepoint/CVUploads/ORIGINAL/OLD DATA/2025/SAMPLE ALL CV's/SAMPLE CO - HR MANAGER/L1.xlsx"),
  { year: "OLD DATA", client: "SAMPLE CO", position: "HR MANAGER", name: "L1.xlsx" });
assert.deepEqual(placeOf("sharepoint/CVUploads/ORIGINAL/OLD DATA/2024_backup/SAMPLE CO/ROLE A/x.pdf"),
  { year: "OLD DATA", client: "SAMPLE CO", position: "ROLE A", name: "x.pdf" });
assert.deepEqual(placeOf("sharepoint/CVUploads/ORIGINAL/OLD DATA/SAMPLE CVS/x.pdf"),
  { year: "OLD DATA", client: "SAMPLE CVS", position: undefined, name: "x.pdf" });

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

// Batch-002: new CVs only, one row per fingerprint, latest year's copy, ledger hashes left out.
const f = (sha256: string, key: string, year: string, held = false, kind: "cv" | "sheet" = "cv"): ListedFile =>
  ({ sha256, key, year, held, kind, size: 10, client: "SAMPLE, CO", position: "ROLE", name: key.split("/").pop()! });
const b = batch002([
  f("a", "x/2022/a.pdf", "2022", true),       // held: out
  f("b", "x/OLD/b old.doc", "OLD DATA"),
  f("b", "x/2024/b new.DOCX", "2024"),        // latest copy wins
  f("c", "x/2023/c.pdf", "2023"),             // in batch-001: out
  f("d", "x/2025/d.pdf", "2025"),
  f("e", "x/2025/e.pdf", "2025"),             // batch-001 failed: listed again
  f("s", "x/2025/s.xlsx", "2025", false, "sheet"),
], new Map([["c", "known_person"], ["e", "failed"]]));
assert.equal(b.newUnique, 4);
assert.equal(b.listed, 3);
assert.deepEqual(b.skipped, { known_person: 1 });
assert.deepEqual(b.csv.trim().split("\n"), [
  "fileHash,r2Key,ext,size,year,client,position,fileName,copies,batch001",
  'b,x/2024/b new.DOCX,docx,10,2024,"SAMPLE, CO",ROLE,b new.DOCX,2,',
  'd,x/2025/d.pdf,pdf,10,2025,"SAMPLE, CO",ROLE,d.pdf,1,',
  'e,x/2025/e.pdf,pdf,10,2025,"SAMPLE, CO",ROLE,e.pdf,1,failed',
]);

console.log("sharepointfiles ok");

// Master Sheet positions (9 Dec): files and read L sheets grouped by year / client / position.
import { groupPositions, sheetPlace, yearRank } from "../convex/lib/sharePointFiles";
const R = "sharepoint/CVUploads/ORIGINAL";
const pos = groupPositions(
  [
    { key: `${R}/2025/SAMPLE CO/ROLE A/a.pdf`, kind: "cv", year: "2025", client: "SAMPLE CO", position: "ROLE A" },
    { key: `${R}/2025/SAMPLE CO/ROLE A/b.docx`, kind: "cv", year: "2025", client: "SAMPLE CO", position: "ROLE A" },
    { key: `${R}/2025/SAMPLE CO/ROLE A/L1.xlsx`, kind: "sheet", year: "2025", client: "SAMPLE CO", position: "ROLE A" },
    { key: `${R}/2025/SAMPLE CO/loose.pdf`, kind: "cv", year: "2025", client: "SAMPLE CO" },
    { key: `${R}/2025/top.pdf`, kind: "cv", year: "2025" },
  ],
  [
    { id: "s1", path: "/CVUploads/ORIGINAL/2025/SAMPLE CO/ROLE A", peopleCount: 40 },
    { id: "s2", path: "/Elsewhere/2025/X/Y", peopleCount: 9 },
  ],
);
assert.equal(pos.length, 2, "ROLE A and the loose client folder; the top-of-year file has no place");
const a = pos.find((p) => p.position === "ROLE A")!;
assert.deepEqual([a.cvs, a.sheets, a.people, a.assignmentIds], [2, 1, 40, ["s1"]]);
assert.equal(pos.find((p) => p.position === "")!.cvs, 1);
assert.equal(sheetPlace("/Elsewhere/2025/X/Y"), null);
assert.deepEqual(["OLD DATA", "2023", "2026"].sort((x, y) => yearRank(x) - yearRank(y)), ["2026", "2023", "OLD DATA"]);

// Same role, different folder spellings (10 Dec): one position under the busiest name.
const same = groupPositions(
  [
    { key: "k1", kind: "cv", year: "2025", client: "ACME", position: "ASSISTANT MANAGER - MANAGER SALES" },
    { key: "k2", kind: "cv", year: "2025", client: "ACME", position: "MANAGER- ASSISTANT MANAGER SALES" },
    { key: "k3", kind: "cv", year: "2025", client: "ACME", position: "MANAGER- ASSISTANT MANAGER SALES" },
    { key: "k4", kind: "cv", year: "2025", client: "ACME", position: "SALES MANAGER" },
    { key: "k5", kind: "cv", year: "2024", client: "ACME", position: "Assistant manager_ manager sales" },
  ],
  [{ id: "s9", path: "/CVUploads/ORIGINAL/2025/ACME/Assistant Manager_ Manager Sales", peopleCount: 7 }],
);
const merged = same.find((p) => p.year === "2025" && p.position === "MANAGER- ASSISTANT MANAGER SALES")!;
assert.deepEqual([merged.cvs, merged.assignmentIds, merged.people], [3, ["s9"], 7], "three spellings, one card, its sheet");
assert.equal(same.length, 3, "SALES MANAGER and the 2024 folder stay apart");
console.log("positions ok");
