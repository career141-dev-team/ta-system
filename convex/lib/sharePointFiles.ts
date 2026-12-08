/**
 * The old CV library copied into R2 (sharepoint/CVUploads/ORIGINAL/...), one row
 * per file with its fingerprint (8 Dec 2026, owner: count the unique CVs, hand the
 * new ones to the bulk reading, show every position folder's CVs). Pure rules,
 * tested in tests/sharepointfiles.test.ts.
 */
import { FROM, PREFIX } from "./sharePointCopy";

/** Every copied file's R2 key starts with this. */
export const ROOT = `${PREFIX}${FROM}/`;

export type FileKind = "cv" | "sheet" | "other";

/** A CV is any file a CV is sent as; a sheet is an L list or master sheet. */
export function kindOf(name: string): FileKind {
  if (/\.(pdf|docx?|rtf|odt|jpe?g|png|tiff?)$/i.test(name)) return "cv";
  if (/\.(xlsx|xlsm|xls|csv)$/i.test(name)) return "sheet";
  return "other";
}

/** "sharepoint/CVUploads/ORIGINAL/2025/FGL/COO/x.pdf" -> year 2025, client FGL, position COO.
 *  OLD DATA reads the same way: its next two folders stand for client and position. */
export function placeOf(key: string) {
  const parts = key.slice(ROOT.length).split("/");
  const name = parts.pop() ?? "";
  return { year: parts[0] ?? "", client: parts[1], position: parts[2], name };
}

export type Fingerprint = { sha256: string; kind: FileKind; held: boolean };

/** The counts the owner asked for: CVs we hold already, repeats inside SharePoint, new unique ones. */
export function tally(rows: Fingerprint[]) {
  const seen = new Map<string, boolean>();
  const out = { files: rows.length, cvFiles: 0, sheets: 0, other: 0, uniqueCvs: 0, repeats: 0, held: 0, newUnique: 0 };
  for (const r of rows) {
    if (r.kind === "sheet") out.sheets++;
    if (r.kind === "other") out.other++;
    if (r.kind !== "cv") continue;
    out.cvFiles++;
    if (seen.has(r.sha256)) { out.repeats++; continue; }
    seen.set(r.sha256, r.held);
    out.uniqueCvs++;
    if (r.held) out.held++;
    else out.newUnique++;
  }
  return out;
}
