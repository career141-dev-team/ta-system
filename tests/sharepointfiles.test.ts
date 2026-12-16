/** Fingerprint rules for the copied CV library (8 Dec 2026). Made-up names only. */
import assert from "node:assert/strict";
import { batch002, kindOf, placeOf, tally, type ListedFile } from "../convex/lib/sharePointFiles";

assert.deepEqual(placeOf("sharepoint/CVUploads/ORIGINAL/2025/SAMPLE CO/ROLE A/Sample Person.pdf"),
  { year: "2025", client: "SAMPLE CO", position: "ROLE A", name: "Sample Person.pdf" });
// A file straight in a client folder has no position.
assert.deepEqual(placeOf("sharepoint/CVUploads/ORIGINAL/2023/SAMPLE CO/list.xlsx"),
  { year: "2023", client: "SAMPLE CO", position: undefined, name: "list.xlsx" });
assert.equal(placeOf("sharepoint/CVUploads/ORIGINAL/OLD DATA/backup/ROLE/x.doc").year, "OLD DATA");
// Exact folders (16 Dec): OLD DATA read like every year, deeper folders joined with " / ". Made-up names.
assert.deepEqual(placeOf("sharepoint/CVUploads/ORIGINAL/OLD DATA/2025/SAMPLE ALL CV's/SAMPLE CO - HR MANAGER/L1.xlsx"),
  { year: "OLD DATA", client: "2025", position: "SAMPLE ALL CV's / SAMPLE CO - HR MANAGER", name: "L1.xlsx" });
assert.deepEqual(placeOf("sharepoint/CVUploads/ORIGINAL/2024/SAMPLE CO/ROLE A/SET 1/x.pdf"),
  { year: "2024", client: "SAMPLE CO", position: "ROLE A / SET 1", name: "x.pdf" });
assert.deepEqual(placeOf("sharepoint/CVUploads/ORIGINAL/2023/top.pdf"),
  { year: "2023", client: undefined, position: undefined, name: "top.pdf" });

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

// Master Sheet positions (16 Dec): one per real folder, SharePoint's counts, different CVs, in AURA.
import { groupPositions, sheetPlace, yearRank } from "../convex/lib/sharePointFiles";
const R = "sharepoint/CVUploads/ORIGINAL";
const pf = (key: string, kind: "cv" | "sheet", year: string, client?: string, position?: string, sha256?: string, held = false) =>
  ({ key: `${R}/${key}`, kind, year, client, position, sha256, held });
const pos = groupPositions(
  [
    pf("2025/SAMPLE CO/ROLE A/a.pdf", "cv", "2025", "SAMPLE CO", "ROLE A", "h1", true),
    pf("2025/SAMPLE CO/ROLE A/a copy.pdf", "cv", "2025", "SAMPLE CO", "ROLE A", "h1", true),
    pf("2025/SAMPLE CO/ROLE A/b.docx", "cv", "2025", "SAMPLE CO", "ROLE A", "h2"),
    pf("2025/SAMPLE CO/ROLE A/L1.xlsx", "sheet", "2025", "SAMPLE CO", "ROLE A", "s1"),
    pf("2025/SAMPLE CO/ROLE A/SET 1/c.pdf", "cv", "2025", "SAMPLE CO", "ROLE A / SET 1", "h1", true),
    pf("2025/SAMPLE CO/loose.pdf", "cv", "2025", "SAMPLE CO", undefined, "h3"),
    pf("2025/top.pdf", "cv", "2025", undefined, undefined, "h4"),
    pf("root.pdf", "cv", "", undefined, undefined, "h5"),
  ],
  [
    { id: "s1", path: "/CVUploads/ORIGINAL/2025/SAMPLE CO/ROLE A", peopleCount: 40 },
    { id: "s2", path: "/Elsewhere/2025/X/Y", peopleCount: 9 },
  ],
);
assert.equal(pos.length, 4, "ROLE A, its SET 1 folder, the loose client folder, the top of 2025; nothing outside a year");
const a = pos.find((p) => p.position === "ROLE A")!;
assert.deepEqual([a.files, a.cvs, a.uniqueCvs, a.inAura, a.sheets, a.people, a.assignmentIds], [4, 3, 2, 1, 1, 40, ["s1"]]);
assert.equal(pos.find((p) => p.position === "ROLE A / SET 1")!.inAura, 1, "a subfolder is its own card");
assert.equal(pos.find((p) => p.client === "" && p.position === "")!.cvs, 1, "a file straight in a year folder has a card");
assert.equal(sheetPlace("/Elsewhere/2025/X/Y"), null);
assert.deepEqual(["OLD DATA", "2023", "2026"].sort((x, y) => yearRank(x) - yearRank(y)), ["2026", "2023", "OLD DATA"]);

// Same role, different folder spellings: no longer merged (16 Dec, SharePoint exactly).
const same = groupPositions(
  [
    pf("2025/ACME/MANAGER SALES/k1.pdf", "cv", "2025", "ACME", "MANAGER SALES", "k1"),
    pf("2025/ACME/Manager_ sales/k2.pdf", "cv", "2025", "ACME", "Manager_ sales", "k2"),
  ],
  [],
);
assert.equal(same.length, 2);
console.log("positions ok");
