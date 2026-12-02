/**
 * Database matches from the chip search (2 Dec 2026, step 2; owner approved
 * the plan). The opening is written as one request (lib/search/openingRequest)
 * and sent to the chip search service (services/chip-search, on the backend's
 * Docker network like Qdrant); its answer becomes match rows
 * (lib/search/chipMatch), minus everyone already on the opening, taken off it
 * with "Not for this job", or on its Excel Tables.
 *
 * `preview` SAVES NOTHING: it is for comparing the new list with the old
 * engine's on real openings before anything changes (run_function through the
 * release pipeline). The old reverse match (matching/agent2) is untouched.
 */
import { v } from "convex/values";
import { internalAction, internalQuery } from "../_generated/server";
import { makeFunctionReference } from "convex/server";
import type { Id } from "../_generated/dataModel";
import { openingRequest } from "../lib/search/openingRequest";
import { chipMatchRows, type ChipHitIn } from "../lib/search/chipMatch";

const URL_DEFAULT = "http://chip-search:3311/search";
/** The search's own AI check can take a while on a cold service; the Database chat waits the same. */
const WAIT_MS = 60_000;
/** Bounded reads: an opening with more rows than this is not a real one. */
const MAX_ROWS = 2_000;

/** Research's "Similar designation" line as a list (the same rule as src/lib/similarTitles.ts). */
function similarOf(line: unknown, title: string): string[] {
  const own = title.toLowerCase().trim();
  return String(line ?? "")
    .split(/[;\n]/)
    .map((t) => t.replace(/^[\s\-•*"']+|[\s"'.]+$/g, "").replace(/\s+/g, " "))
    .filter((t) => t.length >= 2 && t.length <= 80 && t.toLowerCase() !== own);
}

/** What the request is written from, and who must not be suggested again. */
export const openingForChip = internalQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    if (!job) return null;
    const research = await ctx.db.query("researchReports").withIndex("by_opening", (q) => q.eq("openingId", jobId)).first();
    const exclude = new Set<string>();
    const apps = await ctx.db.query("applications").withIndex("by_job_active", (q) => q.eq("jobId", jobId)).take(MAX_ROWS);
    for (const a of apps) exclude.add(String(a.candidateId));
    for (const x of await ctx.db.query("matchExclusions").withIndex("by_opening", (q) => q.eq("openingId", jobId)).take(MAX_ROWS)) exclude.add(String(x.candidateId));
    for (const l of await ctx.db.query("linkVault").withIndex("by_opening", (q) => q.eq("openingId", jobId)).take(MAX_ROWS)) if (l.candidateId) exclude.add(String(l.candidateId));
    const j = job as typeof job & { workLocations?: { name: string; archived?: boolean; radiusKm?: number }[]; targetGender?: string | null };
    return {
      status: job.status,
      jdStatus: (job as { jdStatus?: string }).jdStatus ?? null,
      opening: {
        title: job.title,
        similarTitles: similarOf((research?.fields as { similarDesignation?: unknown } | undefined)?.similarDesignation, job.title),
        workLocations: j.workLocations,
        location: job.location,
        experienceMinYears: job.experienceMinYears,
        experienceMaxYears: job.experienceMaxYears ?? null,
        seniorityLevel: job.seniorityLevel,
        clientIndustry: job.clientIndustry,
        requiredSkills: job.requiredSkills,
        educationLevel: job.educationLevel ?? null,
        languagesRequired: job.languagesRequired ?? [],
        targetGender: j.targetGender ?? null,
      },
      exclude: [...exclude],
    };
  },
});

const openingForChipRef = makeFunctionReference<"query", { jobId: Id<"jobs"> }, {
  status: string;
  jdStatus: string | null;
  opening: Parameters<typeof openingRequest>[0];
  exclude: string[];
} | null>("matching/chipMatch:openingForChip");

