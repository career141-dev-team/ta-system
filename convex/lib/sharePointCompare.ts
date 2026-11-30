/**
 * Which CVs in the old SharePoint library does the TA System already hold?
 * (30 Nov 2026). Stage one: file name and size only, nothing is downloaded.
 * "unmatched" means "check the contents next", never "new".
 */

export interface SpFile {
  name: string;
  size: number;
  /** SharePoint's content fingerprint: equal hash and size = the same file. */
  hash: string | null;
  /** Folder path below the library root. */
  path: string;
}

export interface Known {
  /** nameKey of every CV file name in the database. */
  names: Set<string>;
  /** nameKey|size, where the database knows the size. */
  sized: Set<string>;
}

/** A file name without case, spacing or punctuation differences. */
export const nameKey = (fileName: string) =>
  fileName.normalize("NFKC").toLowerCase().replace(/\.(pdf|docx?|rtf)$/, "").replace(/[^\p{L}\p{N}]+/gu, "");

/** Names like "CV.pdf" or "resume (2).docx" say nothing about whose file it is. */
export const isGeneric = (key: string) => key.replace(/(curriculumvitae|resume|cv|my|new|updated?|final|copy|\d+)/g, "").length < 3;

export const isCv = (fileName: string) => /\.(pdf|docx?|rtf)$/i.test(fileName);

/** Year folders keep their year; everything else is grouped as "other". */
export const groupOf = (path: string) => /ORIGINAL\/(20\d\d)(\/|$)/.exec(path)?.[1] ?? "other";

export type Verdict = "have" | "likely" | "unmatched";

export function verdictOf(file: Pick<SpFile, "name" | "size">, known: Known): Verdict {
  const key = nameKey(file.name);
  if (isGeneric(key)) return "unmatched";
  if (known.sized.has(`${key}|${file.size}`)) return "have";
  return known.names.has(key) ? "likely" : "unmatched";
}

const RANK: Record<Verdict, number> = { unmatched: 0, likely: 1, have: 2 };

/**
 * Counts only: this goes to the release log of a public repository, so no file
 * name, path or person may appear in it. A file saved in several folders is
 * counted once, with its best match, under its latest year folder.
 */
export function report(files: SpFile[], known: Known) {
  const unique = new Map<string, { verdict: Verdict; group: string }>();
  let cvFiles = 0;
  for (const f of files) {
    if (!isCv(f.name)) continue;
    cvFiles++;
    const id = f.hash ? `${f.hash}|${f.size}` : `${f.path}/${f.name}`;
    const verdict = verdictOf(f, known);
    const group = groupOf(f.path);
    const seen = unique.get(id);
    if (!seen) unique.set(id, { verdict, group });
    else {
      if (RANK[verdict] > RANK[seen.verdict]) seen.verdict = verdict;
      if (group !== "other" && (seen.group === "other" || group > seen.group)) seen.group = group;
    }
  }
  const total = { have: 0, likely: 0, unmatched: 0 };
  const byYear: Record<string, typeof total> = {};
  for (const { verdict, group } of unique.values()) {
    total[verdict]++;
    (byYear[group] ??= { have: 0, likely: 0, unmatched: 0 })[verdict]++;
  }
  return { cvFiles, uniqueCvFiles: unique.size, total, byYear };
}
