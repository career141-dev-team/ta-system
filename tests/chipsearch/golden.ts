/**
 * The golden set for the chip search (7 Dec 2026): a pool of INVENTED people
 * and queries whose right answers are known by construction, so a change to
 * the search can be measured instead of argued about.
 *
 * Why invented: the right answer for a real query needs a TA's judgement on
 * real candidates, and real candidates must not be copied off the server into
 * the repository. Here each query plants the people who fit it and the people
 * who miss by exactly one thing (the "traps"), inside a few thousand random
 * others. Whoever fits is decided by a plain rule over the finished profile
 * (`truth`), so the random others that happen to fit count too.
 *
 * What it measures: the search over PERFECT data. Whether a real CV was read
 * into the right role, employer and dates is a different question and is not
 * answered here.
 *
 * Two modes:
 *  - "rules":  no AI at all (the search as it runs when the model is down).
 *              Reading and ranking are both tested.
 *  - "oracle": the AI's two reads are replaced by the answer a perfect reader
 *              would give (`chips`, `job` below). Only the filtering and
 *              ranking are tested; the gap to "rules" is what reading costs.
 * The final AI check (the top-60 review) is not run in either mode.
 */
import { createSearch, type Ask } from "../../convex/lib/search/chipSearch";
import { finishProfile, yearsFromJobs } from "../../convex/lib/search/profile";
import { READER_SYSTEM } from "../../convex/lib/search/readerPrompt";
import { within, resolvePlace, widenLk } from "../../convex/lib/search/lists/places";
import { EMPLOYERS } from "../../convex/lib/search/lists/companies";
import { ROLE_BY_ID } from "../../convex/lib/search/lists/roles";
import { now } from "../../convex/lib/search/today";
import type { Profile } from "../../convex/lib/search/types";

// ── employers used in the queries (names exactly as in lists/companies.ts) ──
const MAS = "MAS Holdings", BRANDIX = "Brandix", HIRD = "Hirdaramani";
const DIALOG = "Dialog Axiata PLC", SLT = "Sri Lanka Telecom";
const UNILEVER = "Unilever Sri Lanka", NESTLE = "Nestlé Lanka", CBL = "Ceylon Biscuits Limited";
const COMBANK = "Commercial Bank of Ceylon", SAMPATH = "Sampath Bank", LOLC = "LOLC Finance";
const BIG4 = ["Deloitte", "PwC", "KPMG", "EY"];
const FILLER = ["Alpha Trading (Pvt) Ltd", "Ceylon Traders", "Lanka Holdings (Pvt) Ltd", "Orion Industries", "Pearl Enterprises", "Island Supplies", "Summit Services", "Harbour Group"];
// "Colombo" in a request means the district with its suburbs (readerPrompt placeId), not the city alone.
const COLOMBO = "lk-d-colombo", KANDY = widenLk(resolvePlace("Kandy")!)!;
const TOWNS = ["Nugegoda", "Colombo", "Kandy", "Galle", "Negombo", "Kurunegala", "Matara", "Jaffna"];

// ── a seeded random source, so the pool is the same on every run ──
let seed = 20261207;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const ys = (lo: number, hi: number) => lo + rnd() * (hi - lo);
const ym = (yearsAgo: number) => { const d = new Date(now().getTime() - yearsAgo * 365.25 * 864e5); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };

type Job = { company: string; role?: string; from: number; to?: number };
type Spec = { role: string; title?: string; level: number; place?: string; gender?: "male" | "female"; quals?: [string, string][]; jobs: Job[] };
const titleOf = (role: string) => { const t = ROLE_BY_ID.get(role)?.titles[0] ?? role; return t.replace(/\b\w/g, (c) => c.toUpperCase()); };

// The search reads the level from the title's words before the stored level, so a planted title carries its level word.
const LEVEL_TITLE = [(b: string) => `Trainee ${b}`, (b: string) => b, (b: string) => `Senior ${b}`, (b: string) => `${b} Team Lead`, (b: string) => `${b} Manager`, (b: string) => `Senior Manager - ${b}`, (b: string) => `Head of ${b}`, (b: string) => `Director - ${b}`, (b: string) => `Chief ${b} Officer`];

