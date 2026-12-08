/**
 * CVs from the old SharePoint library (8 Dec 2026, owner: "a CV from the old library
 * never replaces a CV we already hold"). Library dates cannot be trusted (a moved or
 * re-saved file looks new) and every CV the TA System holds arrived from Aug 2026 on,
 * so the rule goes by where a CV came from, not by date:
 *   - a normal CV (upload, mail, scoop: no libraryYear) replaces as it always has;
 *   - a library CV never replaces a normal one: it is kept as history only;
 *   - between two library CVs, the later year folder wins (OLD DATA = 0).
 * Pure, tested in tests/librarycv.test.ts.
 */

type Upload = { libraryYear?: number };

/** True when the arriving CV must stay history and the held CV keeps its place. */
export function historyOnly(arriving: Upload | null | undefined, held: Upload | null | undefined): boolean {
  if (!arriving || !held || arriving.libraryYear === undefined) return false;
  if (held.libraryYear === undefined) return true;
  return arriving.libraryYear < held.libraryYear;
}

/** The library year of a SharePoint folder: "2025" -> 2025, "OLD DATA" or anything else -> 0. */
export const libraryYearOf = (folder: string) => (/^\d{4}$/.test(folder) ? Number(folder) : 0);
