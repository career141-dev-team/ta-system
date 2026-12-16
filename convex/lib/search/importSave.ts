/**
 * Saving the read CVs into AURA (16 Dec 2026, owner: "save into AURA", PR 2 of the import).
 *
 * The full read (pastWork/cvRead readAll, 15 Dec) left one file per CV in R2,
 * handover/batch-001/ready/<hash>.json: the details Claude read, the chip card and the
 * vector. This turns one of those files into what a candidate row holds. No AI: every
 * value comes from the file, and nothing is guessed. Pure, so it is tested on its own
 * (tests/cvsave.test.ts); pastWork/cvSave.ts does the writing.
 */
import { deriveEducationFields, deriveSeniorityLevel } from "../../candidates/derivations";
import { decodeNic } from "./profile";

export type ImportPerson = { fileHash: string; fileName?: string; sourcePath?: string; ext?: string; emails?: string[]; phones?: string[]; nics?: string[]; linkedin?: string | null };
export type Ready = { fileHash: string; cvDate?: string | null; details?: any; card?: any; vector?: number[] | null };

/** Why a CV is not saved. */
export type Skip = "noAnswer" | "readAgain" | "notCv" | "noContact";

export const IMPORT_SOURCE = "sharepoint_library";
export const IMPORT_MODEL_TAG = "claude-haiku-5-5 (batch-001)";

/** What describes the CV file, not the person: never written onto someone already held. */
export const FILE_FIELDS = ["rawTextKey", "fileHash", "cvUploadId", "cvFileName", "isParsed", "hasEmbedding", "extractionModel", "sourceChannel", "status", "firstSeenAt"] as const;

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter((x): x is string => !!x) : []);
const uniq = (xs: string[]) => [...new Map(xs.map((x) => [x.toLowerCase(), x])).values()];

export function emailOf(xs: unknown): string | undefined {
  return list(xs).map((e) => e.toLowerCase()).find((e) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e));
}
export function phoneOf(xs: unknown): string | undefined {
  return list(xs).find((p) => p.replace(/\D/g, "").length >= 9);
}

/** The year folder a library CV sat in (lib/libraryCv.ts): the first 20xx in its path, else 0 (= old data). */
export function yearOfPath(path: string | undefined): number {
  const m = /(?:^|[^0-9])(20[0-3][0-9])(?:[^0-9]|$)/.exec(path ?? "");
  return m ? Number(m[1]) : 0;
}

const MIME: Record<string, string> = {
  pdf: "application/pdf", doc: "application/msword", rtf: "application/rtf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
};

export type Saved = {
  fields: Record<string, unknown>;
  jobHistory: { title: string; company: string; startDate?: string; endDate?: string }[];
  referees: { name: string; designation?: string; company?: string; contactNo?: string; email?: string; relationship?: string }[];
  upload: Record<string, unknown>;
};

/** One read CV as a candidate row, or why it is not saved. */
/**
 * A name that is no name (16 Dec 2026, first 200: "Candidate141" on a Career141-renamed CV whose real name is
 * only in the file name, "mohamaed Al sayed ahmad - Career141.pdf").
 */
export const isPlaceholderName = (n: unknown): boolean =>
  typeof n === "string" && /^\s*(candidate|cv|resume|curriculum vitae|name|career\s*141)[\s\d_-]*$|career\s*141/i.test(n);

// A file named for the job, not the person ("Senior Accountant.pdf"): no name from it.
const NOT_NAME = new Set(["manager", "engineer", "accountant", "executive", "officer", "assistant", "senior", "junior", "developer", "analyst", "sales", "marketing", "hr", "finance", "application", "applicant", "job", "position", "cover", "letter", "candidate", "intern", "trainee", "supervisor", "director", "head", "lead", "specialist", "consultant", "technician", "operator", "driver", "teacher", "nurse", "doctor", "designer", "coordinator"]);

/** A name with a note the reader kept: "R. Perera (as written in the passport)" -> "R. Perera". */
export const cleanName = (n: string | undefined): string | undefined => {
  const t = n?.replace(/\s*[([][^)\]]*[)\]]?\s*/g, " ").replace(/\s+/g, " ").trim();
  return t || undefined;
};