/** A career of `years`, split evenly over `cos` (newest first); an entry [company, role] is a job in another role. */
const career = (role: string, level: number, years: number, cos: (string | [string, string])[], o: Partial<Spec> = {}): Spec => ({
  role, level, ...o,
  jobs: cos.map((c, k) => {
    const [company, jr] = Array.isArray(c) ? c : [c, undefined];
    return { company, role: jr, from: (years * (k + 1)) / cos.length, to: k === 0 ? undefined : (years * k) / cos.length };
  }),
});

function build(id: string, s: Spec): Profile {
  const title = s.title ?? LEVEL_TITLE[s.level](titleOf(s.role));
  const raw = {
    roles: [s.role], level: s.level, title, residence: { place: s.place ?? "Nugegoda", country: "LK" }, gender: s.gender ?? null,
    jobs: s.jobs.map((j, k) => ({ role: j.role ?? s.role, level: k ? Math.max(0, s.level - 1) : s.level, title: k ? titleOf(j.role ?? s.role) : title, company: j.company, start: ym(j.from), end: j.to ? ym(j.to) : "present" })),
    qualifications: (s.quals ?? []).map(([id, status]) => ({ id, status })),
  };
  return finishProfile({ id, cvText: "", cvDate: `${ym(0.3)}-01`, taYears: null, mergedInto: null, cvFileMissing: false }, raw as never);
}

const yearsIn = (p: Profile, type: string) => p.jobs.filter((j) => j.companyTypes.includes(type)).reduce((n, j) => n + (yearsFromJobs([j]).years ?? 0), 0);
const atAny = (p: Profile, names: string[], role?: string) => p.jobs.some((j) => names.includes(j.company) && (!role || j.role === role));
const between = (x: number | null, lo: number, hi: number) => x != null && x >= lo && x <= hi;

export type Query = {
  id: string; text: string;
  /** What a perfect reader would answer for the chips (used in "oracle" mode). */
  chips: object[];
  /** What a perfect job reader would answer (used in "oracle" mode). */
  job: object;
  /** Who is planted: [tag, how many, how to make each]. Tags starting "trap-" are near misses. */
  plant: [string, number, (i: number) => Spec][];
  /** Who really fits, by a plain rule over the finished profile. */
  truth: (p: Profile) => boolean;
  /** A known limit of today's chips: measured and shown, not asserted. */
  gap?: string;
};
const J = (job: string, names: string[], more: object = {}) => ({ job, names, not: [], industry: [], types: [], level: null, key: [], mustQuals: [], industryOnly: false, ...more });
const role = (r: string) => ({ field: "role", values: [r], must: true, qualifier: "now" });
const years = (min: number | null, max: number | null) => ({ field: "years", min, max, must: true });
const level = (n: number) => ({ field: "level", min: n, max: n, must: false });

