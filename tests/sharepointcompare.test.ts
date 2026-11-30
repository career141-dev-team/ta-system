/** The SharePoint-against-database CV report (30 Nov 2026). Made-up names only. */
import assert from "node:assert/strict";
import { groupOf, isGeneric, nameKey, report, verdictOf, type Known, type SpFile } from "../convex/lib/sharePointCompare";

assert.equal(nameKey("Nimal Perera - CV (2).PDF"), nameKey("nimal_perera_cv_2.pdf"));
assert.equal(isGeneric(nameKey("CV.pdf")), true);
assert.equal(isGeneric(nameKey("My Updated Resume 2024.docx")), true);
assert.equal(isGeneric(nameKey("Nimal Perera CV.pdf")), false);

const known: Known = { names: new Set([nameKey("Nimal Perera.pdf"), nameKey("CV.pdf")]), sized: new Set([`${nameKey("Nimal Perera.pdf")}|100`, `${nameKey("CV.pdf")}|100`]) };
assert.equal(verdictOf({ name: "NIMAL PERERA.pdf", size: 100 }, known), "have");
assert.equal(verdictOf({ name: "Nimal Perera.pdf", size: 999 }, known), "likely");
assert.equal(verdictOf({ name: "Someone Else.pdf", size: 100 }, known), "unmatched");
// A generic name is never a match, even with the same size.
assert.equal(verdictOf({ name: "CV.pdf", size: 100 }, known), "unmatched");

assert.equal(groupOf("/drive/root:/CVUploads/ORIGINAL/2023/CLIENT/ROLE"), "2023");
assert.equal(groupOf("/drive/root:/CVUploads/ORIGINAL/OLD DATA/2025/X"), "other");

const file = (name: string, size: number, hash: string, path: string): SpFile => ({ name, size, hash, path });
const out = report(
  [
    file("Nimal Perera.pdf", 100, "a", "/CVUploads/ORIGINAL/OLD DATA/x"),
    file("Nimal Perera.pdf", 100, "a", "/CVUploads/ORIGINAL/2023/C/R"),
    file("Other Person.docx", 5, "b", "/CVUploads/ORIGINAL/2024/C/R"),
    file("list.xlsx", 5, "c", "/CVUploads/ORIGINAL/2024/C/R"),
  ],
  known,
);
assert.deepEqual([out.cvFiles, out.uniqueCvFiles], [3, 2]);
assert.deepEqual(out.total, { have: 1, likely: 0, unmatched: 1 });
assert.deepEqual(out.byYear["2023"], { have: 1, likely: 0, unmatched: 0 });
// Counts only: no file name or path may reach the public release log.
assert.equal(/perera|\.pdf|CVUploads/i.test(JSON.stringify(out)), false);

console.log("  ok  SharePoint CV compare counts each file once and prints counts only");
