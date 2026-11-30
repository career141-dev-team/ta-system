/**
 * Proof that distance matching loses nobody (30 Nov 2026, owner: "we can't
 * miss even one solid candidate"). READ ONLY - writes nothing, sends nothing.
 * Run through the release pipeline (run_function), never from a laptop:
 *
 *   matching/placeCompare:run { "jobs": 12, "pages": 10 }
 *
 * For each open opening with an approved JD it answers, from real data:
 *  1. dropped:   people the last reverse match KEPT whom the new place rules
 *                would remove (must be empty, except "only in X" jobs - each
 *                name is listed for the owner);
 *  2. recovered: in a sample of candidates, how many the old name rule
 *                excluded for place and the new rules keep;
 *  3. how many of the sample have a place on the map, by precision.
 */
import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import { evaluateLocationMatch, scorePlace } from "../cvs/cvScoring";
import { currentPlace, jobPlacesOf } from "../lib/search/candidatePlace";

const MODE_KEY = "placeMatch:mode";

/** Is distance matching on? Off until the proof below has been read (owner's go). */
export const isOn = internalQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query("taSettings").withIndex("by_key", (q) => q.eq("key", MODE_KEY)).first())?.value === "on",
});

/** Switch distance matching on or off - through the release pipeline only:
 *  matching/placeCompare:setMode { "on": true } */
export const setMode = internalMutation({
  args: { on: v.boolean() },
  handler: async (ctx, { on }) => {
    const row = await ctx.db.query("taSettings").withIndex("by_key", (q) => q.eq("key", MODE_KEY)).first();
    const value = on ? "on" : "off";
    if (row) await ctx.db.patch(row._id, { value, updatedAt: Date.now() });
    else await ctx.db.insert("taSettings", { key: MODE_KEY, value, updatedAt: Date.now() });
    return { mode: value };
  },
});

const STRICT = /\b(only|within|must be|located in|strict)\b/i;

export const openJobs = internalQuery({
  args: { limit: v.number() },
  handler: async (ctx, { limit }) => {
    const jobs = await ctx.db.query("jobs").withIndex("by_status", (q) => q.eq("status", "active")).order("desc").take(400);
    return jobs
      .filter((j) => j.jdStatus === "approved")
      .slice(0, limit)
      .map((j) => ({
        id: j._id,
        title: j.title,
        location: j.location,
        taLocations: j.taLocations,
        workLocations: j.workLocations,
        strict: STRICT.test(j.taPreferences ?? ""),
        kept: (j.reverseMatchResults ?? []).map((r) => r.cvId),
      }));
  },
});

export const people = internalQuery({
  args: { ids: v.array(v.string()) },
  handler: async (ctx, { ids }) => {
    const out = [];
    for (const id of ids) {
      const nid = ctx.db.normalizeId("candidates", id);
      const c = nid ? await ctx.db.get(nid) : null;
      if (c) out.push({ id: c._id, name: c.fullName ?? "", location: c.location ?? "", rawText: (c.rawText ?? "").slice(0, 2500), place: c.place ?? null });
    }
    return out;
  },
});

export const samplePage = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query("candidates").paginate({ cursor, numItems: 200 });
    return {
      rows: page.page
        .filter((c) => !c.mergedInto)
        .map((c) => ({ id: c._id, location: c.location ?? "", rawText: (c.rawText ?? "").slice(0, 2500), place: c.place ?? null })),
      cursor: page.isDone ? null : page.continueCursor,
    };
  },
});

export const run = internalAction({
  args: { jobs: v.optional(v.number()), pages: v.optional(v.number()) },
  handler: async (ctx, args): Promise<unknown> => {
    type Job = { id: string; title: string; location?: string; taLocations?: string[]; workLocations?: unknown[]; strict: boolean; kept: string[] };
    type Person = { id: string; name: string; location: string; rawText: string; place: unknown };
    const jobs: Job[] = await ctx.runQuery(internal.matching.placeCompare.openJobs, { limit: Math.min(args.jobs ?? 12, 30) });

    // A sample of candidates, read once.
    const sample: { id: string; location: string; rawText: string; place: unknown }[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < Math.min(args.pages ?? 10, 50); i++) {
      const page: { rows: typeof sample; cursor: string | null } = await ctx.runQuery(internal.matching.placeCompare.samplePage, { cursor });
      sample.push(...page.rows);
      if (!page.cursor) break;
      cursor = page.cursor;
    }
    const precision: Record<string, number> = {};
    const samplePlaces = sample.map((c) => {
      const p = currentPlace(c as never);
      precision[p.precision] = (precision[p.precision] ?? 0) + 1;
      return { c, p };
    });

    const report = [];
    for (const job of jobs) {
      const places = jobPlacesOf(job as never);
      const target = job.location ?? "";
      const keptPeople: Person[] = await ctx.runQuery(internal.matching.placeCompare.people, { ids: job.kept.slice(0, 120) });
      const dropped = [];
      for (const c of keptPeople) {
        const p = currentPlace(c as never);
        const now = places.length ? scorePlace(places, p, job.strict) : evaluateLocationMatch(target, c.location, job.strict);
        if (now.gate === "excluded_mismatch") dropped.push({ name: c.name, location: c.location, distanceKm: now.distanceKm });
      }
      let oldExcluded = 0, recovered = 0, newExcluded = 0;
      for (const { c, p } of samplePlaces) {
        const before = evaluateLocationMatch(target, c.location, job.strict, true).gate === "excluded_mismatch";
        const after = (places.length ? scorePlace(places, p, job.strict) : evaluateLocationMatch(target, c.location, job.strict)).gate === "excluded_mismatch";
        if (before) oldExcluded++;
        if (after) newExcluded++;
        if (before && !after) recovered++;
      }
      report.push({
        job: `${job.title} (${job.id})`,
        places: places.map((p) => `${p.name}${p.radiusKm ? ` ${p.radiusKm} km` : ""}`),
        strict: job.strict,
        keptLastRun: keptPeople.length,
        dropped,
        sample: { size: sample.length, oldExcluded, newExcluded, recovered },
      });
    }
    return { sampleSize: sample.length, samplePrecision: precision, jobs: report };
  },
});
