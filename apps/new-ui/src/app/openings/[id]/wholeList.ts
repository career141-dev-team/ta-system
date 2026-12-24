// The Database "See all" filters read everyone the search found (24 Dec 2026, owner): they used to
// count only the 60 people loaded, so "Nuwara Eliya, 2-8 years" said nobody while 1,330 were unread.
// The pure half (no React), checked by tests/uidatabase.test.ts.
import type { Person } from "../../database/aura";
import type { MoreRow } from "../../database/live";

/** How many ids go in one background read; the server reads no more than this at a time. */
export const READ_BATCH = 200;
/** How many matches are drawn at a time. */
export const SHOW_STEP = 60;

const nameKey = (p: Person) => {
  const name = p.name.trim().toLowerCase();
  // People with no name saved are not each other's repeats (as oneEach on the server).
  return !name || name === "unnamed candidate" ? "" : `${name}|${p.company.trim().toLowerCase()}`;
};

/** The next ids to read: in search order, leaving out the ones already asked for. */
export const nextBatch = (rest: MoreRow[] | undefined, asked: ReadonlySet<string>): MoreRow[] => {
  const out: MoreRow[] = [];
  for (const r of rest ?? []) {
    if (asked.has(r[0])) continue;
    out.push(r);
    if (out.length === READ_BATCH) break;
  }
  return out;
};

/** Loaded people, then the ones read for the filters: the search's order, one row per person, nobody already taken off. */
export function everyone(loaded: Person[], read: Person[], left: readonly string[]): Person[] {
  if (!read.length) return loaded;
  const gone = new Set(left);
  const ids = new Set<string>();
  const names = new Set<string>();
  const out: Person[] = [];
  for (const p of [...loaded, ...read]) {
    const key = nameKey(p);
    if (gone.has(p.id) || ids.has(p.id) || (key && names.has(key))) continue;
    ids.add(p.id);
    if (key) names.add(key);
    out.push(p);
  }
  return out;
}
