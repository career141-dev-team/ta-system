/**
 * Which SharePoint files go into R2, and under what name (7 Dec 2026, owner: "get
 * all CVs and all master sheets exactly like SharePoint into our system").
 * Pure rules, tested in tests/sharepointcopy.test.ts.
 */

/** Only the CV library's ORIGINAL folder is copied. */
export const FROM = "/CVUploads/ORIGINAL";
/** Every copy sits under this, with SharePoint's own folders and names after it. */
export const PREFIX = "sharepoint";
/** ponytail: a file is streamed, but one action must finish it; the CVs are a few MB.
 *  Bigger (the old backup zips) are counted and left. Raise it, or copy those by hand. */
export const MAX_BYTES = 300 * 1024 * 1024;

export type SpItem = { id: string; name: string; size: number; path: string; type?: string };

/** "/drive/root:/CVUploads/ORIGINAL/2025/X" -> "/CVUploads/ORIGINAL/2025/X". */
export const folderOf = (parentPath: string) => decodeURIComponent(parentPath.split("root:")[1] ?? "");

/** The R2 key: exactly SharePoint's path. */
export const keyOf = (f: Pick<SpItem, "path" | "name">) => `${PREFIX}${f.path}/${f.name}`;

/** Why a file under ORIGINAL is not copied, or null to copy it. */
export function skipOf(f: SpItem): "zip copy" | "too big" | "temp" | null {
  // OLD DATA.zip is a zipped copy of the OLD DATA folder, which is copied itself (owner, 7 Dec).
  if (f.path === FROM && /\.zip$/i.test(f.name)) return "zip copy";
  if (f.name.startsWith("~$")) return "temp";
  if (f.size > MAX_BYTES) return "too big";
  return null;
}

/** The top folder a file sits in (2022 ... 2026, OLD DATA), for the counts. */
export const groupOf = (f: SpItem) => f.path.slice(FROM.length + 1).split("/")[0] || "(top)";

/** What is still to copy: a key already in R2 with the same size is done. */
export function plan(files: SpItem[], have: Map<string, number>) {
  const todo: SpItem[] = [];
  const counts = { files: files.length, bytes: 0, copied: 0, toCopy: 0, toCopyBytes: 0, skipped: {} as Record<string, number>, byFolder: {} as Record<string, number> };
  for (const f of files) {
    counts.bytes += f.size;
    const g = groupOf(f);
    counts.byFolder[g] = (counts.byFolder[g] ?? 0) + 1;
    const why = skipOf(f);
    if (why) counts.skipped[why] = (counts.skipped[why] ?? 0) + 1;
    else if (have.get(keyOf(f)) === f.size) counts.copied++;
    else {
      todo.push(f);
      counts.toCopyBytes += f.size;
    }
  }
  counts.toCopy = todo.length;
  // The same order every run, so a stopped copy carries on in place.
  todo.sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  return { todo, counts };
}
