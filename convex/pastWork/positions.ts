/**
 * Builds the Master Sheet's positions from the old library (9 Dec 2026, owner: the library
 * laid out like Openings, Year > Client > Position). Reads pastFiles and the read L sheets,
 * groups them (lib/sharePointFiles groupPositions) and replaces pastPositions whole.
 * Run by the pipeline: {"dryRun": true} counts only; {"dryRun": false} writes. The log
 * carries counts only (the repository is public).
 */
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { groupPositions, type PastPosition, type PlacedFile } from "../lib/sharePointFiles";

type Page = { rows: (PlacedFile & { name: string })[]; isDone: boolean; continueCursor: string };
const pageRef = makeFunctionReference<"query", { paginationOpts: { numItems: number; cursor: string | null }; held?: boolean }, Page>("pastWork/fingerprintsDb:page");
const sheetsRef = makeFunctionReference<"query", Record<string, never>, { id: string; path: string; peopleCount: number }[]>("pastWork/positions:sheets");
const clearRef = makeFunctionReference<"mutation", Record<string, never>, number>("pastWork/positions:clear");
const saveRef = makeFunctionReference<"mutation", { rows: PastPosition[] }, number>("pastWork/positions:save");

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
    const files: PlacedFile[] = [];
    let cursor: string | null = null;
    for (;;) {
      const page: Page = await ctx.runQuery(pageRef, { paginationOpts: { numItems: 2000, cursor } });
      for (const r of page.rows) files.push({ key: r.key, kind: r.kind, year: r.year, client: r.client, position: r.position });
      if (page.isDone) break;
      cursor = page.continueCursor;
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
      readSheets: read.length,
      linkedSheets: positions.reduce((n, p) => n + p.assignmentIds.length, 0),
      byYear,
    };
    if (!dryRun) {
      while ((await ctx.runMutation(clearRef, {})) > 0);
      for (let i = 0; i < positions.length; i += 200) await ctx.runMutation(saveRef, { rows: positions.slice(i, i + 200) });
    }
    console.log(`[master-sheet positions] ${JSON.stringify(summary)}`);
    return summary;
  },
});
