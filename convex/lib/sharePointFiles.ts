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
 *  The folders exactly as SharePoint holds them (16 Dec 2026, owner: the Master Sheet is the
 *  warehouse, its cards and numbers must be SharePoint's): the year folder, the folder under it,
 *  and every deeper folder joined with " / ". OLD DATA is read the same way (its holder
 *  folders used to be skipped and "CLIENT - POSITION" split, 9 Dec; no longer). */
export function placeOf(key: string) {
  const parts = key.slice(ROOT.length).split("/");
  const name = parts.pop() ?? "";
  return { year: parts[0] ?? "", client: parts[1], position: parts.slice(2).join(" / ") || undefined, name };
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
export type PlacedFile = { key: string; kind: FileKind; year: string; client?: string; position?: string; sha256?: string; held?: boolean };
export type ReadSheet = { id: string; path: string; peopleCount: number };
export type PastPosition = {
  year: string; client: string; position: string;
  cvs: number; sheets: number; other: number; people: number; assignmentIds: string[];
  /** Every file in the folder, as SharePoint counts them; different CVs (one CV saved twice counts
   *  once); and of those, the ones a person in AURA holds (16 Dec 2026). */
  files: number; uniqueCvs: number; inAura: number;
};

export const placeKey = (year: string, client = "", position = "") => `${year}\u0000${client}\u0000${position}`;

/** A read L sheet's SharePoint folder ("/CVUploads/ORIGINAL/2025/X/Y") -> its place, or null outside the library. */
export function sheetPlace(path: string) {
  if (!`sharepoint${path}/`.startsWith(ROOT)) return null;
  const p = placeOf(`sharepoint${path}/x`);
  return p.year ? p : null;
}

export function groupPositions(files: PlacedFile[], read: ReadSheet[]): PastPosition[] {
  const out = new Map<string, PastPosition>();
  const seen = new Map<string, Set<string>>();
  const at = (year: string, client?: string, position?: string) => {
    const k = placeKey(year, client, position);
    let p = out.get(k);
    if (!p) out.set(k, (p = { year, client: client ?? "", position: position ?? "", cvs: 0, sheets: 0, other: 0, people: 0, assignmentIds: [], files: 0, uniqueCvs: 0, inAura: 0 }));
    return p;
  };
  for (const f of files) {
    // A file straight in a year folder gets that year's "Files in <year>" card; one outside
    // every year folder (at ORIGINAL's top) has no year and no card.
    if (!f.year) continue;
    const p = at(f.year, f.client, f.position);
    p.files++;
    if (f.kind === "sheet") p.sheets++;
    else if (f.kind === "other") p.other++;
    else {
      p.cvs++;
      const k = placeKey(f.year, f.client, f.position);
      const s = seen.get(k) ?? new Set<string>();
      seen.set(k, s);
      const id = f.sha256 ?? f.key;
      if (s.has(id)) continue;
      s.add(id);
      p.uniqueCvs++;
      if (f.held) p.inAura++;
    }
  }
  for (const s of read) {
    const place = sheetPlace(s.path);
    if (!place) continue;
    const p = at(place.year, place.client, place.position);
    p.assignmentIds.push(s.id);
    p.people += s.peopleCount;
  }
  return [...out.values()];
}

/** Year tabs newest first, OLD DATA last. */
export const yearRank = (year: string) => (/^\d{4}$/.test(year) ? -Number(year) : 0);
