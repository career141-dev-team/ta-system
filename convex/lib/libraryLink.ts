/**
 * Which AURA person an old SharePoint library CV belongs to, read without AI
 * (16 Dec 2026, owner: "link them"). 3,902 library CVs were left out of the bulk
 * reading because Uzmaan's check had already found the person in AURA, but his
 * list did not say who. The file itself does: its email or phone.
 *
 * Proof, as lib/sameCandidate: an email or phone that exactly one person holds,
 * AND the name agrees - the file name is their name, or every word of their
 * name (two or more) is written in the CV. A referee's or agency's contact is
 * held by someone else and their name is not the CV's, so it does not link.
 * Pure, tested in tests/librarylink.test.ts.
 */
import { namesAgree, nameWords, phoneKey } from "./samePerson";
import { nameFromFile } from "./search/importSave";

/** Emails and phone keys (last 9 digits) written in a CV's text. */
export function contactsOf(text: string): { emails: string[]; phones: string[] } {
  const emails = new Set<string>();
  for (const m of text.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) emails.add(m[0].toLowerCase().replace(/\.+$/, ""));
  const phones = new Set<string>();
  for (const m of text.matchAll(/\+?\d[\d\s\-().]{7,18}\d/g)) {
    const d = m[0].replace(/\D/g, "");
    if (d.length < 9 || d.length > 13) continue;
    // A 12-digit NIC (born 19xx/20xx) is not a phone; a number with 94 in front is.
    if (d.length === 12 && /^(19|20)/.test(d)) continue;
    const k = phoneKey(d);
    if (k) phones.add(k);
  }
  return { emails: [...emails].slice(0, 5), phones: [...phones].slice(0, 5) };
}

/** Does this held person's name belong to the CV: its file name, or their whole name written in it. */
export function nameFits(heldName: string | null | undefined, fileName: string, text: string): boolean {
  const fromFile = nameFromFile(fileName);
  if (fromFile && namesAgree(fromFile, heldName)) return true;
  const words = nameWords(heldName).filter((w) => w.length > 1);
  if (words.length < 2) return false;
  const inText = new Set(nameWords(text));
  return words.every((w) => inText.has(w));
}
