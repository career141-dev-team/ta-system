export const MAX_BULK_CV = 30;
export const MAX_CV_BYTES = 10 * 1048576;
export const CV_EXT = /\.(pdf|docx?)$/i;

export type BulkCandidate = {
  id: string;
  name: string;
  noCv?: boolean;
};

export type MatchedRow = {
  key: string;
  file: File;
  candidateId: string; // "" = no match
  replaceOk: boolean; // for candidates who already have a CV (off by default)
  invalid?: string;
  status: "idle" | "uploading" | "done" | "error";
  pct: number;
  error?: string;
};

/** Normalize a string for name-in-filename matching (case, space, _, - insensitive). */
function normTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[_\-.,()[\]/\\]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/** Match a filename to a candidate by first+last name in either order. */
export function matchFileToCandidate(fileName: string, candidates: BulkCandidate[], taken: Set<string>): string {
  const fileToks = normTokens(fileName);
  const joined = ` ${fileToks.join(" ")} `;
  for (const c of candidates) {
    if (taken.has(c.id)) continue;
    const parts = normTokens(c.name);
    if (parts.length === 0) continue;
    const first = parts[0];
    const last = parts.length > 1 ? parts[parts.length - 1] : "";
    if (!last) {
      if (first.length >= 3 && joined.includes(` ${first} `)) return c.id;
      continue;
    }
    const hasFirst = joined.includes(` ${first} `) || fileToks.some((t) => t === first);
    const hasLast = joined.includes(` ${last} `) || fileToks.some((t) => t === last);
    if (hasFirst && hasLast) return c.id;
  }
  return "";
}

/** Build the initial checklist rows from picked/dropped files and ticked candidates. */
export function buildMatchRows(files: File[], candidates: BulkCandidate[]): MatchedRow[] {
  const taken = new Set<string>();
  return files.slice(0, MAX_BULK_CV).map((file, idx) => {
    let invalid: string | undefined;
    if (!CV_EXT.test(file.name)) invalid = "PDF or Word only";
    else if (file.size > MAX_CV_BYTES) invalid = "Over 10 MB";
    const candidateId = invalid ? "" : matchFileToCandidate(file.name, candidates, taken);
    if (candidateId) taken.add(candidateId);
    return {
      key: `${file.name}-${file.size}-${idx}`,
      file,
      candidateId,
      replaceOk: false,
      invalid,
      status: "idle",
      pct: 0,
    };
  });
}
