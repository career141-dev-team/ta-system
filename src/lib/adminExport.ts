import { z } from "zod";

export const STAGE_SCOPES = [
  "shortlisted",
  "director",
  "selected",
  "all",
] as const;
export type StageScope = (typeof STAGE_SCOPES)[number];

export const LAYOUTS = ["by_position", "by_ta"] as const;
export type ExportLayout = (typeof LAYOUTS)[number];

export const SOURCE_CATEGORIES = [
  "LinkedIn Post",
  "LinkedIn Search / Headhunting (L)",
  "Database / SCOOP",
  "Website / Email Campaign",
  "WhatsApp",
  "Meta Campaign",
  "Workable",
  "Manual Upload",
  "Moved from Another Job",
  "Other",
] as const;
export type SourceCategory = (typeof SOURCE_CATEGORIES)[number];

export const exportFiltersSchema = z.object({
  jobIds: z.array(z.string().min(1)).max(500).default([]),
  taIds: z.array(z.string().min(1)).max(200).default([]),
  stageScope: z.enum(STAGE_SCOPES).default("shortlisted"),
  sources: z.array(z.string().min(1)).max(20).default([]),
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  includeCvs: z.boolean().default(true),
  includeJd: z.boolean().default(true),
  includeCompanyDetails: z.boolean().default(true),
  includeLinks: z.boolean().default(true),
  groupCvsBySource: z.boolean().default(false),
  layout: z.enum(LAYOUTS).default("by_position"),
});

export type ExportFilters = z.infer<typeof exportFiltersSchema>;

const SHORTLISTED_STAGES = new Set([
  "ta_shortlist",
  "ai_call",
  "follow_up",
  "second_shortlist",
  "director_shortlist",
  "client_review",
  "interview",
  "offer",
  "placed",
]);

const DIRECTOR_STAGES = new Set([
  "director_shortlist",
  "client_review",
  "interview",
  "offer",
  "placed",
]);

const SELECTED_STAGES = new Set([
  "client_review",
  "interview",
  "offer",
  "placed",
]);

export function matchesStageScope(
  stage: string,
  scope: StageScope,
  taShortlistStatus?: string | null,
): boolean {
  if (scope === "all") return true;
  if (scope === "shortlisted") {
    return SHORTLISTED_STAGES.has(stage) || taShortlistStatus === "shortlisted";
  }
  if (scope === "director") return DIRECTOR_STAGES.has(stage);
  if (scope === "selected") return SELECTED_STAGES.has(stage);
  return true;
}

export function isShortlistedStage(stage: string, taShortlistStatus?: string | null): boolean {
  return SHORTLISTED_STAGES.has(stage) || taShortlistStatus === "shortlisted";
}

export function isDirectorShortlistedStage(stage: string): boolean {
  return DIRECTOR_STAGES.has(stage);
}

/** Deterministic source classification from stored application fields (no AI). */
export function deriveSource(app: {
  sourceChannel?: string | null;
  taSourcingChannel?: string | null;
  jobPostId?: string | null;
  scoopByUserId?: string | null;
  scoopFromUserId?: string | null;
  movedFrom?: { jobTitle?: string | null; postTitle?: string | null; copied?: boolean } | null;
}): { category: SourceCategory; code: string } {
  const code = (app.taSourcingChannel ?? "").trim().toUpperCase();
  const raw = (app.sourceChannel ?? "").trim().toLowerCase();

  if (app.movedFrom) {
    return {
      category: "Moved from Another Job",
      code: code || (app.movedFrom.copied ? "COPIED" : "MOVED"),
    };
  }
  if (code === "SCOOP" || app.scoopFromUserId || app.scoopByUserId) {
    return { category: "Database / SCOOP", code: code || "SCOOP" };
  }
  if (code === "L" || code === "HH" || raw === "headhunting" || raw === "linkedin_search") {
    return { category: "LinkedIn Search / Headhunting (L)", code: code || "L" };
  }
  if (raw === "whatsapp" || code === "WA") {
    return { category: "WhatsApp", code: code || "WA" };
  }
  if (raw === "meta_campaign" || code === "FB" || code === "IM") {
    return { category: "Meta Campaign", code: code || "FB" };
  }
  if (raw === "email_campaign" || raw === "website" || code === "E") {
    return { category: "Website / Email Campaign", code: code || "E" };
  }
  if (raw === "workable") {
    return { category: "Workable", code: code || "WORKABLE" };
  }
  if (raw === "linkedin" || app.jobPostId) {
    return { category: "LinkedIn Post", code: code || "LINKEDIN" };
  }
  if (raw === "manual_upload" || code === "DA") {
    return { category: "Manual Upload", code: code || "DA" };
  }
  return { category: "Other", code: code || raw.toUpperCase() || "OTHER" };
}

