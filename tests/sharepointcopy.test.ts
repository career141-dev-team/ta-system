/** The SharePoint to R2 copy rules (7 Dec 2026). Made-up names only. */
import assert from "node:assert/strict";
import { MAX_BYTES, folderOf, keyOf, plan, skipOf, type SpItem } from "../convex/lib/sharePointCopy";

assert.equal(folderOf("/drive/root:/CVUploads/ORIGINAL/2025/SAMPLE%20CLIENT"), "/CVUploads/ORIGINAL/2025/SAMPLE CLIENT");
const f = (name: string, path: string, size = 100): SpItem => ({ id: name, name, path, size });

// The R2 name is SharePoint's own path.
assert.equal(keyOf(f("Sample Person.pdf", "/CVUploads/ORIGINAL/2025/SAMPLE CLIENT/ROLE")), "sharepoint/CVUploads/ORIGINAL/2025/SAMPLE CLIENT/ROLE/Sample Person.pdf");

// The zipped copy of OLD DATA is left; a zip deeper down is copied; temp and huge files are left.
assert.equal(skipOf(f("OLD DATA.zip", "/CVUploads/ORIGINAL")), "zip copy");
assert.equal(skipOf(f("cvs.zip", "/CVUploads/ORIGINAL/OLD DATA")), null);
assert.equal(skipOf(f("~$list.xlsx", "/CVUploads/ORIGINAL/2024")), "temp");
assert.equal(skipOf(f("big.zip", "/CVUploads/ORIGINAL/OLD DATA", MAX_BYTES + 1)), "too big");
assert.equal(skipOf(f("MASTERSHEET.xlsx", "/CVUploads/ORIGINAL/2023")), null);

// A file already in R2 at the same size is done; a different size is copied again.
const files = [
  f("b.pdf", "/CVUploads/ORIGINAL/2025/C/R"),
  f("a.pdf", "/CVUploads/ORIGINAL/2025/C/R"),
  f("c.pdf", "/CVUploads/ORIGINAL/OLD DATA/x", 50),
  f("OLD DATA.zip", "/CVUploads/ORIGINAL", 999),
];
const have = new Map([[keyOf(files[0]), 100], [keyOf(files[2]), 49]]);
const { todo, counts } = plan(files, have);
assert.deepEqual(todo.map((x) => x.name), ["a.pdf", "c.pdf"]); // in key order, so a stopped copy resumes in place
assert.equal(counts.copied, 1);
assert.equal(counts.toCopy, 2);
assert.equal(counts.toCopyBytes, 150);
assert.deepEqual(counts.skipped, { "zip copy": 1 });
assert.deepEqual(counts.byFolder, { "2025": 2, "OLD DATA": 1, "(top)": 1 });
console.log("sharepointcopy: ok");
