/**
 * The model's profile answer into the card the chip search keeps (moved from
 * services/chip-search/build.ts on 8 Dec 2026, so the nightly build and the
 * card built at CV extraction (POST /cards) make the same card). Pure.
 *
 * `c` is the candidate record as the nightly export gives it (no email, phone
 * or link): gender and date of birth from it fill what the CV did not say.
 */
import { finishProfile, jsonOf } from "./profile";
import { placeIdFor } from "./candidatePlace";
import { PLACE_BY_ID } from "./lists/places";
import { genderFromBio, genderFromSchool } from "./genderRules";

export const merged = (c: any) => !!(c.mergedInto || c.mergedIntoId || c.mergedIntoCandidateId || c.status === "merged" || c.isDuplicate);
// shortcut: no such field exists on candidates (8 Dec 2026), so this is always null; wire it when a TA can verify years.
const taYears = (c: any) => (typeof c.verifiedExperienceYears === "number" ? c.verifiedExperienceYears : typeof c.taExperienceYears === "number" ? c.taExperienceYears : null);
const norm = (s: string) => (s || "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/\b(pvt|private|ltd|limited|plc|inc|llc|co)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const IT = /\b(it|i\.t\.|ict|information technology|information systems|it infrastructure)\b/i;
const BOSS = /\b(manager|head|director|lead|chief|cio|cto)\b/i;

/** Whether the record holds an email / a phone (export.sql, 28 Nov 2026). Nothing when an older export has no flags. */
export const contactFlags = (c: any): { hasEmail?: boolean; hasPhone?: boolean } => (typeof c?.hasEmail === "boolean" ? { hasEmail: c.hasEmail, hasPhone: c.hasPhone === true } : {});

/**
 * The place by the full Sri Lanka reader when it puts the person in another district than the short list did
 * ("Kelaniya, Colombo" is Gampaha, not Colombo): 9 Dec 2026. Run on every new card and, each night, on every
 * kept one (build.ts), so stored cards are corrected too. True when the place changed.
 */
export function correctPlace(p: any, r: { text: string; c: any }): boolean {
  const held = p.place ?? null;
  const placed = placeIdFor(held, { location: r.c?.location, rawText: r.text });
  if (placed === held) return false;
  p.place = placed;
  p.country = placed ? PLACE_BY_ID.get(placed)?.country ?? null : null;
  return true;
}

/**
 * Deterministic school / executive-bio gender when a card has none of its own (or only a name guess):
 * 10 Dec 2026. Never overwrites explicit CV, NIC, or candidate-record gender. True when gender changed.
 */
export function correctGender(p: any, r: { text: string; c: any }): boolean {
  if (p.gender && p.genderFrom !== "name") return false;
  const fromSchool = genderFromSchool(r.text, r.c?.education);
  const hit = fromSchool ? { g: fromSchool.toLowerCase(), src: "school" } : null;
  const fromBio = !hit ? genderFromBio(r.text) : null;
  const chosen = hit ?? (fromBio ? { g: fromBio.toLowerCase(), src: "bio" } : null);
  if (!chosen || (p.gender === chosen.g && p.genderSource === chosen.src)) return false;
  p.gender = chosen.g;
  p.genderSource = chosen.src;
  delete p.genderFrom;
  return true;
}

/** The model's answer into a card, with the same checks the first build ran (run.ts + fix4). */
export function card(r: { id: string; text: string; date: string; c: any; asOf?: Date | null }, answer: string | null): any {
  const p: any = finishProfile({ id: r.id, cvText: r.text, cvDate: r.date, taYears: taYears(r.c), mergedInto: merged(r.c) ? "merged" : null, cvFileMissing: false, asOf: r.asOf }, jsonOf(answer));
  if (!p.gender && (r.c.gender === "Female" || r.c.gender === "Male")) { p.gender = r.c.gender.toLowerCase(); p.genderSource = `record:${r.c.genderSource ?? "unknown"}`; }
  if (!p.dob && typeof r.c.dateOfBirth === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.c.dateOfBirth)) { p.dob = r.c.dateOfBirth; p.dobSource = `record:${r.c.dateOfBirthSource ?? "unknown"}`; }
  p.answered = answer != null;
  correctPlace(p, r);
  correctGender(p, r);
  const t = p.title || "";
  if ((IT.test(t) && BOSS.test(t) && !/project|product|program|sales|account|business|audit|risk|security officer|recruit|talent|hr|human|training|teacher|lecturer/i.test(t)) || /\b(cio|chief information officer|head of it)\b/i.test(t)) { p.roles = ["it_manager"]; p.family = "IT & Software"; }
  const age = p.dob ? (Date.now() - Date.parse(p.dob)) / (365.25 * 864e5) : null;
  if (p.years != null && (p.years > 45 || (age != null && p.years > age - 14))) { p.years = null; p.yearsSource = null; (p.checks ??= []).push("years"); }
  else if (p.years != null && p.years > 40) (p.checks ??= []).push("years");
  const now = p.jobs?.[0]?.company ?? "";
  p.personKey = r.c.fileHash || `${norm(t)}|${norm(now)}|${p.years ?? ""}|${p.place ?? ""}`;
  p.titleKey = `${norm(t)}|${norm(now)}|${p.years ?? ""}`;
  p.builtAt = new Date().toISOString().slice(0, 10);
  Object.assign(p, contactFlags(r.c));
  return p;
}