/** Windows/macOS/ZIP-safe path segment (no traversal, no forbidden chars). */
export function safePathSegment(raw: string | null | undefined, maxLen = 72): string {
  const cleaned = String(raw ?? "")
    .replace(/\.\.+/g, " ")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen)
    .replace(/[. ]+$/, "");
  return cleaned || "Unnamed";
}

/** Ensures every file path in a ZIP is unique (case-insensitive) by appending " (2)", etc. */
export function uniqueZipPath(path: string, used: Set<string>): string {
  const lower = path.toLowerCase();
  if (!used.has(lower)) {
    used.add(lower);
    return path;
  }
  const slash = path.lastIndexOf("/");
  const dir = slash >= 0 ? path.slice(0, slash + 1) : "";
  const file = slash >= 0 ? path.slice(slash + 1) : path;
  const dot = file.lastIndexOf(".");
  const stem = dot > 0 ? file.slice(0, dot) : file;
  const ext = dot > 0 ? file.slice(dot) : "";
  for (let n = 2; ; n++) {
    const candidate = `${dir}${stem} (${n})${ext}`;
    if (!used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase());
      return candidate;
    }
  }
}

/** Excel-safe CSV cell (neutralizes formula injection and properly quotes). */
export function csvCell(value: unknown): string {
  let s = value == null ? "" : String(value);
  if (s && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvRow(values: unknown[]): string {
  return values.map(csvCell).join(",") + "\r\n";
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return "\uFEFF" + csvRow(headers) + rows.map(csvRow).join("");
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value >= 10 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

export function shortId(id: string | null | undefined): string {
  if (!id) return "unknown";
  return id.slice(-6);
}

export function dateBoundaryMs(dateStr: string | undefined, endOfDay: boolean): number | undefined {
  if (!dateStr) return undefined;
  const ms = Date.parse(endOfDay ? `${dateStr}T23:59:59.999Z` : `${dateStr}T00:00:00.000Z`);
  return Number.isFinite(ms) ? ms : undefined;
}

export function formatJobDescriptionText(job: {
  id: string;
  title: string;
  clientName: string;
  clientIndustry?: string;
  status: string;
  seniorityLevel?: string;
  experienceMinYears?: number;
  experienceMaxYears?: number;
  location?: string;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  requiredSkills?: string[];
  niceToHaveSkills?: string[];
  jobDescription?: string;
  taLeadName?: string | null;
}): string {
  const lines: string[] = [
    `${job.clientName} — ${job.title}`,
    "=".repeat(Math.min(80, Math.max(20, `${job.clientName} — ${job.title}`.length))),
    "",
    `Position ID: ${job.id}`,
    `Client: ${job.clientName}`,
    ...(job.clientIndustry ? [`Industry: ${job.clientIndustry}`] : []),
    `Status: ${job.status}`,
    ...(job.taLeadName ? [`TA Lead: ${job.taLeadName}`] : []),
    ...(job.seniorityLevel ? [`Seniority: ${job.seniorityLevel}`] : []),
    ...(job.experienceMinYears != null
      ? [`Experience: ${job.experienceMinYears}${job.experienceMaxYears ? `–${job.experienceMaxYears}` : "+"} years`]
      : []),
    ...(job.location ? [`Location: ${job.location}`] : []),
    ...(job.salaryMin != null || job.salaryMax != null
      ? [`Salary: ${job.salaryCurrency ?? ""} ${job.salaryMin ?? "?"} – ${job.salaryMax ?? "?"}`.trim()]
      : []),
    ...(job.requiredSkills?.length ? ["", "Required Skills:", ...job.requiredSkills.map((s) => `  - ${s}`)] : []),
    ...(job.niceToHaveSkills?.length ? ["", "Nice-to-Have Skills:", ...job.niceToHaveSkills.map((s) => `  - ${s}`)] : []),
    "",
    "Job Description",
    "---------------",
    job.jobDescription?.trim() || "(No job description recorded.)",
    "",
  ];
  return lines.join("\n");
}