/** POST the request to the chip search; null with the reason when it cannot answer. */
async function askChipSearch(request: string): Promise<{ hits: ChipHitIn[]; total: number; ms: number } | { error: string }> {
  const url = process.env.C141_CHIP_SEARCH_URL || URL_DEFAULT;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), WAIT_MS);
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turns: [request] }), signal: abort.signal });
    if (!r.ok) return { error: `the chip search answered ${r.status}` };
    const a = (await r.json()) as { ok?: boolean; hits?: ChipHitIn[]; total?: number; ms?: number };
    if (!a?.ok || !Array.isArray(a.hits)) return { error: "the chip search gave no list" };
    return { hits: a.hits, total: a.total ?? a.hits.length, ms: a.ms ?? 0 };
  } catch (e) {
    return { error: abort.signal.aborted ? `the chip search took over ${WAIT_MS / 1000} s` : `the chip search could not be reached (${e instanceof Error ? e.message : String(e)})` };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The chip-search matches for one opening, without saving them. Answers the
 * request it sent, how many the search found, how many were left out as
 * already on the opening, and the rows (best first, at most `limit`).
 */
async function previewOne(ctx: { runQuery: (ref: typeof openingForChipRef, args: { jobId: Id<"jobs"> }) => Promise<any> }, jobId: Id<"jobs">, limit?: number) {
  const o = await ctx.runQuery(openingForChipRef, { jobId });
  if (!o) return { ok: false as const, request: null, reason: "No such opening." };
  const request = openingRequest(o.opening);
  if (!request) return { ok: false as const, request: null, reason: "The opening has no title to search by." };
  const answer = await askChipSearch(request);
  if ("error" in answer) return { ok: false as const, request, reason: answer.error };
  const exclude = new Set<string>(o.exclude);
  const rows = chipMatchRows(answer.hits, exclude, Math.max(1, Math.min(100, Math.round(limit ?? 30))));
  return {
    ok: true as const,
    request,
    jdApproved: o.jdStatus === "approved",
    found: answer.total,
    alreadyOnOpening: answer.hits.filter((h) => exclude.has(String(h.id))).length,
    ms: answer.ms,
    rows,
  };
}

export const preview = internalAction({
  args: { jobId: v.id("jobs"), limit: v.optional(v.number()) },
  handler: (ctx, { jobId, limit }) => previewOne(ctx, jobId, limit),
});

/** How many openings one comparison reads, and how many people from each list. */
const COMPARE_MAX_OPENINGS = 10;
const COMPARE_ROWS = 10;
/** Openings searched at the same time: the chip search's AI check runs once per search. */
const COMPARE_AT_ONCE = 3;

/** Active openings with an approved JD, newest first, or the ones asked for; each with today's list. */
export const compareInputs = internalQuery({
  args: { jobIds: v.optional(v.array(v.id("jobs"))), max: v.number() },
  handler: async (ctx, { jobIds, max }) => {
    const jobs = jobIds?.length
      ? (await Promise.all(jobIds.map((id) => ctx.db.get(id)))).filter((j) => j !== null)
      : (await ctx.db.query("jobs").withIndex("by_status", (q) => q.eq("status", "active")).order("desc").take(60))
          .filter((j) => (j as { jdStatus?: string }).jdStatus === "approved");
    return jobs.slice(0, max).map((j) => ({
      jobId: j!._id,
      title: j!.title,
      location: j!.location,
      oldStatus: j!.reverseMatchStatus ?? null,
      oldAt: j!.reverseMatchedAt ?? null,
      oldTotal: (j!.reverseMatchResults ?? []).length,
      old: (j!.reverseMatchResults ?? []).slice(0, COMPARE_ROWS).map((r) => ({ cvId: String(r.cvId), score: r.overallScore })),
    }));
  },
});

/** Title, employer, place and years for people on either list - no name, phone or email. */
export const peopleBrief = internalQuery({
  args: { ids: v.array(v.string()) },
  handler: async (ctx, { ids }) => {
    const out: Record<string, string> = {};
    for (const raw of ids.slice(0, 400)) {
      const id = ctx.db.normalizeId("candidates", raw);
      const c = id ? await ctx.db.get(id) : null;
      if (!c) continue;
      const title = c.currentJobTitle ?? (c as { currentTitle?: string }).currentTitle ?? "title not on file";
      const years = c.totalExperienceYears != null ? `${Math.round(c.totalExperienceYears)} yrs` : "yrs ?";
      out[raw] = `${title} @ ${c.currentEmployer ?? "?"} | ${(c.location ?? "place ?").slice(0, 40)} | ${years}`;
    }
    return out;
  },
});

const compareInputsRef = makeFunctionReference<"query", { jobIds?: Id<"jobs">[]; max: number }, {
  jobId: Id<"jobs">; title: string; location: string; oldStatus: string | null; oldAt: string | null; oldTotal: number;
  old: { cvId: string; score: number }[];
}[]>("matching/chipMatch:compareInputs");
const peopleBriefRef = makeFunctionReference<"query", { ids: string[] }, Record<string, string>>("matching/chipMatch:peopleBrief");

/**
 * Old list beside new, for up to 10 openings, as plain lines a person can read
 * in the release log (2 Dec 2026, owner: "run the comparison"). SAVES NOTHING.
 * `dryRun` is accepted (and must be true) so the pipeline takes no backup
 * before a run that writes nothing.
 */
export const compare = internalAction({
  args: { dryRun: v.literal(true), jobIds: v.optional(v.array(v.id("jobs"))), max: v.optional(v.number()) },
  handler: async (ctx, { jobIds, max }) => {
    const openings = await ctx.runQuery(compareInputsRef, { jobIds, max: Math.max(1, Math.min(COMPARE_MAX_OPENINGS, Math.round(max ?? 8))) });
    const results: { o: (typeof openings)[number]; request: string | null; newRows: { cvId: string; overallScore: number; reason: string; verdict: string }[]; found: number; note: string | null }[] = [];
    for (let i = 0; i < openings.length; i += COMPARE_AT_ONCE) {
      results.push(...(await Promise.all(openings.slice(i, i + COMPARE_AT_ONCE).map(async (o) => {
        const p = await previewOne(ctx, o.jobId, COMPARE_ROWS);
        return p.ok
          ? { o, request: p.request, newRows: p.rows, found: p.found, note: null }
          : { o, request: p.request, newRows: [], found: 0, note: p.reason };
      }))));
    }
    const brief = await ctx.runQuery(peopleBriefRef, { ids: [...new Set(results.flatMap((r) => [...r.o.old.map((x) => x.cvId), ...r.newRows.map((x) => x.cvId)]))] });
    const lines: string[] = [];
    for (const r of results) {
      lines.push("", `=== ${r.o.title} (${r.o.location || "no place"}) ${r.o.jobId}`);
      lines.push(`OLD engine: ${r.o.oldTotal} saved, status ${r.o.oldStatus ?? "never run"}${r.o.oldAt ? `, ${r.o.oldAt.slice(0, 16)}` : ""}`);
      r.o.old.forEach((x, n) => lines.push(`  ${n + 1}. ${x.score} | ${brief[x.cvId] ?? "record gone"}`));
      lines.push(`NEW chip search: ${r.note ? `FAILED - ${r.note}` : `${r.found} found`}`, `  request: ${r.request ?? "-"}`);
      r.newRows.forEach((x, n) => lines.push(`  ${n + 1}. ${x.overallScore} ${x.verdict} | ${brief[x.cvId] ?? "record gone"} | ${x.reason.slice(0, 90)}`));
    }
    console.log(lines.join("\n"));
    return { openings: results.length, failed: results.filter((r) => r.note).length, report: lines };
  },
});

