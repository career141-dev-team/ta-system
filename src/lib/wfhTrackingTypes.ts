export const TRACKING_RETENTION_MS = 31 * 86400000;

export const TA_DOMAINS = [
  "ta-system.career141.com",
  "tasystem.career141.com",
  "new.career141.com",
  "aura.career141.com",
];

export const CATEGORIES: Record<string, string> = Object.fromEntries(
  Object.entries({
    "Recruiting": ["linkedin.com", "indeed.com", "glassdoor.com", "seek.com", "naukri.com", "monster.com", "ziprecruiter.com", "topjobs.lk", "ikman.lk", "rooster.jobs", "xpressjobs.lk"],
    "Email": ["mail.google.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "mail.yahoo.com"],
    "Communication": ["slack.com", "teams.microsoft.com", "teams.live.com", "meet.google.com", "zoom.us", "web.whatsapp.com", "calendar.google.com", "chat.google.com"],
    "Docs & work": ["career141.com", "docs.google.com", "drive.google.com", "sheets.google.com", "notion.so", "office.com", "sharepoint.com", "trello.com", "asana.com", "clickup.com", "monday.com", "atlassian.net", "chatgpt.com", "claude.ai", "localhost"],
    "Social": ["facebook.com", "instagram.com", "x.com", "twitter.com", "tiktok.com", "reddit.com", "pinterest.com", "snapchat.com"],
    "Entertainment": ["youtube.com", "netflix.com", "primevideo.com", "spotify.com", "twitch.tv", "disneyplus.com"],
    "Shopping": ["amazon.com", "ebay.com", "aliexpress.com", "daraz.lk", "temu.com"],
    "News": ["bbc.com", "cnn.com", "dailymirror.lk", "newsfirst.lk", "news.google.com"],
  }).flatMap(([category, domains]) => domains.map(domain => [domain, category])),
);

export const validDomain = (domain: unknown): domain is string =>
  typeof domain === "string" && domain.length <= 253 && /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(domain) && !domain.includes("..");

const NO_PAGE_DETAIL = new Set([
  "mail.google.com", "mail.yahoo.com", "accounts.google.com", "login.microsoftonline.com",
  "1password.com", "bitwarden.com", "lastpass.com", "dashlane.com",
]);

export function pageUrl(domain: string, path: string): string | null {
  const clean = domain.toLowerCase().replace(/^www\./, "");
  if (!validDomain(domain) || !path.startsWith("/") || path.includes("*")) return null;
  for (const blocked of NO_PAGE_DETAIL) {
    if (clean === blocked || clean.endsWith(`.${blocked}`)) return null;
  }
  return `https://${domain}${path}`;
}

export const TASK_CATALOG: Record<string, { label: string; group: string }> = {
  candidate_create: { label: "New candidate profile creation", group: "Candidate Profile" },
  candidate_update: { label: "Existing profile update", group: "Candidate Profile" },
  cv_upload: { label: "CV uploading", group: "Candidate Profile" },
  contact_update: { label: "Contact detail updates", group: "Candidate Profile" },
  employment_history: { label: "Employment history", group: "Candidate Profile" },
  qualification_update: { label: "Qualification updates", group: "Candidate Profile" },
  salary_details: { label: "Salary details", group: "Candidate Profile" },
  candidate_remarks: { label: "Candidate remarks", group: "Candidate Profile" },
  profile_categorisation: { label: "Profile categorisation", group: "Candidate Profile" },
  job_allocation: { label: "Job allocation", group: "Candidate Profile" },
  jd_prep: { label: "Job Description preparation", group: "Job & Sourcing" },
  job_post_create: { label: "Job post creation", group: "Job & Sourcing" },
  job_post_edit: { label: "Job post editing", group: "Job & Sourcing" },
  aura_job_create: { label: "AURA job creation", group: "Job & Sourcing" },
  linkedin_job_post: { label: "LinkedIn job posting", group: "Job & Sourcing" },
  linkedin_recruiter_post: { label: "LinkedIn Recruiter post", group: "Job & Sourcing" },
  snippet_create: { label: "Snippet creation", group: "Job & Sourcing" },
  snippet_edit: { label: "Snippet editing", group: "Job & Sourcing" },
  social_media_post: { label: "Social media posting", group: "Job & Sourcing" },
};

export interface TrackingRow {
  date: string;
  domain: string;
  foregroundMs: number;
  activeMs: number;
  idleMs: number;
  clicks: number;
  scrolls: number;
  movementSeconds: number;
  lastSeen: number;
}
export interface TrackingPageRow extends TrackingRow { path: string; title: string }
export interface TrackingReportRow extends TrackingRow { userId: string; name: string }
export interface TrackingReport {
  rows: TrackingReportRow[];
  devices: { userId: string; lastSyncAt: number; enabled: boolean; pageDetail: boolean; client: string; hostAccess: boolean }[];
}
export type TimelineKind = "page" | "outside" | "away" | "lunch" | "break";
export type BreakClassification = "lunch" | "approved_break";
export interface TimelineSegment {
  date: string; start: number; end: number; kind: TimelineKind;
  domain: string; path: string; title: string;
  task?: string; classifiedAs?: BreakClassification;
  activeMs: number; idleMs: number; movementSeconds: number; clicks: number;
  client?: string;
}
export interface ClickEvent { date: string; at: number; domain: string; path: string; label: string; link: string; client?: string }
export interface Timeline { segments: TimelineSegment[]; clicks: ClickEvent[]; next: number | null }
export interface PageList {
  pages: (Omit<TrackingPageRow, "date" | "domain" | "lastSeen">)[];
  total: number;
}
export interface JobPage { domain: string; path: string; foregroundMs: number; activeMs: number; clicks: number }

export interface DaySummary {
  date: string; workedMs: number; insideMs: number; outsideMs: number; awayMs: number;
  clicks: number; scrolls: number; movementSeconds: number; hasTimeline: boolean;
  taMs: number; recruitingMs: number;
}
export interface Analytics {
  days: DaySummary[];
  domains: { domain: string; category: string; foregroundMs: number; activeMs: number; clicks: number }[];
}
export interface Team { people: { userId: string; name: string; days: DaySummary[] }[] }
type Ms = { category: string; foregroundMs: number };
type SiteMs = { domain: string; category: string; foregroundMs: number };
export type GroupDay = DaySummary & { people: number };
export interface GroupPerson {
  userId: string; name: string; workedMs: number; insideMs: number; outsideMs: number; awayMs: number;
  taMs: number; recruitingMs: number; clicks: number; daysActive: number; avgWorkedMs: number; hasTimeline: boolean;
}
export interface Group { days: GroupDay[]; categories: Ms[]; domains: SiteMs[]; people: GroupPerson[] }
export type LinkedinKind = "profile" | "recruiter" | "job" | "other";
export interface LinkedinPage {
  date: string; kind: LinkedinKind; path: string; title: string; url: string | null; foregroundMs: number; clicks: number;
}
export interface LinkedinVisits { pages: LinkedinPage[]; truncated: boolean }
export interface IdleSession {
  id?: string;
  date: string;
  start: number;
  end: number;
  durationMs: number;
  kind: "away" | "lunch" | "break";
  classification: "lunch" | "approved_break" | "unclassified";
}
export interface IdleSummary {
  totalIdleMs: number;
  totalActiveMs: number;
  lunchMs: number;
  approvedBreakMs: number;
  unclassifiedIdleMs: number;
  idleFrequency: number;
  extended10mCount: number;
  extended10mMs: number;
  extended15mCount: number;
  extended15mMs: number;
  extended20mCount: number;
  extended20mMs: number;
  sessions: IdleSession[];
}

export const duration = (ms: number) => `${Math.floor(ms / 3600000)}h ${Math.floor(ms / 60000) % 60}m ${Math.floor(ms / 1000) % 60}s`;

export function trackingDay(time = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit" }).format(time);
}

export function validTrackingDate(value: string, now = Date.now()) {
  const start = Date.parse(`${value}T00:00:00+05:30`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(start) && trackingDay(start) === value && value <= trackingDay(now) && start > now - TRACKING_RETENTION_MS;
}

const SHORT = new Set(["hh", "jd", "eod"]);
const readable = (part: string) => part.length >= 20 ? `${part.slice(0, 6)}…` : SHORT.has(part) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1).replaceAll("-", " ");

export function taJob(path: string): { job: string; section: string } | null {
  const [top, job, ...rest] = path.split("?")[0].split("/").filter(Boolean);
  if (!job || !(top === "openings" && job !== "new" || top === "review" || top === "strategy" && job !== "manage")) return null;
  return { job, section: top !== "openings" ? readable(top) : rest.length ? rest.map(readable).join(" › ") : "Overview" };
}
