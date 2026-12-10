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
 *  OLD DATA (9 Dec 2026, the positions dry run): its folders are holders first - a year
 *  ("2025", "2024_backup"), a person's "SHAMRA ALL CV's", any "backup" - and then the job,
 *  one folder "CLIENT - POSITION" or two folders CLIENT/POSITION. The holders are skipped. */
export function placeOf(key: string) {
  const parts = key.slice(ROOT.length).split("/");
  const name = parts.pop() ?? "";
  const year = parts[0] ?? "";
  if (year !== "OLD DATA") return { year, client: parts[1], position: parts[2], name };
  const rest = parts.slice(1);
  while (rest.length && /^\d{4}([ _-]?backup)?$|all\s*cv|backup/i.test(rest[0])) rest.shift();
  const dash = rest[0]?.match(/^(.+?)\s+-\s+(.+)$/);
  if (dash) return { year, client: dash[1].trim(), position: dash[2].trim(), name };
  return { year, client: rest[0], position: rest[1], name };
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

/** A saved file with what the batch-002 list needs. */
export type ListedFile = Fingerprint & { key: string; size: number; year: string; client?: string; position?: string; name: string };

const csvCell = (s: string | number | undefined) => {
  const t = String(s ?? "");
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/**
 * Batch-002 for the bulk reading (8 Dec 2026): one row per CV fingerprint that the
 * database does not hold and batch-001's ledger.csv never saw, so no CV is read twice.
 * Of the copies of one file the latest year folder is the one listed (OLD DATA = 0).
 * `skipped` counts the new fingerprints left out by their ledger status. Batch-001's
 * failed and unreadable reads are listed again (owner, 9 Dec), marked in `batch001`.
 */
const RETRY = new Set(["failed", "unreadable"]);

export function batch002(rows: ListedFile[], ledger: Map<string, string>) {
  const best = new Map<string, { row: ListedFile; copies: number }>();
  for (const r of rows) {
    if (r.kind !== "cv" || r.held) continue;
    const had = best.get(r.sha256);
    const year = (x: ListedFile) => (/^\d{4}$/.test(x.year) ? Number(x.year) : 0);
    if (!had) best.set(r.sha256, { row: r, copies: 1 });
    else {
      had.copies++;
      if (year(r) > year(had.row) || (year(r) === year(had.row) && r.key < had.row.key)) had.row = r;
    }
  }
  const skipped: Record<string, number> = {};
  const lines = ["fileHash,r2Key,ext,size,year,client,position,fileName,copies,batch001"];
  for (const [sha, { row, copies }] of [...best].sort((a, b) => a[1].row.key.localeCompare(b[1].row.key))) {
    const status = ledger.get(sha);
    if (status !== undefined && !RETRY.has(status)) { skipped[status || "unknown"] = (skipped[status || "unknown"] ?? 0) + 1; continue; }
    const ext = /\.([^.]+)$/.exec(row.name)?.[1]?.toLowerCase() ?? "";
    lines.push([sha, row.key, ext, row.size, row.year, row.client, row.position, row.name, copies, status ?? ""].map(csvCell).join(","));
  }
  return { csv: lines.join("\n") + "\n", listed: lines.length - 1, newUnique: best.size, skipped };
}

/**
 * The Master Sheet's positions (9 Dec 2026, owner: the library laid out like Openings):
 * one per year / client / position folder, with its counts and the L sheets already read
 * from it. A file straight in a client folder sits under position "" ("Files in <client>").
 */
export type PlacedFile = { key: string; kind: FileKind; year: string; client?: string; position?: string };
export type ReadSheet = { id: string; path: string; peopleCount: number };
export type PastPosition = {
  year: string; client: string; position: string;
  cvs: number; sheets: number; other: number; people: number; assignmentIds: string[];
};

export const placeKey = (year: string, client = "", position = "") => `${year}\u0000${client}\u0000${position}`;

/** A read L sheet's SharePoint folder ("/CVUploads/ORIGINAL/2025/X/Y") -> its place, or null outside the library. */
export function sheetPlace(path: string) {
  if (!`sharepoint${path}/`.startsWith(ROOT)) return null;
  const p = placeOf(`sharepoint${path}/x`);
  return p.year ? p : null;
}

/** "MANAGER- ASSISTANT MANAGER SALES" and "Assistant Manager_ Manager Sales" are one role
 *  (10 Dec 2026, owner: one client's same role sat on three cards): the same words, any order,
 *  any case or punctuation. */
export const roleKey = (s = "") => [...new Set(s.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean))].sort().join(" ");

/** One name per role inside a client and year: the folder name that holds the most files
 *  (ties: A-Z). Names it has not seen come back as they are. */
export function roleNames(files: PlacedFile[]) {
  const seen = new Map<string, Map<string, number>>();
  for (const f of files) {
    if (!f.year || !f.client || !f.position || !roleKey(f.position)) continue;
    const k = placeKey(f.year, f.client, roleKey(f.position));
    const names = seen.get(k) ?? new Map<string, number>();
    names.set(f.position, (names.get(f.position) ?? 0) + 1);
    seen.set(k, names);
  }
  const best = new Map<string, string>();
  for (const [k, names] of seen) best.set(k, [...names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]);
  return (year: string, client?: string, position?: string) =>
    (client && position && best.get(placeKey(year, client, roleKey(position)))) || position;
}

export function groupPositions(files: PlacedFile[], read: ReadSheet[]): PastPosition[] {
  const name = roleNames(files);
  const out = new Map<string, PastPosition>();
  const at = (year: string, client?: string, position?: string) => {
    const k = placeKey(year, client, position);
    let p = out.get(k);
    if (!p) out.set(k, (p = { year, client: client ?? "", position: position ?? "", cvs: 0, sheets: 0, other: 0, people: 0, assignmentIds: [] }));
    return p;
  };
  for (const f of files) {
    // A file at the top of a year (no client folder) has no place on the page.
    if (!f.year || !f.client) continue;
    const p = at(f.year, f.client, name(f.year, f.client, f.position));
    if (f.kind === "cv") p.cvs++;
    else if (f.kind === "sheet") p.sheets++;
    else p.other++;
  }
  for (const s of read) {
    const place = sheetPlace(s.path);
    if (!place?.client) continue;
    const p = at(place.year, place.client, name(place.year, place.client, place.position));
    p.assignmentIds.push(s.id);
    p.people += s.peopleCount;
  }
  return [...out.values()];
}

/** Year tabs newest first, OLD DATA last. */
export const yearRank = (year: string) => (/^\d{4}$/.test(year) ? -Number(year) : 0);
