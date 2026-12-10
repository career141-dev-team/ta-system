/**
 * Gender from first names, read once and kept (owner 30 Nov 2026: "female only" found too few people,
 * because only about 12% of the cards say male or female - from an NIC number or a "Gender:" line).
 *
 * Each first name is asked once, in batches, and the answer is kept in a small file beside the cards
 * (gender-names.json). The next night only names never seen before are asked. A name that is not clear
 * stays "?" and gives nobody a gender. Only first names leave the server - never a surname, email,
 * phone or anything else about the person.
 *
 * The table (table.ts) uses the answer only where the card has no gender of its own, and marks it
 * gender_from = 'name', so a recorded gender always wins.
 */
import fs from "node:fs";
import { genderFromGivenName } from "../../convex/lib/search/genderRules";

export type G = "f" | "m" | "?";
export type AskNames = (system: string, user: string) => Promise<string | null>;

/** The first given name worth reading: initials ("K.", "A") and short bits are skipped. */
export function firstNameOf(full: string | null | undefined): string {
  const words = String(full ?? "").replace(/[^A-Za-z .'-]/g, " ").split(/[\s.]+/).filter((w) => w.length > 2);
  return (words[0] ?? "").toLowerCase();
}

export const GENDER_SYSTEM =
  'For each numbered first name (Sri Lankan Sinhala, Tamil, and Muslim, as well as Indian, Bangladeshi, Pakistani, Arabic/Middle Eastern, Western, African, and Southeast Asian names), say if it is a woman\'s name (f), a man\'s name (m), or not clear (?). Answer only a JSON object from each number to f, m or ?, for example {"1":"f","2":"m","3":"?"}, nothing else.';

const BATCH = 200;

/** Reads a model's answer for `count` names; null when it is not that JSON. */
export function readAnswer(text: string | null, count: number): G[] | null {
  if (!text) return null;
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let o: Record<string, unknown>;
  try { o = JSON.parse(text.slice(a, b + 1)); } catch { return null; }
  return Array.from({ length: count }, (_, i) => {
    const v = o[String(i + 1)];
    return v === "f" || v === "m" ? v : "?";
  });
}

/**
 * Asks for every first name in `names` that the kept answers do not hold yet, and returns all the
 * answers. A batch that fails is left unasked (tried again next time); `maxBatches` caps one run.
 */
export async function learnNames(names: Iterable<string>, known: Record<string, G>, ask: AskNames, opts: { maxBatches?: number; parallel?: number } = {}) {
  const todo = [...new Set([...names].filter((n) => n && !(n in known)))];
  const batches: string[][] = [];
  for (let i = 0; i < todo.length && batches.length < (opts.maxBatches ?? 600); i += BATCH) batches.push(todo.slice(i, i + BATCH));
  let next = 0, asked = 0, failed = 0;
  await Promise.all(Array.from({ length: opts.parallel ?? 4 }, async () => {
    while (next < batches.length) {
      const batch = batches[next++];
      const got = readAnswer(await ask(GENDER_SYSTEM, batch.map((n, i) => `${i + 1}. ${n}`).join("\n")), batch.length);
      if (!got) { failed++; continue; }
      batch.forEach((n, i) => { known[n] = got[i]; });
      asked += batch.length;
    }
  }));
  return { known, asked, failed, left: todo.length - asked };
}

export function readKnown(file: string): Record<string, G> {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; }
}

export function writeKnown(file: string, known: Record<string, G>) {
  fs.writeFileSync(file + ".new", JSON.stringify(known));
  fs.renameSync(file + ".new", file);
}

/** The gender a full name gives: instant curated given-name check first, then cached `known` map. */
export function genderOfName(full: string | null | undefined, known: Record<string, G>): "f" | "m" | undefined {
  const det = genderFromGivenName(full);
  if (det) return det === "Female" ? "f" : "m";
  const g = known[firstNameOf(full)];
  return g === "f" || g === "m" ? g : undefined;
}
