/**
 * Empty the retired token-tracking tables: nvidiaTokenLogs, tokenStatsCache,
 * dailyTokenStats.
 *
 * Why this exists: every AI call wrote a row to nvidiaTokenLogs and no screen
 * or job ever read them (audit, 7 Dec 2026). The writers and readers are gone;
 * the rows (about 142,000 at the last count) still sit in the database, and a
 * table cannot leave the schema while it holds rows. Spend is tracked by
 * apiSpend (convex/aiSpend.ts), which this does not touch.
 *
 * Run by the release pipeline (run_function), never from a laptop:
 *
 *   1. {"dryRun": true}  → counts up to PAGE rows per table. Changes nothing.
 *   2. {"dryRun": false} → deletes PAGE rows per table, then schedules itself
 *                          until all three are empty. The log says when it is done.
 *
 * Once it reports empty, remove the three tables from convex/schema.ts.
 */
import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { internal } from "../_generated/api";

const TABLES = ["nvidiaTokenLogs", "tokenStatsCache", "dailyTokenStats"] as const;
// Small enough to stay well inside one mutation's read and write limits.
const PAGE = 1000;

export const run = internalMutation({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const dryRun = args.dryRun !== false;
    const found: Record<string, number> = {};
    for (const t of TABLES) {
      const rows = await ctx.db.query(t).take(PAGE);
      found[t] = rows.length;
      if (!dryRun) for (const r of rows) await ctx.db.delete(r._id);
    }
    const more = TABLES.some((t) => found[t] === PAGE);
    if (dryRun) {
      return { dryRun: true, found, note: more ? `at least ${PAGE} rows in a table; there are more` : "these are all the rows" };
    }
    if (more) await ctx.scheduler.runAfter(0, internal.admin.dropTokenLogs.run, { dryRun: false });
    console.log(`[dropTokenLogs] deleted ${JSON.stringify(found)}${more ? ", continuing" : ", all three tables are now empty"}`);
    return { dryRun: false, deleted: found, done: !more };
  },
});