export const QUERIES: Query[] = [
  { id: "q01", text: "senior merchandiser, 8-12 years",
    chips: [role("merchandiser"), level(2), years(8, 12)], job: J("merchandiser", ["senior merchandiser", "merchandiser"], { level: 2 }),
    plant: [["ok", 12, () => career("merchandiser", 2, ys(8.5, 11.5), [pick(FILLER), pick(FILLER)], { title: "Senior Merchandiser" })],
      ["trap-junior", 6, () => career("merchandiser", 1, ys(2, 4), [pick(FILLER)])],
      ["trap-senior", 6, () => career("merchandiser", 2, ys(16, 22), [pick(FILLER), pick(FILLER)], { title: "Senior Merchandiser" })]],
    truth: (p) => p.roles[0] === "merchandiser" && between(p.years, 8, 12) },
  { id: "q02", text: "accountant colombo 3-5 years",
    chips: [role("accountant"), { field: "place", values: ["Colombo"], must: true }, years(3, 5)], job: J("accountant", ["accountant", "accounts executive"]),
    plant: [["ok", 12, () => career("accountant", 1, ys(3.4, 4.8), [pick(FILLER)], { place: pick(["Colombo", "Nugegoda"]) })],
      ["trap-kandy", 6, () => career("accountant", 1, ys(3.5, 4.5), [pick(FILLER)], { place: "Kandy" })],
      ["trap-senior", 6, () => career("accountant", 4, ys(12, 15), [pick(FILLER), pick(FILLER)], { place: "Colombo" })]],
    truth: (p) => p.roles[0] === "accountant" && within(p.place, COLOMBO) && between(p.years, 3, 5) },
  { id: "q03", text: "HR manager 10+ years",
    chips: [role("hr"), level(4), years(10, null)], job: J("hr manager", ["hr manager", "human resources manager"], { level: 4 }),
    plant: [["ok", 10, () => career("hr", 4, ys(10.5, 16), [pick(FILLER), pick(FILLER)], { title: "HR Manager" })],
      ["trap-exec", 6, () => career("hr", 1, ys(11, 14), [pick(FILLER)], { title: "HR Executive" })],
      ["trap-short", 6, () => career("hr", 4, ys(5, 7), [pick(FILLER)], { title: "HR Manager" })]],
    truth: (p) => p.roles[0] === "hr" && p.level === 4 && (p.years ?? 0) >= 10 },
  { id: "q04", text: "software engineer 5+ years not more than 8",
    chips: [role("software_engineer"), years(5, 8)], job: J("software engineer", ["software engineer", "developer"]),
    plant: [["ok", 12, () => career("software_engineer", 2, ys(5.5, 7.5), [pick(FILLER), pick(FILLER)])],
      ["trap-over", 6, () => career("software_engineer", 3, ys(11, 14), [pick(FILLER)])],
      ["trap-short", 6, () => career("software_engineer", 1, ys(2, 3.5), [pick(FILLER)])]],
    truth: (p) => p.roles[0] === "software_engineer" && between(p.years, 5, 8) },
  { id: "q05", text: "merchandiser ex MAS or Brandix",
    chips: [role("merchandiser"), { field: "company", values: [MAS, BRANDIX], qualifier: "ever", must: true }], job: J("merchandiser", ["merchandiser"]),
    plant: [["ok", 10, () => career("merchandiser", 2, ys(5, 10), [pick(FILLER), pick([MAS, BRANDIX])])],
      ["ok-now", 4, () => career("merchandiser", 2, ys(4, 9), [pick([MAS, BRANDIX])])],
      ["trap-never", 8, () => career("merchandiser", 2, ys(5, 10), [pick(FILLER), pick(FILLER)])],
      ["trap-notmerch", 6, () => career("accountant", 2, ys(5, 10), [pick([MAS, BRANDIX])])]],
    truth: (p) => p.roles[0] === "merchandiser" && atAny(p, [MAS, BRANDIX]) },
  { id: "q06", text: "merchandiser who worked as a merchandiser at MAS or Brandix",
    chips: [role("merchandiser"), { field: "company", values: [MAS, BRANDIX], qualifier: "ever", must: true }], job: J("merchandiser", ["merchandiser"]),
    gap: "a company chip cannot say which role was held there",
    plant: [["ok", 10, () => career("merchandiser", 2, ys(5, 10), [pick(FILLER), [pick([MAS, BRANDIX]), "merchandiser"]])],
      ["trap-otherrole", 10, () => career("merchandiser", 2, ys(5, 10), [pick(FILLER), [pick([MAS, BRANDIX]), pick(["warehouse", "admin", "hr"])]])]],
    truth: (p) => p.roles[0] === "merchandiser" && atAny(p, [MAS, BRANDIX], "merchandiser") },
  { id: "q07", text: "accountant currently at Dialog",
    chips: [role("accountant"), { field: "company", values: [DIALOG], qualifier: "now", must: true }], job: J("accountant", ["accountant"]),
    plant: [["ok", 8, () => career("accountant", 2, ys(3, 9), [DIALOG])],
      ["trap-ex", 8, () => career("accountant", 2, ys(5, 9), [pick(FILLER), DIALOG])],
      ["trap-othertelco", 6, () => career("accountant", 2, ys(3, 9), [SLT])]],
    truth: (p) => p.roles[0] === "accountant" && p.jobs[0]?.company === DIALOG && p.jobs[0].end === "present" },
  { id: "q08", text: "credit analyst with bank background",
    chips: [role("credit_analyst"), { field: "companyType", values: ["bank"], qualifier: "ever", must: true }], job: J("credit analyst", ["credit analyst", "credit officer"], { types: ["bank"], industry: ["bank"] }),
    plant: [["ok", 10, () => career("credit_analyst", 1, ys(3, 8), [pick([COMBANK, SAMPATH])])],
      ["trap-finco", 8, () => career("credit_analyst", 1, ys(3, 8), [LOLC])],
      ["trap-nonbank", 6, () => career("credit_analyst", 1, ys(3, 8), [pick(FILLER)])]],
    truth: (p) => p.roles[0] === "credit_analyst" && p.companyTypesEver.includes("bank") },
  { id: "q09", text: "sales manager FMCG 8-12 years",
    chips: [role("sales"), level(4), { field: "companyType", values: ["fmcg"], qualifier: "ever", must: true }, years(8, 12)], job: J("sales manager", ["sales manager"], { types: ["fmcg"], industry: ["fmcg", "unilever", "nestle", "biscuits", "foods", "beverages"], level: 4 }),
    plant: [["ok", 10, () => career("sales", 4, ys(8.5, 11.5), [pick([UNILEVER, NESTLE, CBL])], { title: "Sales Manager" })],
      ["trap-nonfmcg", 6, () => career("sales", 4, ys(9, 11), [pick(FILLER)], { title: "Sales Manager" })],
      ["trap-exec", 6, () => career("sales", 1, ys(9, 11), [pick([UNILEVER, NESTLE])], { title: "Sales Executive" })]],
    truth: (p) => p.roles[0] === "sales" && p.level === 4 && p.companyTypesEver.includes("fmcg") && between(p.years, 8, 12) },
  { id: "q10", text: "sales executive with at least 5 years in FMCG",
    chips: [role("sales"), { field: "companyType", values: ["fmcg"], qualifier: "ever", must: true }, years(5, null)], job: J("sales executive", ["sales executive"], { types: ["fmcg"], industry: ["fmcg", "unilever", "nestle", "biscuits", "foods", "beverages"] }),
    gap: "no chip for years inside one industry; the years chip counts the whole career",
    plant: [["ok", 10, () => ({ role: "sales", level: 1, title: "Sales Executive", jobs: [{ company: pick([UNILEVER, NESTLE]), from: 6.5 }, { company: pick(FILLER), from: 12, to: 6.5 }] })],
      ["trap-short", 8, () => ({ role: "sales", level: 1, title: "Sales Executive", jobs: [{ company: pick(FILLER), from: 8 }, { company: pick([UNILEVER, NESTLE]), from: 10, to: 8 }] })]],
    truth: (p) => p.roles[0] === "sales" && yearsIn(p, "fmcg") >= 5 },
  { id: "q11", text: "head of finance Big 4 background 12+ years",
    chips: [role("accountant"), level(6), { field: "companyType", values: ["big4"], qualifier: "ever", must: true }, years(12, null)], job: J("head of finance", ["head of finance", "finance head"], // "ey" is left out of the words on purpose: as a substring it also matches "honey", "keyboard", "journey".
      { types: ["big4"], industry: ["deloitte", "pwc", "kpmg", "ernst"], level: 6 }),
    plant: [["ok", 8, () => career("accountant", 6, ys(13, 18), [pick(FILLER), pick(BIG4)], { title: "Head of Finance" })],
      ["trap-mgr", 6, () => career("accountant", 4, ys(13, 16), [pick(FILLER), pick(BIG4)], { title: "Finance Manager" })],
      ["trap-nobig4", 6, () => career("accountant", 6, ys(13, 17), [pick(FILLER), pick(FILLER)], { title: "Head of Finance" })]],
    truth: (p) => p.roles[0] === "accountant" && (p.level ?? 0) >= 6 && p.companyTypesEver.includes("big4") && (p.years ?? 0) >= 12 },
  { id: "q12", text: "female accountant Colombo CIMA",
    chips: [{ field: "gender", values: ["female"], must: true }, role("accountant"), { field: "place", values: ["Colombo"], must: true }, { field: "qualification", values: ["cima"], qualifier: "part_qualified", must: true }], job: J("accountant", ["accountant"]),
    plant: [["ok", 8, () => career("accountant", 2, ys(4, 9), [pick(FILLER)], { gender: "female", place: "Colombo", quals: [["cima", pick(["member", "part_qualified"])]] })],
      ["trap-male", 6, () => career("accountant", 2, ys(4, 9), [pick(FILLER)], { gender: "male", place: "Colombo", quals: [["cima", "member"]] })],
      ["trap-nocima", 6, () => career("accountant", 2, ys(4, 9), [pick(FILLER)], { gender: "female", place: "Colombo" })]],
    truth: (p) => p.gender === "female" && p.roles[0] === "accountant" && within(p.place, COLOMBO) && p.quals.some((q) => q.id === "cima") },
  { id: "q13", text: "software engineer not in Colombo",
    chips: [role("software_engineer"), { field: "place", values: ["Colombo"], not: true, must: true }], job: J("software engineer", ["software engineer", "developer"]),
    plant: [["ok", 10, () => career("software_engineer", 2, ys(3, 9), [pick(FILLER)], { place: pick(["Kandy", "Galle", "Kurunegala", "Matara"]) })],
      ["trap-colombo", 8, () => career("software_engineer", 2, ys(3, 9), [pick(FILLER)], { place: pick(["Colombo", "Nugegoda"]) })]],
    truth: (p) => p.roles[0] === "software_engineer" && !!p.place && p.country === "LK" && !within(p.place, COLOMBO) },
  { id: "q14", text: "finance manager apparel industry 10+ years",
    chips: [role("accountant"), level(4), { field: "companyType", values: ["apparel"], qualifier: "ever", must: true }, years(10, null)], job: J("finance manager", ["finance manager"], { types: ["apparel"], industry: ["apparel", "garment", "clothing", "textile", "knit", "mas", "brandix", "hirdaramani"], level: 4 }),
    plant: [["ok", 8, () => career("accountant", 4, ys(10.5, 15), [pick(FILLER), pick([MAS, BRANDIX, HIRD])], { title: "Finance Manager" })],
      ["trap-bank", 6, () => career("accountant", 4, ys(11, 14), [pick([COMBANK, SAMPATH])], { title: "Finance Manager" })],
      ["trap-exec", 6, () => career("accountant", 1, ys(11, 14), [pick([MAS, BRANDIX])], { title: "Accounts Executive" })]],
    truth: (p) => p.roles[0] === "accountant" && p.level === 4 && p.companyTypesEver.includes("apparel") && (p.years ?? 0) >= 10 },
  { id: "q15", text: "nurse in Kandy",
    chips: [role("nurse"), { field: "place", values: ["Kandy"], must: true }], job: J("nurse", ["nurse", "staff nurse"]),
    plant: [["ok", 10, () => career("nurse", 1, ys(2, 9), [pick(FILLER)], { place: "Kandy" })],
      ["trap-colombo", 6, () => career("nurse", 1, ys(2, 9), [pick(FILLER)], { place: "Colombo" })]],
    truth: (p) => p.roles[0] === "nurse" && within(p.place, KANDY) },
];

