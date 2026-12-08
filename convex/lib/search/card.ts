/**
 * The model's profile answer into the card the chip search keeps (moved from
 * services/chip-search/build.ts on 8 Dec 2026, so the nightly build and the
 * card built at CV extraction (POST /cards) make the same card). Pure.
 *
 * `c` is the candidate record as the nightly export gives it (no email, phone
 * or link): gender and date of birth from it fill what the CV did not say.
 */
import { finishProfile, jsonOf } from "./profile";

export const merged = (c: any) => !!(c.mergedInto || c.mergedIntoId || c.mergedIntoCandidateId || c.status === "merged" || c.isDuplicate);
// shortcut: no such field exists on candidates (8 Dec 2026), so this is always null; wire it when a TA can verify years.
const taYears = (c: any) => (typeof c.verifiedExperienceYears === "number" ? c.verifiedExperienceYears : typeof c.taExperienceYears === "number" ? c.taExperienceYears : null);
const norm = (s: string) => (s || "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/\b(pvt|private|ltd|limited|plc|inc|llc|co)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const IT = /\b(it|i\.t\.|ict|information technology|information systems|it infrastructure)\b/i;
const BOSS = /\b(manager|head|director|lead|chief|cio|cto)\b/i;

/** Whether the record holds an email / a phone (export.sql, 28 Nov 2026). Nothing when an older export has no flags. */
export const contactFlags = (c: any): { hasEmail?: boolean; hasPhone?: boolean } => (typeof c?.hasEmail === "boolean" ? { hasEmail: c.hasEmail, hasPhone: c.hasPhone === true } : {});

/** The model's answer into a card, with the same checks the first build ran (run.ts + fix4). */
export function card(r: { id: string; text: string; date: string; c: any }, answer: string | null): any {
  const p: any = finishProfile({ id: r.id, cvText: r.text, cvDate: r.date, taYears: taYears(r.c), mergedInto: merged(r.c) ? "merged" : null, cvFileMissing: false }, jsonOf(answer));
  if (!p.gender && (r.c.gender === "Female" || r.c.gender === "Male")) { p.gender = r.c.gender.toLowerCase(); p.genderSource = `record:${r.c.genderSource ?? "unknown"}`; }
  if (!p.dob && typeof r.c.dateOfBirth === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.c.dateOfBirth)) { p.dob = r.c.dateOfBirth; p.dobSource = `record:${r.c.dateOfBirthSource ?? "unknown"}`; }
  p.answered = answer != null;
  const t = p.title || "";
  if ((IT.test(t) && BOSS.test(t) && !/project|product|program|sales|account|business|audit|risk|security officer|recruit|talent|hr|human|training|teacher|lecturer/i.test(t)) || /\b(cio|chief information officer|head of it)\b/i.test(t)) { p.roles = ["it_manager"]; p.family = "IT & Software"; }
  const age = p.dob ? (Date.now() - Date.parse(p.dob)) / (365.25 * 864e5) : null;
  if (p.years != null && (p.years > 45 || (age != null && p.years > age - 14))) { p.years = null; p.yearsSource = null; }
  const now = p.jobs?.[0]?.company ?? "";
  p.personKey = r.c.fileHash || `${norm(t)}|${norm(now)}|${p.years ?? ""}|${p.place ?? ""}`;
  p.titleKey = `${norm(t)}|${norm(now)}|${p.years ?? ""}`;
  p.builtAt = new Date().toISOString().slice(0, 10);
  Object.assign(p, contactFlags(r.c));
  return p;
}
