/**
 * The new UI's "Export to Excel" for ticked people (meeting 26 Nov 2026, PR 3) - pure half.
 *
 * The file is built from the record on the server, never from rows on screen: the
 * screens that list people (Database CVs, the Database chat) do not hold phone or
 * email, and must not start holding them for an export. src/app/api/ui/export runs
 * this after sign-in and the opening / database check.
 *
 * Owner, 30 Nov: at most 100 people per export, every export written to the activity
 * log (who, when, how many), and the claim lock kept on the server - another TA's
 * claimed candidate on this opening is left out and counted, never exported.
 */

export const MAX_EXPORT = 100;
export const EXPORT_FROM = ["pipeline", "scoops", "database-cvs", "database"] as const;
export type ExportFrom = (typeof EXPORT_FROM)[number];
export const EXPORT_COLUMNS = ["Name", "Phone", "Email", "LinkedIn", "Current designation", "Current company"];

export type ExportBody = { from: ExportFrom; openingId: string | null; candidateIds: string[] };

export function readExportBody(body: unknown): { ok: true; value: ExportBody } | { ok: false; message: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: "Nothing was sent." };
  const b = body as Record<string, unknown>;
  if (typeof b.from !== "string" || !(EXPORT_FROM as readonly string[]).includes(b.from)) return { ok: false, message: "Export from where? Reload the page." };
  const ids = Array.isArray(b.candidateIds) ? b.candidateIds : null;
  if (!ids || !ids.every((x) => typeof x === "string" && x.length > 0 && x.length < 64)) return { ok: false, message: "Tick at least one person." };
  const unique = [...new Set(ids as string[])];
  if (!unique.length) return { ok: false, message: "Tick at least one person." };
  if (unique.length > MAX_EXPORT) return { ok: false, message: `At most ${MAX_EXPORT} people per export. You ticked ${unique.length}.` };
  const openingId = typeof b.openingId === "string" && b.openingId ? b.openingId : null;
  if (b.from !== "database" && !openingId) return { ok: false, message: "Which opening is this for? Reload and try again." };
  return { ok: true, value: { from: b.from as ExportFrom, openingId, candidateIds: unique } };
}

type Person = {
  id: string;
  fullName?: string | null;
  phone?: string | null;
  email?: string | null;
  linkedinUrl?: string | null;
  currentTitle?: string | null;
  currentEmployer?: string | null;
};

/**
 * The rows, in the order ticked. `holder(candidateId)` names who has claimed the person
 * on the export's opening (undefined/null = nobody); a desk-wide reader sees everyone.
 */
export function exportRows(
  ids: string[],
  person: (id: string) => Person | null | undefined,
  opts: { me: string; deskWide: boolean; holder: (candidateId: string) => string | null | undefined },
): { rows: string[][]; lockedOut: number; missing: number } {
  const rows: string[][] = [];
  let lockedOut = 0;
  let missing = 0;
  for (const id of ids) {
    const p = person(id);
    if (!p) {
      missing++;
      continue;
    }
    const held = opts.holder(id);
    if (held && held !== opts.me && !opts.deskWide) {
      lockedOut++;
      continue;
    }
    rows.push([p.fullName ?? "", p.phone ?? "", p.email ?? "", p.linkedinUrl ?? "", p.currentTitle ?? "", p.currentEmployer ?? ""].map((s) => String(s).trim()));
  }
  return { rows, lockedOut, missing };
}

/** "3 left out: another TA's" etc., said once under the download. */
export function exportNote(r: { rows: string[][]; lockedOut: number; missing: number }): string | null {
  const parts = [
    r.lockedOut ? `${r.lockedOut} left out: claimed by another TA` : "",
    r.missing ? `${r.missing} no longer on record` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") + "." : null;
}