const BACKGROUND = 30000;
const BG_ROLES = ["accountant", "hr", "sales", "marketing", "software_engineer", "merchandiser", "nurse", "customer_service", "admin", "procurement", "credit_analyst", "civil_engineer", "supply_chain", "receptionist", "chef", "data_analyst", "auditor", "business_analyst", "warehouse", "key_account"];
const ALL_EMPLOYERS = EMPLOYERS.map((e) => e.name);

/** Which group each person was planted in ("bg" for the random background), by id. */
export const TAG = new Map<string, string>();
let built: Profile[] | null = null;

/** The invented pool: random background people plus every query's planted people. Built once per process. */
export function buildPool(): Profile[] {
  if (built) return built;
  const pool: Profile[] = [];
  for (let i = 0; i < BACKGROUND; i++) {
    const total = ys(0.5, 24), n = 1 + Math.floor(rnd() * 3), r = pick(BG_ROLES);
    const cos = Array.from({ length: n }, () => (rnd() < 0.45 ? pick(ALL_EMPLOYERS) : pick(FILLER)));
    const lvl = total < 3 ? 1 : total < 6 ? 2 : total < 9 ? 3 : total < 13 ? 4 : total < 17 ? 5 : 6;
    const s = career(r, Math.max(0, Math.min(8, lvl + Math.round(rnd() * 2 - 1))), total, cos, {
      place: rnd() < 0.5 ? pick(["Colombo", "Nugegoda"]) : pick(TOWNS), ...(rnd() < 0.12 ? { gender: pick(["male", "female"] as const) } : {}),
      ...(r === "accountant" && rnd() < 0.25 ? { quals: [["cima", "part_qualified"]] as [string, string][] } : {}),
    });
    pool.push(build(`bg-${i}`, s));
  }
  for (const q of QUERIES) for (const [tag, n, make] of q.plant) for (let i = 0; i < n; i++) pool.push(build(`${q.id}-${tag}-${i}`, make(i)));
  // Shuffled, so a tie in score is not settled by who was planted first (that favoured the right people).
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  // Opaque ids: the search breaks score ties by id, so a readable id would favour whoever was named first.
  pool.forEach((p, i) => { TAG.set(`c${i}`, p.id.replace(/-d+$/, "")); p.id = `c${i}`; });
  return (built = pool);
}

