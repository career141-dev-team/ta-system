/**
 * Builds the Master Sheet's positions from the old library (9 Dec 2026, owner: the library
 * laid out like Openings, Year > Client > Position). 16 Dec 2026 (owner: the warehouse must be
 * SharePoint exactly): one card per real folder, nothing merged, with SharePoint's file count,
 * the different CVs and how many of those a person in AURA holds. Reads pastFiles and the read L sheets,
 * groups them (lib/sharePointFiles groupPositions) and replaces pastPositions whole.
 * Run by the pipeline: {"dryRun": true} counts only; {"dryRun": false} writes. The log
 * carries counts only (the repository is public).
 */
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { groupPositions, placeOf, type PastPosition, type PlacedFile } from "../lib/sharePointFiles";

type Page = { rows: (PlacedFile & { name: string; sha256: string; held: boolean })[]; isDone: boolean; continueCursor: string };
const pageRef = makeFunctionReference<"query", { paginationOpts: { numItems: number; cursor: string | null }; held?: boolean }, Page>("pastWork/fingerprintsDb:page");
const sheetsRef = makeFunctionReference<"query", Record<string, never>, { id: string; path: string; peopleCount: number }[]>("pastWork/positions:sheets");
const clearRef = makeFunctionReference<"mutation", Record<string, never>, number>("pastWork/positions:clear");
const saveRef = makeFunctionReference<"mutation", { rows: PastPosition[] }, number>("pastWork/positions:save");
type Fix = { key: string; client?: string; position?: string };
const fixRef = makeFunctionReference<"mutation", { rows: Fix[] }, number>("pastWork/positions:fixPlaces");

/** Rewrites a file's client/position to what its key reads as now (placeOf), so the
 *  by_place index the position page reads agrees with the grouping (9 Dec, OLD DATA). */
export const fixPlaces = internalMutation({
  args: { rows: v.array(v.object({ key: v.string(), client: v.optional(v.string()), position: v.optional(v.string()) })) },
  handler: async (ctx, { rows }) => {
    let fixed = 0;
    for (const r of rows) {
      const f = await ctx.db.query("pastFiles").withIndex("by_key", (q) => q.eq("key", r.key)).first();
      if (!f) continue;
      await ctx.db.patch(f._id, { client: r.client, position: r.position });
      fixed++;
    }
    return fixed;
  },
});

export const sheets = internalQuery({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query("pastAssignments").collect()).map((a) => ({ id: a._id as string, path: a.path, peopleCount: a.peopleCount })),
});

/** Empties pastPositions a part at a time; the caller repeats until it answers 0. */
export const clear = internalMutation({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("pastPositions").take(500);
    for (const r of rows) await ctx.db.delete(r._id);
    return rows.length;
  },
});

export const save = internalMutation({
  args: {
    rows: v.array(v.object({
      year: v.string(), client: v.string(), position: v.string(),
      cvs: v.number(), sheets: v.number(), other: v.number(), people: v.number(), assignmentIds: v.array(v.string()),
      files: v.number(), uniqueCvs: v.number(), inAura: v.number(),
    })),
  },
  handler: async (ctx, { rows }) => {
    for (const r of rows) {
      await ctx.db.insert("pastPositions", {
        ...r,
        label: `${r.client} ${r.position}`.trim(),
        assignmentIds: r.assignmentIds as Id<"pastAssignments">[],
      });
    }
    return rows.length;
  },
});

export const build = internalAction({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const dryRun = args.dryRun !== false;
    const files: (PlacedFile & { was: { client?: string; position?: string } })[] = [];
    let cursor: string | null = null;
    for (;;) {
      // held: a cvUploads row or a candidate holds this file (fingerprintsDb.page).
      const page: Page = await ctx.runQuery(pageRef, { paginationOpts: { numItems: 1000, cursor }, held: true });
      for (const r of page.rows) {
        const p = placeOf(r.key);
        files.push({ key: r.key, kind: r.kind, year: p.year, client: p.client, position: p.position, sha256: r.sha256, held: r.held, was: { client: r.client, position: r.position } });
      }
      if (page.isDone) break;
      cursor = page.continueCursor;
    }
    // Every file's stored place follows its folder, so the position page's by_place read finds it.
    const fixes: Fix[] = [];
    for (const f of files) {
      if (f.client !== f.was.client || f.position !== f.was.position) fixes.push({ key: f.key, client: f.client, position: f.position });
    }
    const read = await ctx.runQuery(sheetsRef, {});
    const positions = groupPositions(files, read);
    const byYear: Record<string, number> = {};
    for (const p of positions) byYear[p.year] = (byYear[p.year] ?? 0) + 1;
    const summary = {
      dryRun,
      files: files.length,
      positions: positions.length,
      withLSheets: positions.filter((p) => p.assignmentIds.length).length,
      lSheetsBesideCvs: positions.filter((p) => p.assignmentIds.length && p.cvs).length,
      filesReplaced: fixes.length,
      cvFiles: positions.reduce((n, p) => n + p.cvs, 0),
      // Different CVs across the whole library, and those a person in AURA holds.
      uniqueCvs: new Set(files.filter((f) => f.kind === "cv").map((f) => f.sha256)).size,
      inAura: new Set(files.filter((f) => f.kind === "cv" && f.held).map((f) => f.sha256)).size,
      readSheets: read.length,
      linkedSheets: positions.reduce((n, p) => n + p.assignmentIds.length, 0),
      byYear,
    };
    if (!dryRun) {
      for (let i = 0; i < fixes.length; i += 500) await ctx.runMutation(fixRef, { rows: fixes.slice(i, i + 500) });
      while ((await ctx.runMutation(clearRef, {})) > 0);
      for (let i = 0; i < positions.length; i += 200) await ctx.runMutation(saveRef, { rows: positions.slice(i, i + 200) });
    }
    console.log(`[master-sheet positions] ${JSON.stringify(summary)}`);
    return summary;
  },
});
