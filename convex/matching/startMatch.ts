/**
 * The one way a Database-matches run starts (2 Dec 2026, the owner's "yes" to
 * replacing the old engine). Every trigger comes here: JD approval (through the
 * details reading, ta/requirements.ts), saving the criteria, "Run matching
 * again", the old app's matching, publishing.
 *
 * - Which engine: the chip search (matching/chipMatch:run) unless the setting
 *   `matchEngine` says "old" - then the old engine (matching/agent2), kept as
 *   the way back. Changed only through the release pipeline (setEngine).
 * - One run at a time: a run started in the last 12 minutes and not finished
 *   is left to finish; a second trigger does not start another. Before this,
 *   approval, a criteria save and the old app could each start a run at once.
 * - Every start writes "running" with the time, and the watchdog
 *   (jobs/jobs:expireStaleReverseMatch) marks a run that never ends "error".
 */
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalMutation, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

export const ENGINE_KEY = "matchEngine";
/** A run older than this with no answer is not waited for (the watchdog's own limit). */
export const RUN_FRESH_MS = 12 * 60_000;
const WATCHDOG_MS = 15 * 60_000;

const chipRunRef = makeFunctionReference<"action", { jobId: Id<"jobs"> }, unknown>("matching/chipMatch:run");

type Ctx = { db: any; scheduler: { runAfter: (ms: number, fn: any, args: any) => Promise<unknown> } };

export async function engineOf(ctx: { db: any }): Promise<"chip" | "old"> {
  const row = await ctx.db.query("taSettings").withIndex("by_key", (q: any) => q.eq("key", ENGINE_KEY)).first();
  return row?.value === "old" ? "old" : "chip";
}

/** Pure: is a run still going, so a new trigger should leave it be? */
export function stillRunning(job: { reverseMatchStatus?: string | null; reverseMatchedAt?: string | null }, now = Date.now()): boolean {
  if (job.reverseMatchStatus !== "running") return false;
  const at = job.reverseMatchedAt ? Date.parse(job.reverseMatchedAt) : 0;
  return now - at < RUN_FRESH_MS;
}

/**
 * Start a run unless one is going. Answers whether it started. `customPreferences`
 * is the old engine's TA wording; the chip search reads the opening itself.
 */
export async function startMatch(ctx: Ctx, jobId: Id<"jobs">, customPreferences?: string): Promise<{ started: boolean; engine: "chip" | "old" }> {
  const job = await ctx.db.get(jobId);
  const engine = await engineOf(ctx);
  if (!job || stillRunning(job)) return { started: false, engine };
  await ctx.db.patch(jobId, { reverseMatchStatus: "running", reverseMatchedAt: new Date().toISOString() });
  if (engine === "chip") await ctx.scheduler.runAfter(0, chipRunRef, { jobId });
  else await ctx.scheduler.runAfter(0, internal.matching.agent2.runReverseMatch, { jobId, ...(customPreferences !== undefined ? { customPreferences } : {}) });
  await ctx.scheduler.runAfter(WATCHDOG_MS, internal.jobs.jobs.expireStaleReverseMatch, { jobId });
  return { started: true, engine };
}

/** Which engine runs Database matches. */
export const engine = internalQuery({ args: {}, handler: (ctx) => engineOf(ctx) });

/** Switch the engine - through the release pipeline only: matching/startMatch:setEngine { "engine": "old" } */
export const setEngine = internalMutation({
  args: { engine: v.union(v.literal("chip"), v.literal("old")) },
  handler: async (ctx, { engine }) => {
    const row = await ctx.db.query("taSettings").withIndex("by_key", (q) => q.eq("key", ENGINE_KEY)).first();
    if (row) await ctx.db.patch(row._id, { value: engine, updatedAt: Date.now() });
    else await ctx.db.insert("taSettings", { key: ENGINE_KEY, value: engine, updatedAt: Date.now() });
    return { engine };
  },
});

/** How many openings one refill reads, how many it starts at most, and the gap between starts. */
const REFILL_READ = 150;
const REFILL_MAX = 40;
const REFILL_GAP_MS = 20_000;

/** Pure: does an opening need its Database matches filled (approved JD, nothing saved or the last run failed)? */
export function needsRefill(job: { jdStatus?: string | null; reverseMatchStatus?: string | null; reverseMatchedAt?: string | null; reverseMatchResults?: unknown[] | null }, now = Date.now()): boolean {
  if (job.jdStatus !== "approved" || stillRunning(job, now)) return false;
  return !job.reverseMatchResults?.length || job.reverseMatchStatus === "error";
}

const startOneRef = makeFunctionReference<"mutation", { jobId: Id<"jobs"> }, unknown>("matching/startMatch:startOne");

/** One start, for refill's spaced schedule. */
export const startOne = internalMutation({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => startMatch(ctx, jobId),
});

/**
 * One-off, through the release pipeline (2 Dec 2026): fill the openings whose
 * Database matches are empty or whose last run failed - on 2 Dec 5 of the 8
 * newest had a failed old run and nobody listed. `dryRun: true` only lists
 * them; a real run starts each, 20 s apart, at most 40.
 *   matching/startMatch:refill { "dryRun": true }
 */
export const refill = internalMutation({
  args: { dryRun: v.boolean(), max: v.optional(v.number()) },
  handler: async (ctx, { dryRun, max }) => {
    const now = Date.now();
    const jobs = await ctx.db.query("jobs").withIndex("by_status", (q) => q.eq("status", "active")).order("desc").take(REFILL_READ);
    const due = jobs.filter((j) => needsRefill(j as any, now)).slice(0, Math.max(1, Math.min(REFILL_MAX, Math.round(max ?? REFILL_MAX))));
    if (!dryRun) {
      for (const [i, j] of due.entries()) await ctx.scheduler.runAfter(i * REFILL_GAP_MS, startOneRef, { jobId: j._id });
    }
    return {
      dryRun,
      engine: await engineOf(ctx),
      read: jobs.length,
      due: due.length,
      openings: due.map((j) => `${j.title} (${j.reverseMatchStatus ?? "never run"}, ${(j.reverseMatchResults ?? []).length} saved)`),
    };
  },
});