export type Mode = "rules" | "oracle";
export type Row = { id: string; text: string; truthN: number; found: number; atK: number; k: number; rPrec: number; traps10: number; shown: number; gap?: string };

/** Run every query; one row each. `atK` = of the first k=min(10, truthN) places, how many fit. */
export async function runGolden(mode: Mode): Promise<Row[]> {
  const pool = buildPool();
  const rows: Row[] = [];
  let cur: Query = QUERIES[0];
  const ask: Ask = async (system) => {
    if (mode === "rules") return null;
    if (system === READER_SYSTEM) return JSON.stringify({ chips: cur.chips, question: null, unread: [] });
    return system.startsWith("A recruiter in Sri Lanka typed") ? JSON.stringify(cur.job) : null;
  };
  const search = createSearch(pool, ask);
  for (const q of QUERIES) {
    cur = q;
    const r = await search([q.text], { inspect: false });
    const truth = new Set(pool.filter(q.truth).map((p) => p.id));
    const ids: string[] = r.all.map((h: any) => h.card.id);
    const k = Math.min(10, truth.size), R = Math.min(50, truth.size);
    const isTrap = (id: string) => (TAG.get(id) ?? "").startsWith(`${q.id}-trap-`) && !truth.has(id);
    rows.push({
      id: q.id, text: q.text, truthN: truth.size, gap: q.gap, shown: ids.length,
      found: ids.filter((id) => truth.has(id)).length / truth.size,
      atK: ids.slice(0, k).filter((id) => truth.has(id)).length / k, k,
      rPrec: ids.slice(0, R).filter((id) => truth.has(id)).length / R,
      traps10: ids.slice(0, 10).filter(isTrap).length,
    });
  }
  return rows;
}
