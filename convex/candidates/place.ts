/**
 * A place on the map for every candidate (30 Nov 2026, owner: reverse match by
 * distance, "we can't miss even one solid candidate").
 *
 * Read by code only (no AI) with the Sri Lanka place list
 * (lib/search/lkPlaces.ts placeOfText), best source first:
 *   1. candidates.location (CV extraction, LinkedIn capture, intake, edits);
 *   2. the address / location line at the top of the CV text.
 * Nothing readable = precision "none": reverse match treats that as "not on
 * file", never as far away.
 *
 * This module is the only importer of the place list besides reverse match,
 * so the ~600 KB list stays out of shared code.
 *
 *  - one:      re-read one candidate (scheduled after a location write).
 *  - backfill: every candidate, in batches; dryRun (default) only counts and
 *              lists the texts it could not read - run through the release
 *              pipeline, never from a laptop.
 *  - report:   the counts a backfill run left in taSettings.
 *  - sweep:    nightly, re-reads candidates updated since the last sweep.
 */
import { v } from "convex/values";
import { internalMutation, internalQuery, type MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { placeFor } from "../lib/search/candidatePlace";

export type StoredPlace = NonNullable<Doc<"candidates">["place"]>;

const stored = (r: ReturnType<typeof placeFor>, at: number): StoredPlace => ({ ...r.place, source: r.source, from: r.from, at });
const same = (a: StoredPlace | undefined, b: StoredPlace) =>
  !!a && a.precision === b.precision && a.lat === b.lat && a.lng === b.lng && a.name === b.name && a.from === b.from && a.source === b.source;

async function write(ctx: MutationCtx, c: Doc<"candidates">, now: number): Promise<boolean> {
  const next = stored(placeFor(c), now);
  if (same(c.place, next)) return false;
  await ctx.db.patch(c._id, { place: next, placeDistrict: next.district });
  return true;
}

export const one = internalMutation({
  args: { candidateId: v.id("candidates") },
  handler: async (ctx, { candidateId }) => {
    const c = await ctx.db.get(candidateId);
    return c ? await write(ctx, c, Date.now()) : false;
  },
});

type Tally = {
  seen: number;
  changed: number;
  byPrecision: Record<string, number>;
  bySource: Record<string, number>;
  /** Texts that were there but could not be read, with how often. */
  unread: Record<string, number>;
  done: boolean;
  startedAt: number;
  finishedAt?: number;
};
const KEY = (runId: string) => `placeBackfill:${runId}`;
const UNREAD_KEEP = 400;

export const backfill = internalMutation({
  args: {
    dryRun: v.optional(v.boolean()),
    runId: v.optional(v.string()),
    cursor: v.optional(v.union(v.string(), v.null())),
    batch: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const dryRun = args.dryRun ?? true;
    const runId = args.runId ?? `${dryRun ? "dry" : "real"}-${Date.now()}`;
    const batch = Math.min(Math.max(args.batch ?? 100, 10), 200);
    const now = Date.now();
    const row = await ctx.db.query("taSettings").withIndex("by_key", (q) => q.eq("key", KEY(runId))).first();
    const t: Tally = row ? JSON.parse(row.value) : { seen: 0, changed: 0, byPrecision: {}, bySource: {}, unread: {}, done: false, startedAt: now };

    const page = await ctx.db.query("candidates").paginate({ cursor: args.cursor ?? null, numItems: batch });
    for (const c of page.page) {
      if (c.mergedInto) continue; // a merged record is not a person of its own
      t.seen++;
      const r = placeFor(c);
      t.byPrecision[r.place.precision] = (t.byPrecision[r.place.precision] ?? 0) + 1;
      t.bySource[r.source] = (t.bySource[r.source] ?? 0) + 1;
      if (r.place.precision === "none" && r.from) {
        const k = r.from.toLowerCase().slice(0, 80);
        t.unread[k] = (t.unread[k] ?? 0) + 1;
      }
      if (!dryRun && (await write(ctx, c, now))) t.changed++;
    }
    // Keep the most frequent unread texts only, so the row stays small.
    const unread = Object.entries(t.unread).sort((a, b) => b[1] - a[1]).slice(0, UNREAD_KEEP);
    t.unread = Object.fromEntries(unread);
    t.done = page.isDone;
    if (page.isDone) t.finishedAt = now;
    const value = JSON.stringify(t);
    if (row) await ctx.db.patch(row._id, { value, updatedAt: now });
    else await ctx.db.insert("taSettings", { key: KEY(runId), value, updatedAt: now });

    if (!page.isDone)
      await ctx.scheduler.runAfter(0, internal.candidates.place.backfill, { dryRun, runId, cursor: page.continueCursor, batch });
    return { runId, dryRun, seen: t.seen, done: page.isDone };
  },
});

export const report = internalQuery({
  args: { runId: v.string() },
  handler: async (ctx, { runId }) => {
    const row = await ctx.db.query("taSettings").withIndex("by_key", (q) => q.eq("key", KEY(runId))).first();
    if (!row) return null;
    const t: Tally = JSON.parse(row.value);
    return { ...t, unread: Object.entries(t.unread).sort((a, b) => b[1] - a[1]).slice(0, 200) };
  },
});

const SWEEP_KEY = "placeSweep:at";
/** Nightly: re-read every candidate changed since the last sweep, whichever
 *  path changed it (a write path that forgot to schedule `one` is caught here). */
export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query("taSettings").withIndex("by_key", (q) => q.eq("key", SWEEP_KEY)).first();
    const since = row ? Number(row.value) : 0;
    const batch = await ctx.db
      .query("candidates")
      .withIndex("by_lastUpdatedAt", (q) => q.gt("lastUpdatedAt", since))
      .take(200);
    const now = Date.now();
    let changed = 0;
    for (const c of batch) if (!c.mergedInto && (await write(ctx, c, now))) changed++;
    const last = batch.length ? batch[batch.length - 1].lastUpdatedAt ?? since : since;
    if (row) await ctx.db.patch(row._id, { value: String(last), updatedAt: now });
    else await ctx.db.insert("taSettings", { key: SWEEP_KEY, value: String(last), updatedAt: now });
    if (batch.length === 200) await ctx.scheduler.runAfter(0, internal.candidates.place.sweep, {});
    return { read: batch.length, changed };
  },
});