/** The person's name from the file name, when it plainly is one: one to five words of letters, no job words. */
export function nameFromFile(file: string | undefined): string | undefined {
  const t = (file ?? "").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/career\s*141/gi, " ")
    .replace(/[_\-()[\].,]+/g, " ").replace(/\d+/g, " ")
    .replace(/\b(cv|resume|curriculum vitae|updated|update|new|final|profile|copy|document|scan|scanned|image|doc|docx|pdf|draft|latest|my|of|for|the)\b/gi, " ").replace(/\s+/g, " ").trim();
  const words = t.split(" ").filter(Boolean);
  // One word counts when it is a real word (3+ letters): "Eyas - CAREER141.pdf", "hasan CV.pdf".
  if (!words.length || words.length > 5 || (words.length === 1 && words[0].length < 3) || !words.every((w) => /^\p{L}+$/u.test(w))) return undefined;
  if (words.some((w) => NOT_NAME.has(w.toLowerCase()))) return undefined;
  return words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(" ");
}

export function recordOf(p: ImportPerson, r: Ready | null): Saved | { skip: Skip } {
  if (!r) return { skip: "noAnswer" };
  const d = r.details, c = r.card ?? {};
  if (!d || typeof d !== "object") return { skip: "readAgain" };
  if (d.isCv === false) return { skip: "notCv" };

  const said = str(d.name);
  // No name on the CV, or a placeholder (16 Dec 2026): the file is often named for the person.
  const fullName = !said || isPlaceholderName(said) ? nameFromFile(p.fileName) : cleanName(said);
  const email = emailOf(d.emails) ?? emailOf(p.emails);
  const phone = phoneOf(d.phones) ?? phoneOf(p.phones);
  const linkedinUrl = str(d.linkedin) ?? str(p.linkedin);
  // Someone with no name, email or phone cannot be shown or reached (the chip search hides them too).
  if (!fullName && !email && !phone) return { skip: "noContact" };

  const jobs: any[] = Array.isArray(c.jobs) ? c.jobs : [];
  const jobHistory = jobs
    .filter((j) => str(j?.title) || str(j?.company))
    .map((j) => ({ title: str(j.title) ?? "Unknown Title", company: str(j.company) ?? "Unknown Company", startDate: str(j.start), endDate: str(j.end) }));
  const now = jobs[0];
  const title = str(c.title) ?? str(now?.title);
  const years = typeof c.years === "number" && c.years >= 0 && c.years <= 60 ? Math.round(c.years * 10) / 10 : undefined;

  const where = [d.town, d.district, d.province].map(str).filter(Boolean) as string[];
  const raw = str(d.country) ?? str(c.country);
  // 2026-12-16: the reader answers ISO codes ("LK"); AURA stores names ("Sri Lanka").
  const country = raw && /^[A-Za-z]{2}$/.test(raw) ? (new Intl.DisplayNames(["en"], { type: "region" }).of(raw.toUpperCase()) ?? raw) : raw;
  const location = uniq([...where, ...(country ? [country] : [])]).join(", ") || undefined;

  const education = (Array.isArray(d.education) ? d.education : [])
    // A row with only its kind ("school") says nothing.
    .filter((e: any) => str(e?.name) || str(e?.institution))
    .map((e: any) => ({
      degree: str(e?.name) ?? str(e?.kind),
      institution: str(e?.institution),
      year: typeof e?.year === "number" && e.year > 1950 && e.year < 2100 ? e.year : undefined,
      field: str(e?.field),
    }))
    .filter((e: any) => e.degree || e.institution);

  // Salary only as a monthly number, the way the desk keeps it; a yearly figure stays in the R2 file.
  const s = c.salary;
  const monthly = s && s.period === "month" && typeof s.amount === "number" && s.amount > 0 && str(s.currency) ? s : null;

  const skills = uniq([...list(c.skills), ...list(c.moreSkills)]).slice(0, 30);
  const certifications = uniq((Array.isArray(c.certifications) ? c.certifications : []).map((x: any) => str(x?.name ?? x)).filter(Boolean) as string[]);
  const languages = uniq([...list(c.languages), ...(Array.isArray(d.languages) ? d.languages.map((l: any) => str(l?.name ?? l)).filter(Boolean) : [])] as string[]);
  // The card was built without the CV text, so it never read the NIC (16 Dec 2026): read it here, as profile.ts does.
  const nic = [d.nic, ...(Array.isArray(p.nics) ? p.nics : [])].map(str).filter(Boolean).map((n) => decodeNic(n!)).find(Boolean) ?? null;
  const cardGender = c.gender === "male" || c.gender === "female" ? c.gender : undefined;
  const cardDob = typeof c.dob === "string" && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(c.dob) ? c.dob : undefined;
  const dob = cardDob ?? nic?.dob;
  const at = Date.now();

  const fields: Record<string, unknown> = {
    fullName, email, phone, phoneClean: phone?.replace(/\D/g, ""), linkedinUrl,
    location, nationality: str(c.nationality),
    ...(location ? { locationStructured: { raw_text: location, city: str(d.town) ?? null, region: str(d.district) ?? str(d.province) ?? null, country: country ?? null } } : {}),
    currentTitle: title, currentJobTitle: title,
    currentEmployer: now && (now.end == null || now.end === "present") ? str(now.company) : undefined,
    pastJobTitles: jobHistory.map((j) => j.title).filter((t) => t !== "Unknown Title"),
    totalExperienceYears: years, yearsOfExperience: years,
    seniorityLevel: deriveSeniorityLevel(years, title),
    skills: skills.length ? skills : undefined,
    education: education.length ? education : undefined,
    ...deriveEducationFields(education),
    certifications: certifications.length ? certifications : undefined,
    languages: languages.length ? languages : undefined,
    summary: str(d.summary),
    gender: cardGender ?? nic?.gender,
    genderSource: cardGender ? str(c.genderSource) : nic ? "nic" : undefined,
    dateOfBirth: dob, dateOfBirthSource: cardDob ? str(c.dobSource) ?? "cv" : dob ? "nic" : undefined,
    ...(monthly?.kind === "current" ? { currentSalary: monthly.amount, currentSalaryCurrency: monthly.currency } : {}),
    ...(monthly?.kind === "expected" ? { expectedSalary: monthly.amount, expectedSalaryCurrency: monthly.currency } : {}),
    noticePeriod: str(d.notice),
    noticePeriodDays: typeof c.noticeDays === "number" && c.noticeDays >= 0 ? c.noticeDays : undefined,
    employmentStatus: d.workingNow === true ? "employed" : undefined,
    // About the file, not the person.
    fileHash: p.fileHash, cvFileName: str(p.fileName), rawTextKey: `cv-rawtext/batch-001/${p.fileHash}.txt`,
    sourceChannel: IMPORT_SOURCE, extractionModel: IMPORT_MODEL_TAG, isParsed: true, hasEmbedding: false,
    status: "new", firstSeenAt: at, lastUpdatedAt: at,
  };
  for (const k of Object.keys(fields)) if (fields[k] === undefined) delete fields[k];

  const referees = (Array.isArray(d.referees) ? d.referees : [])
    .filter((x: any) => str(x?.name))
    .map((x: any) => Object.fromEntries(Object.entries({
      name: str(x.name)!, designation: str(x.title), company: str(x.company), contactNo: str(x.phone), email: str(x.email), relationship: str(x.relationship),
    }).filter(([, v]) => v !== undefined))) as Saved["referees"];

  const ext = (str(p.ext) ?? "pdf").toLowerCase();
  const upload = {
    fileName: str(p.fileName) ?? `${p.fileHash}.${ext}`, fileSize: 0, fileType: MIME[ext] ?? "application/octet-stream",
    fileHash: p.fileHash, s3Key: `cvs/batch-001/${p.fileHash}.${ext}`, storageProvider: "r2", source: IMPORT_SOURCE,
    uploadedBy: "batch-001", status: "processed", processingStage: "completed", completedAt: at, libraryYear: yearOfPath(p.sourcePath),
  };
  return { fields, jobHistory, referees, upload };
}

/** The fields that may go onto someone already held: no file fields, only what they lack (lib/fillBlanks). */
export function heldPatch(fields: Record<string, unknown>): Record<string, unknown> {
  const out = { ...fields };
  for (const k of FILE_FIELDS) delete out[k];
  delete out.lastUpdatedAt;
  return out;
}
